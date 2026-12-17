import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Pool, types } from 'pg';
import { hashPassword, passwordProblem } from '../auth/passwords';
import { config } from '../config';
import { applyMigrations, pgConfig } from './migrator';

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

/** missing_url: chưa đặt DATABASE_URL · starting: đang chạy migration · ok: sẵn sàng */
export type DatabaseStatus = 'missing_url' | 'starting' | 'ok';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Database');
  private pool: Pool | null = null;
  ready = false;
  status: DatabaseStatus = 'starting';
  /** Có ít nhất một quản trị viên đang hoạt động (trang đăng nhập dùng để hướng dẫn cài đặt) */
  adminReady = false;

  async onModuleInit(): Promise<void> {
    if (!config.databaseUrl) {
      this.status = 'missing_url';
      this.logger.error('Chưa đặt DATABASE_URL — API dữ liệu sẽ trả lỗi 503. Đặt chuỗi kết nối Supabase (Session pooler) trên Render.');
      return;
    }
    // Không phục vụ bản phát hành mới trên một cơ sở dữ liệu migration lỗi hoặc dở dang
    const applied = await applyMigrations(config.databaseUrl, config.migrationsDir);
    this.logger.log(`Cơ sở dữ liệu sẵn sàng: ${applied.length} migration mới${applied.length ? ` (${applied.join(', ')})` : ''}`);
    this.pool = new Pool({ ...pgConfig(config.databaseUrl), max: 5, idleTimeoutMillis: 30_000 });
    this.pool.on('error', () => this.logger.error('Mất kết nối PostgreSQL (chi tiết kết nối đã ẩn)'));
    await this.ensureAdmin();
    this.ready = true;
    this.status = 'ok';
  }

  async onModuleDestroy(): Promise<void> {
    this.ready = false;
    await this.pool?.end().catch(() => undefined);
    this.pool = null;
  }

  private requirePool(): Pool {
    if (!this.pool) {
      throw new ServiceUnavailableException(
        this.status === 'missing_url'
          ? 'Máy chủ chưa được kết nối cơ sở dữ liệu (thiếu DATABASE_URL trên Render).'
          : 'Máy chủ đang khởi động, thử lại sau ít giây.',
      );
    }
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

  /** Chưa có quản trị viên nào đang hoạt động → tạo (hoặc mở lại) tài khoản ADMIN_USERNAME với mật khẩu tạm ADMIN_PASSWORD. */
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
       VALUES ($1, $2, 'admin', $3, true)
       ON CONFLICT (username) DO UPDATE SET role = 'admin', is_active = true, must_change_password = true,
         password_hash = excluded.password_hash, token_version = public.kovanano_users.token_version + 1, updated_at = now()`,
      [config.adminUsername, config.adminFullName, hash],
    );
    this.adminReady = true;
    this.logger.log(`Đã tạo tài khoản quản trị "${config.adminUsername}" (mật khẩu tạm = ADMIN_PASSWORD, đổi ở lần đăng nhập đầu tiên).`);
  }
}
