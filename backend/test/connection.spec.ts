import { Client } from 'pg';
import { explainConnectionError, MigrationError, pgConfig } from '../src/database/migrator';

const HOST = 'aws-0-ap-southeast-1.pooler.supabase.com';
const url = (password: string) => `postgresql://postgres.abc:${password}@${HOST}:5432/postgres`;
/** Đọc lại đúng như node-postgres sẽ dùng để kết nối */
const parsed = (databaseUrl: string) => {
  const c = new Client(pgConfig(databaseUrl)) as Client & { password?: string };
  return { user: c.user, password: c.password, host: c.host, port: c.port, database: c.database };
};
const thrown = (fn: () => unknown): Error | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e as Error;
  }
};
const pgError = (message: string, code: string) => Object.assign(new Error(message), { code });

describe('DATABASE_URL (chuỗi kết nối)', () => {
  it('mật khẩu dán thẳng có ký tự đặc biệt vẫn đọc đúng', () => {
    for (const password of ['p@ss', 'a#b?c/d', 'x:y%z', 'Kova@2026#!', 'có dấu cách']) {
      expect(parsed(url(password))).toEqual({ user: 'postgres.abc', password, host: HOST, port: 5432, database: 'postgres' });
    }
  });

  it('mật khẩu đã mã hóa theo URL giữ nguyên nghĩa', () => {
    expect(parsed(url('p%40ss%23')).password).toBe('p@ss#');
  });

  it('bỏ dấu [ ] còn sót từ mẫu; báo khi chưa thay [YOUR-PASSWORD]', () => {
    expect(parsed(url('[MatKhau123]')).password).toBe('MatKhau123');
    expect(thrown(() => pgConfig(url('[YOUR-PASSWORD]')))?.message).toMatch(/YOUR-PASSWORD/);
    expect(thrown(() => pgConfig(url('[YOUR-DATABASE-PASSWORD]')))).toBeInstanceOf(MigrationError);
  });

  it('chuỗi sai dạng: báo tiếng Việt, không nhắc lại mật khẩu', () => {
    for (const bad of ['', 'mysql://u:bi-mat@h/db', 'https://abc.supabase.co', 'postgresql://u:bi-mat@']) {
      const err = thrown(() => pgConfig(bad));
      expect(err).toBeInstanceOf(MigrationError);
      expect(err!.message).toMatch(/DATABASE_URL/);
      expect(err!.message).not.toMatch(/bi-mat/);
    }
  });

  it('SSL: mặc định bật; sslmode=disable chỉ dành cho cơ sở dữ liệu trên máy', () => {
    expect(pgConfig(url('pw')).ssl).toEqual({ rejectUnauthorized: false });
    const local = pgConfig('postgresql://postgres@127.0.0.1:5432/kn?sslmode=disable');
    expect(local.ssl).toBe(false);
    expect(local.connectionString).not.toMatch(/sslmode/);
    expect(parsed('postgresql://postgres@127.0.0.1:5432/kn?sslmode=disable')).toMatchObject({ user: 'postgres', host: '127.0.0.1', database: 'kn' });
  });
});

describe('lý do không kết nối được cơ sở dữ liệu', () => {
  it('sai mật khẩu, sai chuỗi, Direct connection: báo rõ cách sửa, không tự thử lại', () => {
    expect(explainConnectionError(pgError('password authentication failed for user "postgres"', '28P01'), url('pw'))).toEqual({ problem: expect.stringMatching(/Sai mật khẩu/), retry: false });
    expect(explainConnectionError(pgError('Tenant or user not found', 'XX000'), url('pw'))).toEqual({ problem: expect.stringMatching(/Session pooler/), retry: false });
    const direct = 'postgresql://postgres:pw@db.abc.supabase.co:5432/postgres';
    expect(explainConnectionError(pgError('getaddrinfo ENOTFOUND db.abc.supabase.co', 'ENOTFOUND'), direct)).toEqual({ problem: expect.stringMatching(/Direct connection/), retry: false });
    expect(explainConnectionError(new MigrationError('DATABASE_URL vẫn còn chữ [YOUR-PASSWORD]'), url('[YOUR-PASSWORD]'))).toEqual({ problem: expect.stringMatching(/YOUR-PASSWORD/), retry: false });
  });

  it('lỗi mạng, Supabase tạm dừng: tự thử lại', () => {
    expect(explainConnectionError(pgError('connect ETIMEDOUT 1.2.3.4:5432', 'ETIMEDOUT'), url('pw'))).toEqual({ problem: expect.stringMatching(/tạm dừng/), retry: true });
    expect(explainConnectionError(new Error('Connection terminated due to connection timeout'), url('pw')).retry).toBe(true);
    expect(explainConnectionError(pgError('getaddrinfo ENOTFOUND sai-ten.example', 'ENOTFOUND'), 'postgresql://u:pw@sai-ten.example:5432/postgres')).toEqual({ problem: expect.stringMatching(/sai-ten\.example/), retry: true });
  });
});
