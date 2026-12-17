import { BadRequestException, ForbiddenException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, UnprocessableEntityException } from '@nestjs/common';
import { config } from '../config';
import { DatabaseService, Q, UserRow } from '../database/database.service';
import { EventsService } from '../events/events.service';
import { insertSql, Kind, KINDS, Row, rowProblem, TABLES } from './tables';

interface Part {
  insert: Row[];
  update: Row[];
  delete: string[];
}

export interface Plan {
  materials: Part;
  tanks: Part;
  tx: Part;
  settings: Record<string, unknown> | null;
}

export interface Snapshot {
  version: number;
  settings: Record<string, unknown>;
  materials: Row[];
  tanks: Row[];
  tx: Row[];
}

export interface Change {
  version: number;
  by: { id: string; name: string };
  rows: Record<Kind, Row[]>;
  deleted: Record<Kind, string[]>;
  settings?: Record<string, unknown>;
}

/** Tùy chọn riêng từng máy của bản cũ — không lưu vào thông số dùng chung */
const DEVICE_SETTINGS = ['operator', 'theme', 'lastBackupAt', 'legacyDismissed', 'demoActive'];
/** Thay đổi lớn hơn mức này thì báo các máy tải lại toàn bộ thay vì gửi từng dòng */
const MAX_EVENT_ROWS = 400;
/** Giới hạn số dòng trong một lần ghi (khôi phục file sao lưu lớn vẫn nằm trong mức này) */
const MAX_PLAN_ROWS = 200_000;

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Dữ liệu kho: đọc toàn bộ (GET /api/data) và ghi một kế hoạch thay đổi (POST /api/data/apply) trong MỘT giao dịch PostgreSQL —
 * hoặc ghi hết, hoặc không ghi gì. Sau khi ghi, gửi các dòng vừa đổi tới mọi máy qua kênh cập nhật tức thì.
 */
@Injectable()
export class InventoryService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Inventory');
  /** Các lần ghi chạy lần lượt để thứ tự gửi đi khớp thứ tự lưu */
  private chain: Promise<unknown> = Promise.resolve();
  /** Số thứ tự nhật ký mới nhất mà máy chủ đã báo cho các máy */
  private knownVersion = -1;
  private watcher: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly events: EventsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!config.changeWatchSeconds) return;
    this.watcher = setInterval(() => void this.serial(() => this.checkExternal()).catch(() => undefined), config.changeWatchSeconds * 1000);
    this.watcher.unref();
  }

  onModuleDestroy(): void {
    if (this.watcher) clearInterval(this.watcher);
    this.watcher = null;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private static async version(q: Q): Promise<number> {
    const [{ v }] = await q<{ v: number }>('SELECT COALESCE(max(id), 0)::bigint AS v FROM public.kovanano_audit');
    return v;
  }

  async snapshot(): Promise<Snapshot> {
    return this.db.tx(
      null,
      async (q) => {
        const materials = await q(`SELECT ${TABLES.materials.select} FROM public.kovanano_materials ORDER BY id`);
        const tanks = await q(`SELECT ${TABLES.tanks.select} FROM public.kovanano_tanks ORDER BY id`);
        const tx = await q(`SELECT ${TABLES.tx.select} FROM public.kovanano_tx ORDER BY ts, created_ms, id`);
        const [settings] = await q<{ data: Record<string, unknown> }>('SELECT data FROM public.kovanano_settings WHERE id = 1');
        const version = await InventoryService.version(q);
        return { version, settings: settings?.data ?? {}, materials, tanks, tx };
      },
      { readOnly: true },
    );
  }

  /** Kiểm tra hình dạng kế hoạch ghi và quyền của vai trò */
  private parse(user: UserRow, body: unknown): Plan {
    if (!isPlainObject(body)) throw new BadRequestException('Kế hoạch ghi không hợp lệ.');
    for (const key of Object.keys(body)) if (![...KINDS, 'settings'].includes(key)) throw new BadRequestException(`Mục "${key}" không hợp lệ.`);
    const plan = { settings: null } as Plan;
    let total = 0;
    for (const kind of KINDS) {
      const raw = body[kind] ?? {};
      if (!isPlainObject(raw)) throw new BadRequestException(`Mục "${kind}" không hợp lệ.`);
      for (const key of Object.keys(raw)) if (!['insert', 'update', 'delete'].includes(key)) throw new BadRequestException(`Mục "${kind}.${key}" không hợp lệ.`);
      const part: Part = { insert: [], update: [], delete: [] };
      for (const op of ['insert', 'update', 'delete'] as const) {
        const list = raw[op] ?? [];
        if (!Array.isArray(list)) throw new BadRequestException(`"${kind}.${op}" phải là danh sách.`);
        total += list.length;
        if (op === 'delete') {
          if (list.some((id) => typeof id !== 'string' || !id || id.length > 64)) throw new UnprocessableEntityException(`Mã cần xóa trong "${kind}" không hợp lệ.`);
          part.delete = [...new Set(list as string[])];
        } else {
          list.forEach((row, i) => {
            const problem = rowProblem(TABLES[kind], row, i);
            if (problem) throw new UnprocessableEntityException(problem);
          });
          part[op] = list as Row[];
        }
      }
      const ids = [...part.insert, ...part.update].map((r) => r.id as string);
      if (new Set(ids).size !== ids.length) throw new UnprocessableEntityException(`Một ${TABLES[kind].label} xuất hiện hai lần trong cùng lần ghi.`);
      plan[kind] = part;
    }
    if (total > MAX_PLAN_ROWS) throw new BadRequestException(`Một lần ghi tối đa ${MAX_PLAN_ROWS.toLocaleString('vi-VN')} dòng.`);
    if (body.settings !== undefined && body.settings !== null) {
      if (!isPlainObject(body.settings)) throw new UnprocessableEntityException('Thông số dùng chung phải là đối tượng JSON.');
      if (JSON.stringify(body.settings).length > 20_000) throw new UnprocessableEntityException('Thông số dùng chung quá lớn.');
      const settings = { ...body.settings };
      for (const key of DEVICE_SETTINGS) delete settings[key];
      plan.settings = settings;
    }
    if (user.role === 'viewer') throw new ForbiddenException('Tài khoản chỉ xem không ghi được dữ liệu.');
    if (plan.settings && user.role !== 'admin') throw new ForbiddenException('Chỉ quản trị viên được đổi thông số dùng chung.');
    return plan;
  }

  async apply(user: UserRow, body: unknown): Promise<Change> {
    const plan = this.parse(user, body);
    return this.serial(async () => {
      const change = await this.db.tx(user.id, (q) => this.write(q, plan, user));
      this.knownVersion = Math.max(this.knownVersion, change.version);
      const size = KINDS.reduce((n, k) => n + change.rows[k].length + change.deleted[k].length, 0);
      if (size > MAX_EVENT_ROWS) this.events.broadcast('resync', { version: change.version, by: change.by });
      else if (size || change.settings) this.events.broadcast('change', change);
      return change;
    });
  }

  /** Thứ tự an toàn với khóa ngoại và mã không trùng: xóa trước (giao dịch → bồn → nguyên liệu), rồi thêm/sửa (nguyên liệu → bồn → giao dịch). */
  private async write(q: Q, plan: Plan, user: UserRow): Promise<Change> {
    const rows: Record<Kind, Row[]> = { materials: [], tanks: [], tx: [] };
    const deleted: Record<Kind, string[]> = { materials: [], tanks: [], tx: [] };
    const ids = (list: Array<{ id: string }>) => list.map((r) => r.id);

    if (plan.tx.delete.length) deleted.tx.push(...ids(await q<{ id: string }>('DELETE FROM public.kovanano_tx WHERE id = ANY($1::text[]) RETURNING id', [plan.tx.delete])));
    if (plan.tanks.delete.length) {
      // giao dịch của bồn bị xóa cũng mất theo (khóa ngoại ON DELETE CASCADE): xóa trước để biết mã mà báo các máy
      deleted.tx.push(...ids(await q<{ id: string }>('DELETE FROM public.kovanano_tx WHERE tank_id = ANY($1::text[]) RETURNING id', [plan.tanks.delete])));
      deleted.tanks.push(...ids(await q<{ id: string }>('DELETE FROM public.kovanano_tanks WHERE id = ANY($1::text[]) RETURNING id', [plan.tanks.delete])));
    }
    let unlinked: string[] = [];
    if (plan.materials.delete.length) {
      // bồn đang gán nguyên liệu bị xóa được bỏ gán (ON DELETE SET NULL): đọc lại để gửi bản mới
      unlinked = ids(await q<{ id: string }>('SELECT id FROM public.kovanano_tanks WHERE material_id = ANY($1::text[])', [plan.materials.delete]));
      deleted.materials.push(...ids(await q<{ id: string }>('DELETE FROM public.kovanano_materials WHERE id = ANY($1::text[]) RETURNING id', [plan.materials.delete])));
    }

    const put = async (kind: Kind, list: Row[], upsert: boolean) => {
      if (list.length) rows[kind].push(...(await q(insertSql(TABLES[kind], upsert), [JSON.stringify(list)])));
    };
    await put('materials', [...plan.materials.insert, ...plan.materials.update], true);
    await put('tanks', [...plan.tanks.insert, ...plan.tanks.update], true);
    await put('tx', plan.tx.insert, false);
    await put('tx', plan.tx.update, true);

    const written = new Set(rows.tanks.map((r) => r.id as string));
    unlinked = unlinked.filter((id) => !written.has(id));
    if (unlinked.length) rows.tanks.push(...(await q(`SELECT ${TABLES.tanks.select} FROM public.kovanano_tanks WHERE id = ANY($1::text[])`, [unlinked])));

    let settings: Record<string, unknown> | undefined;
    if (plan.settings) {
      const [row] = await q<{ data: Record<string, unknown> }>(
        `INSERT INTO public.kovanano_settings (id, data) VALUES (1, $1::jsonb)
         ON CONFLICT (id) DO UPDATE SET data = excluded.data RETURNING data`,
        [JSON.stringify(plan.settings)],
      );
      settings = row.data;
    }
    const version = await InventoryService.version(q);
    return { version, by: { id: user.id, name: user.full_name || user.username }, rows, deleted, ...(settings ? { settings } : {}) };
  }

  /** Thay đổi làm ngoài API (SQL Editor, quay dữ liệu về thời điểm trước): báo các máy đang mở tải lại toàn bộ */
  private async checkExternal(): Promise<void> {
    if (!this.db.ready || !this.events.count) return;
    const [{ v }] = await this.db.query<{ v: number }>('SELECT COALESCE(max(id), 0)::bigint AS v FROM public.kovanano_audit');
    if (this.knownVersion < 0) {
      this.knownVersion = v;
      return;
    }
    if (v !== this.knownVersion) {
      this.knownVersion = v;
      this.logger.log('Dữ liệu vừa được đổi ngoài API — báo các máy tải lại');
      this.events.broadcast('resync', { version: v });
    }
  }

  /** Số thứ tự hiện tại (máy vừa kết nối kênh cập nhật dùng để biết có lỡ thay đổi nào không) */
  async currentVersion(): Promise<number> {
    const [{ v }] = await this.db.query<{ v: number }>('SELECT COALESCE(max(id), 0)::bigint AS v FROM public.kovanano_audit');
    if (this.knownVersion < 0) this.knownVersion = v;
    return v;
  }
}
