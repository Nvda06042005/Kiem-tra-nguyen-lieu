import { BadRequestException, ForbiddenException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, UnprocessableEntityException } from '@nestjs/common';
import { config } from '../config';
import { DatabaseService, Statement, UserRow } from '../database/database.service';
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
/** Số thứ tự thay đổi mới nhất (mã lớn nhất trong nhật ký) */
const VERSION_SQL = 'SELECT COALESCE(max(id), 0)::bigint AS v FROM public.kovanano_audit';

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

  async snapshot(): Promise<Snapshot> {
    // Năm câu đọc cùng một ảnh dữ liệu, gửi MỘT lượt tới cơ sở dữ liệu (trước đây 7 lượt đi về)
    const [materials, tanks, tx, [settings], [{ v }]] = await this.db.batch(
      [
        `SELECT ${TABLES.materials.select} FROM public.kovanano_materials ORDER BY id`,
        `SELECT ${TABLES.tanks.select} FROM public.kovanano_tanks ORDER BY id`,
        `SELECT ${TABLES.tx.select} FROM public.kovanano_tx ORDER BY ts, created_ms, id`,
        'SELECT data FROM public.kovanano_settings WHERE id = 1',
        VERSION_SQL,
      ],
      { readOnly: true },
    );
    return { version: v as number, settings: (settings?.data as Record<string, unknown> | undefined) ?? {}, materials, tanks, tx };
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
      const { change, external } = await this.write(plan, user);
      this.knownVersion = Math.max(this.knownVersion, change.version);
      const size = KINDS.reduce((n, k) => n + change.rows[k].length + change.deleted[k].length, 0);
      if (external || size > MAX_EVENT_ROWS) this.events.broadcast('resync', { version: change.version, by: change.by });
      else if (size || change.settings) this.events.broadcast('change', change);
      return change;
    });
  }

  /**
   * Thứ tự an toàn với khóa ngoại và mã không trùng: xóa trước (giao dịch → bồn → nguyên liệu), rồi thêm/sửa (nguyên liệu → bồn →
   * giao dịch). Tất cả trong một giao dịch; lần lưu thường ngày đi MỘT lượt tới cơ sở dữ liệu (xem DatabaseService.batch).
   */
  private async write(plan: Plan, user: UserRow): Promise<{ change: Change; external: boolean }> {
    const rows: Record<Kind, Row[]> = { materials: [], tanks: [], tx: [] };
    const deleted: Record<Kind, string[]> = { materials: [], tanks: [], tx: [] };
    const steps: Array<{ statement: Statement; take?: (result: Row[]) => void }> = [];
    const step = (statement: Statement, take?: (result: Row[]) => void): number => steps.push({ statement, take }) - 1;
    const ids = (result: Row[]) => result.map((r) => r.id as string);
    /** Câu lệnh với danh sách mã `list`: `among` là tập mã đó trong SQL */
    const withIds = (list: string[], sql: (among: string) => string): Statement => ({ sql: (v) => sql(`(SELECT jsonb_array_elements_text(${v}))`), value: list });

    if (plan.tx.delete.length) step(withIds(plan.tx.delete, (among) => `DELETE FROM public.kovanano_tx WHERE id IN ${among} RETURNING id`), (r) => deleted.tx.push(...ids(r)));
    if (plan.tanks.delete.length) {
      // giao dịch của bồn bị xóa cũng mất theo (khóa ngoại ON DELETE CASCADE): xóa trước để biết mã mà báo các máy
      step(withIds(plan.tanks.delete, (among) => `DELETE FROM public.kovanano_tx WHERE tank_id IN ${among} RETURNING id`), (r) => deleted.tx.push(...ids(r)));
      step(withIds(plan.tanks.delete, (among) => `DELETE FROM public.kovanano_tanks WHERE id IN ${among} RETURNING id`), (r) => deleted.tanks.push(...ids(r)));
    }
    if (plan.materials.delete.length) {
      // bồn đang gán nguyên liệu bị xóa được bỏ gán (ON DELETE SET NULL): nhớ mã các bồn đó trong giao dịch để cuối cùng đọc lại bản mới
      step(
        withIds(
          plan.materials.delete,
          (among) => `SELECT set_config('kovanano.unlinked', COALESCE((SELECT json_agg(id) FROM public.kovanano_tanks WHERE material_id IN ${among}), '[]')::text, true)`,
        ),
      );
      step(withIds(plan.materials.delete, (among) => `DELETE FROM public.kovanano_materials WHERE id IN ${among} RETURNING id`), (r) => deleted.materials.push(...ids(r)));
    }

    const put = (kind: Kind, list: Row[], upsert: boolean) => {
      if (list.length) step({ sql: (v) => insertSql(TABLES[kind], upsert, v), value: list }, (r) => rows[kind].push(...r));
    };
    put('materials', [...plan.materials.insert, ...plan.materials.update], true);
    put('tanks', [...plan.tanks.insert, ...plan.tanks.update], true);
    put('tx', plan.tx.insert, false);
    put('tx', plan.tx.update, true);

    if (plan.materials.delete.length) {
      step(
        `SELECT ${TABLES.tanks.select} FROM public.kovanano_tanks WHERE id IN (SELECT jsonb_array_elements_text(current_setting('kovanano.unlinked')::jsonb))`,
        (r) => {
          const written = new Set(ids(rows.tanks));
          rows.tanks.push(...r.filter((t) => !written.has(t.id as string)));
        },
      );
    }
    const settingsAt = plan.settings
      ? step({ sql: (v) => `INSERT INTO public.kovanano_settings (id, data) VALUES (1, ${v}) ON CONFLICT (id) DO UPDATE SET data = excluded.data RETURNING data`, value: plan.settings })
      : -1;
    // Nếu sửa ngoài API trước lượt kiểm tra định kỳ, phải báo tải lại cùng lần ghi này.
    // xmin là mã giao dịch đã thêm dòng nhật ký. Bỏ các dòng do giao dịch hiện tại ghi.
    const versionAt = step({
      sql: (known) => `SELECT (${VERSION_SQL}) AS v, EXISTS (
        SELECT 1 FROM public.kovanano_audit WHERE id > (${known})::bigint
        AND xmin IS DISTINCT FROM pg_current_xact_id_if_assigned()::xid
      ) AS external`,
      value: this.knownVersion,
    });

    const results = await this.db.batch(
      steps.map((s) => s.statement),
      { actorId: user.id },
    );
    steps.forEach((s, i) => s.take?.(results[i]));
    const settings = settingsAt >= 0 ? (results[settingsAt][0].data as Record<string, unknown>) : undefined;
    const { v, external } = results[versionAt][0];
    const change = { version: v as number, by: { id: user.id, name: user.full_name || user.username }, rows, deleted, ...(settings ? { settings } : {}) };
    return { change, external: external as boolean };
  }

  /** Thay đổi làm ngoài API (SQL Editor, quay dữ liệu về thời điểm trước): báo các máy đang mở tải lại toàn bộ */
  private async checkExternal(): Promise<void> {
    if (!this.db.ready || !this.events.count) return;
    const [{ v }] = await this.db.query<{ v: number }>(VERSION_SQL);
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
    const [{ v }] = await this.db.query<{ v: number }>(VERSION_SQL);
    if (this.knownVersion < 0) this.knownVersion = v;
    return v;
  }
}
