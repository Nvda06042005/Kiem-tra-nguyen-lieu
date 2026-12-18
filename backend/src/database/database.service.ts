import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Pool, QueryResult, types } from 'pg';
import { hashPassword, passwordProblem } from '../auth/passwords';
import { config } from '../config';
import { applyMigrations, checkConnection, explainConnectionError, pgConfig } from './migrator';

// numeric và bigint trả về dạng số JSON (khối lượng, mốc thời gian created_ms, số thứ tự nhật ký) như trước đây
types.setTypeParser(1700, (v: string) => Number(v));
types.setTypeParser(20, (v: string) => Number(v));

export type Role = 'admin' | 'operator' | 'viewer';
export const ROLES: Role[] = ['admin', 'operator', 'viewer'];

export interface UserRow {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  password_hash: string;
  must_change_password: boolean;
  is_active: boolean;
  token_version: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export const USER_COLUMNS = 'id, username, full_name, role, password_hash, must_change_password, is_active, token_version, created_at, updated_at, last_login_at';

/**
 * Chuỗi chữ để chèn thẳng vào câu SQL. Cách làm giống hệt escapeLiteral của node-postgres: nhân đôi ' và \, có \ thì viết
 * dạng E'…'. Bài kiểm thử so kết quả với escapeLiteral. Viết lại vì escapeLiteral nối từng ký tự, rất chậm với chuỗi dài.
 */
export function sqlText(value: string): string {
  if (value.includes('\0')) throw new Error('Chuỗi có ký tự NUL');
  let backslash = false;
  const body = value.replace(/['\\]/g, (c) => {
    if (c === '\\') backslash = true;
    return c + c;
  });
  return `${backslash ? ' E' : ''}'${body}'`;
}

/** Câu lệnh của DatabaseService.batch: câu cố định, hoặc câu có một giá trị JSON (`sql(chỗ_đặt)` dựng câu quanh giá trị) */
export type Statement = string | { sql: (value: string) => string; value: unknown };

/** Giá trị JSON (tổng số ký tự) tới mức này thì chèn thẳng vào câu và gửi cả giao dịch một lượt; lớn hơn thì gửi kèm tham số */
const INLINE_LIMIT = 256 * 1024;

/** missing_url: chưa đặt DATABASE_URL · starting: đang kết nối / chạy migration · error: chưa kết nối được (xem problem) · ok: sẵn sàng */
export type DatabaseStatus = 'missing_url' | 'starting' | 'error' | 'ok';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Database');
  private pool: Pool | null = null;
  ready = false;
  status: DatabaseStatus = 'starting';
  /** Có ít nhất một quản trị viên đang hoạt động (trang đăng nhập dùng để hướng dẫn cài đặt) */
  adminReady = false;
  /** Lý do chưa kết nối được cơ sở dữ liệu (tiếng Việt, không chứa mật khẩu) — /api/health và lời báo khi đăng nhập */
  problem = '';
  private retryTimer: NodeJS.Timeout | null = null;
  private retryDelay = 0;
  private destroyed = false;

  async onModuleInit(): Promise<void> {
    if (!config.databaseUrl) {
      this.status = 'missing_url';
      this.logger.error('Chưa đặt DATABASE_URL — API dữ liệu sẽ trả lỗi 503. Đặt chuỗi kết nối Supabase (Session pooler) trên Render.');
      return;
    }
    await this.connect(true);
  }

  /**
   * Kết nối → migration → tài khoản quản trị. Không kết nối được (sai mật khẩu, sai chuỗi, Supabase tạm dừng…) thì máy chủ vẫn
   * chạy, báo lý do ở /api/health và khi đăng nhập; lỗi mạng thì tự thử lại. Lỗi migration lúc khởi động thì dừng hẳn để Render
   * giữ bản đang chạy — không phục vụ bản mới trên cơ sở dữ liệu migration lỗi hoặc dở dang.
   */
  private async connect(startup: boolean): Promise<void> {
    this.retryTimer = null;
    try {
      await checkConnection(config.databaseUrl);
    } catch (exc) {
      const { problem, retry } = explainConnectionError(exc, config.databaseUrl);
      this.status = 'error';
      this.problem = problem;
      this.retryDelay = retry ? Math.min(300, this.retryDelay ? this.retryDelay * 2 : config.connectRetrySeconds) : 0;
      this.logger.error(`Chưa kết nối được cơ sở dữ liệu: ${problem}${retry ? ` Thử lại sau ${this.retryDelay} giây.` : ''}`);
      if (retry && !this.destroyed) {
        this.retryTimer = setTimeout(() => void this.connect(false), this.retryDelay * 1000);
        this.retryTimer.unref();
      }
      return;
    }
    let pool: Pool | null = null;
    try {
      const applied = await applyMigrations(config.databaseUrl, config.migrationsDir);
      this.logger.log(`Cơ sở dữ liệu sẵn sàng: ${applied.length} migration mới${applied.length ? ` (${applied.join(', ')})` : ''}`);
      // Mở kết nối mới tới Supabase tốn vài lượt đi về (TCP, TLS, xác thực): giữ kết nối rảnh 10 phút; gói giữ kết nối mỗi phút
      // để thiết bị mạng giữa đường không lặng lẽ cắt kết nối đang rảnh
      pool = new Pool({ ...pgConfig(config.databaseUrl), max: 5, idleTimeoutMillis: 10 * 60_000, keepAlive: true, keepAliveInitialDelayMillis: 60_000 });
      pool.on('error', () => this.logger.error('Mất kết nối PostgreSQL (chi tiết kết nối đã ẩn)'));
      this.pool = pool;
      await this.ensureAdmin();
    } catch (exc) {
      this.pool = null;
      await pool?.end().catch(() => undefined);
      if (startup) throw exc;
      this.status = 'error';
      this.problem = `Lỗi cập nhật cấu trúc cơ sở dữ liệu: ${(exc as Error).message}`;
      this.logger.error(this.problem);
      return;
    }
    if (this.destroyed) {
      this.pool = null;
      await pool.end().catch(() => undefined);
      return;
    }
    this.ready = true;
    this.status = 'ok';
    this.problem = '';
    this.retryDelay = 0;
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    this.ready = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    await this.pool?.end().catch(() => undefined);
    this.pool = null;
  }

  /** Lời báo 503 khi chưa dùng được cơ sở dữ liệu */
  unavailableMessage(): string {
    if (this.status === 'missing_url') return 'Máy chủ chưa được kết nối cơ sở dữ liệu (thiếu DATABASE_URL trên Render).';
    if (this.status === 'error') return `Máy chủ chưa kết nối được cơ sở dữ liệu: ${this.problem}`;
    return 'Máy chủ đang khởi động, thử lại sau ít giây.';
  }

  private requirePool(): Pool {
    if (!this.pool) throw new ServiceUnavailableException(this.unavailableMessage());
    return this.pool;
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.requirePool().query(sql, params)).rows as T[];
  }

  /**
   * Nhiều câu lệnh trong MỘT giao dịch: lỗi ở câu nào thì hủy cả giao dịch (hoặc ghi hết, hoặc không ghi gì).
   * Trả về các dòng của từng câu theo thứ tự.
   * - `actorId` = tài khoản đang thao tác: trigger ghi updated_by / created_by và nhật ký kovanano_audit
   *   (đọc bằng current_setting('kovanano.user_id')).
   * - `readOnly`: chỉ đọc, mọi câu thấy cùng một ảnh dữ liệu.
   *
   * Máy chủ API ở xa cơ sở dữ liệu (mỗi lượt đi về ~170 ms) nên gửi từng câu một thì chậm. Vì vậy dữ liệu nhỏ (các lần lưu
   * thường ngày) được chèn thẳng vào câu bằng sqlText, và cả giao dịch đi MỘT lượt. Dữ liệu lớn (khôi phục file sao lưu, nhập
   * nhiều dòng) gửi từng câu kèm tham số, vì chèn chuỗi rất dài tốn CPU hơn các lượt đi về tiết kiệm được.
   */
  async batch(statements: Statement[], options: { actorId?: string; readOnly?: boolean } = {}): Promise<Array<Record<string, unknown>[]>> {
    const begin = options.readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN';
    const json = statements.map((s) => (typeof s === 'string' ? '' : JSON.stringify(s.value)));
    const inline = json.reduce((n, j) => n + j.length, 0) <= INLINE_LIMIT;
    const client = await this.requirePool().connect();
    let broken: Error | undefined;
    try {
      if (inline) {
        const head = [begin];
        if (options.actorId) head.push(`SELECT set_config('kovanano.user_id', ${sqlText(options.actorId)}, true)`);
        const body = statements.map((s, i) => (typeof s === 'string' ? s : s.sql(`${sqlText(json[i])}::jsonb`)));
        // nhiều câu trong một chuỗi (giao thức truy vấn đơn giản): node-postgres trả về một kết quả cho mỗi câu
        const results = (await client.query([...head, ...body, 'COMMIT'].join(';\n'))) as unknown as QueryResult<Record<string, unknown>>[];
        return results.slice(head.length, head.length + statements.length).map((r) => r.rows);
      }
      await client.query(begin);
      if (options.actorId) await client.query("SELECT set_config('kovanano.user_id', $1, true)", [options.actorId]);
      const out: Array<Record<string, unknown>[]> = [];
      for (const [i, s] of statements.entries()) {
        out.push((await client.query<Record<string, unknown>>(typeof s === 'string' ? s : s.sql('$1::jsonb'), typeof s === 'string' ? [] : [json[i]])).rows);
      }
      await client.query('COMMIT');
      return out;
    } catch (exc) {
      await client.query('ROLLBACK').catch((e: Error) => { broken = e; });
      throw exc;
    } finally {
      client.release(broken);
    }
  }

  /** Chưa có quản trị viên nào đang hoạt động → tạo (hoặc mở lại) tài khoản ADMIN_USERNAME với mật khẩu ADMIN_PASSWORD (dùng luôn, không bắt đổi). */
  private async ensureAdmin(): Promise<void> {
    const [{ n }] = await this.query<{ n: number }>("SELECT count(*)::int AS n FROM public.kovanano_users WHERE role = 'admin' AND is_active");
    if (n > 0) {
      this.adminReady = true;
      return;
    }
    if (!config.adminPassword) {
      this.logger.warn('Chưa có tài khoản quản trị: đặt biến ADMIN_PASSWORD trên Render rồi khởi động lại để tạo tài khoản "' + config.adminUsername + '".');
      return;
    }
    const problem = passwordProblem(config.adminPassword, config.adminUsername) ?? (/^[a-z0-9._-]{3,40}$/.test(config.adminUsername) ? null : 'ADMIN_USERNAME không hợp lệ');
    if (problem) {
      this.logger.error(`Không tạo được tài khoản quản trị: ${problem}`);
      return;
    }
    const hash = await hashPassword(config.adminPassword, config.adminUsername);
    await this.query(
      `INSERT INTO public.kovanano_users (username, full_name, role, password_hash, must_change_password)
       VALUES ($1, $2, 'admin', $3, false)
       ON CONFLICT (username) DO UPDATE SET role = 'admin', is_active = true, must_change_password = false,
         password_hash = excluded.password_hash, token_version = public.kovanano_users.token_version + 1, updated_at = now()`,
      [config.adminUsername, config.adminFullName, hash],
    );
    this.adminReady = true;
    this.logger.log(`Đã tạo tài khoản quản trị "${config.adminUsername}" (mật khẩu = ADMIN_PASSWORD).`);
  }
}
