import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { promisify } from 'util';
import { gunzip, gzip } from 'zlib';
import { config } from '../config';
import { DatabaseService } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

/** Thông tin một bản sao lưu (không kèm nội dung) */
export interface BackupInfo {
  /** Ngày sao lưu theo giờ Việt Nam, dạng YYYY-MM-DD */
  day: string;
  created_at: string;
  /** Phiên bản dữ liệu (số thứ tự nhật ký) lúc sao lưu */
  version: number;
  materials: number;
  tanks: number;
  tx: number;
  /** Kích thước JSON trước khi nén và sau khi nén (byte) */
  size_bytes: number;
  stored_bytes: number;
}

const INFO_COLUMNS = 'day::text AS day, created_at, version, materials, tanks, tx, size_bytes, octet_length(data) AS stored_bytes';
/** Chưa kết nối được cơ sở dữ liệu hoặc sao lưu lỗi: thử lại sau chừng này (ms), không chờ tới lần kiểm tra kế tiếp */
const RETRY_MS = 5 * 60_000;

/** Ngày theo giờ Việt Nam (UTC+7, không đổi giờ theo mùa), dạng YYYY-MM-DD */
export function vietnamDay(ms = Date.now()): string {
  return new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD → DD/MM/YYYY (lời báo tiếng Việt) */
const viDate = (day: string) => day.split('-').reverse().join('/');

/** Ngày dạng YYYY-MM-DD có thật trên lịch */
function validDay(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/**
 * Sao lưu tự động: máy chủ kiểm tra lúc khởi động và mỗi giờ; hôm nay (giờ Việt Nam) chưa có bản sao lưu thì chụp toàn bộ
 * dữ liệu kho (như GET /api/data), nén gzip, lưu vào bảng kovanano_backups; giữ BACKUP_KEEP bản gần nhất (mặc định 365 —
 * khoảng 1 năm) và không để tổng dung lượng vượt BACKUP_MAX_MB (mặc định 250 MB; luôn giữ ít nhất BACKUP_MIN_KEEP bản).
 * Render gói miễn phí cho máy chủ ngủ khi không ai dùng: bản sao lưu của một ngày được tạo khi máy chủ thức dậy lần đầu
 * trong ngày (ngày không ai mở trang thì dữ liệu cũng không đổi).
 */
@Injectable()
export class BackupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Backup');
  /** Ngày của bản sao lưu đã kiểm tra/tạo gần nhất trong lần chạy này (hiện ở /api/health; null = chưa kiểm tra) */
  lastDay: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  /** Các lần sao lưu chạy lần lượt (tự động và "Sao lưu ngay" không chụp dữ liệu cùng lúc) */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: DatabaseService,
    private readonly inventory: InventoryService,
  ) {}

  onApplicationBootstrap(): void {
    if (config.backupCheckMinutes > 0) this.schedule(config.backupFirstDelaySeconds * 1000);
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.daily().then((done) => this.schedule(done ? config.backupCheckMinutes * 60_000 : Math.min(RETRY_MS, config.backupCheckMinutes * 60_000)));
    }, ms);
    this.timer.unref();
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /**
   * Hôm nay chưa có bản sao lưu thì tạo; xóa các bản cũ ngoài số bản giữ lại.
   * Trả về false khi chưa làm được (cơ sở dữ liệu chưa sẵn sàng hoặc lỗi) để thử lại sớm.
   */
  daily(now = Date.now()): Promise<boolean> {
    if (!this.db.ready) return Promise.resolve(false);
    return this.serial(async () => {
      try {
        const day = vietnamDay(now);
        const [found] = await this.db.query('SELECT 1 FROM public.kovanano_backups WHERE day = $1', [day]);
        if (!found) {
          const info = await this.write(day, false);
          if (info) {
            this.logger.log(
              `Đã sao lưu dữ liệu ngày ${viDate(day)}: ${info.tanks} bồn, ${info.materials} nguyên liệu, ${info.tx} giao dịch ` +
                `(${Math.ceil(info.stored_bytes / 1024)} KB nén).`,
            );
          }
        }
        await this.prune();
        this.lastDay = day;
        return true;
      } catch (exc) {
        this.logger.error(`Chưa sao lưu được dữ liệu hằng ngày: ${(exc as Error).message} — sẽ thử lại.`);
        return false;
      }
    });
  }

  /** Sao lưu ngay dữ liệu hiện tại: thay bản của hôm nay (quản trị viên bấm trên trang Cài đặt) */
  async backupNow(): Promise<BackupInfo> {
    return this.serial(async () => {
      const info = (await this.write(vietnamDay(), true))!;
      await this.prune();
      this.lastDay = info.day;
      return info;
    });
  }

  /** Chụp toàn bộ dữ liệu kho, nén và lưu; replace = false thì giữ bản đã có của ngày đó (trả về null) */
  private async write(day: string, replace: boolean): Promise<BackupInfo | null> {
    const snap = await this.inventory.snapshot();
    const createdAt = new Date().toISOString();
    const json = JSON.stringify({ app: 'KovaNano-TMS', kind: 'server-backup', day, createdAt, ...snap });
    const data = await gzipAsync(Buffer.from(json, 'utf8'));
    const onConflict = replace
      ? 'UPDATE SET created_at = EXCLUDED.created_at, version = EXCLUDED.version, materials = EXCLUDED.materials, tanks = EXCLUDED.tanks, ' +
        'tx = EXCLUDED.tx, size_bytes = EXCLUDED.size_bytes, data = EXCLUDED.data'
      : 'NOTHING';
    const [row] = await this.db.query<BackupInfo>(
      `INSERT INTO public.kovanano_backups (day, created_at, version, materials, tanks, tx, size_bytes, data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (day) DO ${onConflict}
       RETURNING ${INFO_COLUMNS}`,
      [day, createdAt, snap.version, snap.materials.length, snap.tanks.length, snap.tx.length, Buffer.byteLength(json, 'utf8'), data],
    );
    return row ?? null;
  }

  /**
   * Giữ BACKUP_KEEP bản mới nhất (theo ngày); máy chủ ngủ nhiều ngày thì bản cũ vẫn còn đủ số lượng.
   * Tổng dung lượng (đã nén) vượt BACKUP_MAX_MB thì bỏ thêm các bản cũ nhất — luôn giữ BACKUP_MIN_KEEP bản gần nhất.
   */
  private async prune(): Promise<void> {
    await this.db.query(
      'DELETE FROM public.kovanano_backups WHERE day NOT IN (SELECT day FROM public.kovanano_backups ORDER BY day DESC LIMIT $1)',
      [config.backupKeep],
    );
    if (!(config.backupMaxMb > 0)) return;
    const gone = await this.db.query<{ day: string }>(
      `DELETE FROM public.kovanano_backups WHERE day IN (
         SELECT day FROM (
           SELECT day, sum(octet_length(data)) OVER (ORDER BY day DESC) AS used, row_number() OVER (ORDER BY day DESC) AS n
             FROM public.kovanano_backups
         ) b WHERE b.used > $1 AND b.n > $2
       ) RETURNING day::text AS day`,
      [Math.floor(config.backupMaxMb * 1024 * 1024), config.backupMinKeep],
    );
    if (gone.length) {
      const days = gone.map((g) => g.day).sort();
      this.logger.warn(
        `Các bản sao lưu vượt ${config.backupMaxMb} MB: đã bỏ ${gone.length} bản cũ nhất (${viDate(days[0])} – ${viDate(days[days.length - 1])}).`,
      );
    }
  }

  /** Danh sách bản sao lưu, mới nhất trước */
  list(): Promise<BackupInfo[]> {
    return this.db.query<BackupInfo>(`SELECT ${INFO_COLUMNS} FROM public.kovanano_backups ORDER BY day DESC`);
  }

  /** Nội dung một bản sao lưu: chuỗi JSON { app, kind, day, createdAt, version, settings, materials, tanks, tx } */
  async read(day: string): Promise<string> {
    if (!validDay(day)) throw new BadRequestException('Ngày sao lưu không hợp lệ (dạng YYYY-MM-DD).');
    const [row] = await this.db.query<{ data: Buffer }>('SELECT data FROM public.kovanano_backups WHERE day = $1', [day]);
    if (!row) throw new NotFoundException(`Không có bản sao lưu ngày ${viDate(day)}.`);
    return (await gunzipAsync(row.data)).toString('utf8');
  }
}
