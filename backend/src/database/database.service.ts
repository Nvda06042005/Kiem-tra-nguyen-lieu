import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Pool, types } from 'pg';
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

/** Truy vấn trong một giao dịch */
export type Q = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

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
      pool = new Pool({ ...pgConfig(config.databaseUrl), max: 5, idleTimeoutMillis: 30_000 });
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
   * Chạy trong một giao dịch. `actorId` = tài khoản đang thao tác: trigger trên PostgreSQL ghi vào
   * updated_by / created_by và nhật ký kovanano_audit (đọc bằng current_setting('kovanano.user_id')).
   */
  async tx<T>(actorId: string | null, fn: (q: Q) => Promise<T>, options: { readOnly?: boolean } = {}): Promise<T> {
    const client = await this.requirePool().connect();
    let broken: Error | undefined;
    try {
      await client.query(options.readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      if (actorId) await client.query("SELECT set_config('kovanano.user_id', $1, true)", [actorId]);
      const q: Q = async <R>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as R[];
      const result = await fn(q);
      await client.query('COMMIT');
      return result;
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
