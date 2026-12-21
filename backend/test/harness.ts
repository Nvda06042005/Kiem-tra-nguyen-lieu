/**
 * Hạ tầng kiểm thử: một cụm PostgreSQL tạm (initdb/pg_ctl) cho cả lượt chạy, mỗi file kiểm thử một cơ sở dữ liệu riêng.
 * Không dùng dữ liệu thật. Không tìm thấy PostgreSQL thì các bài cần cơ sở dữ liệu được bỏ qua (đặt POSTGRES_BIN để chỉ đường).
 * File này vừa là globalSetup/globalTeardown của Jest (export default), vừa cung cấp hàm tiện ích cho các bài kiểm thử.
 */
import { spawnSync } from 'child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync } from 'fs';
import { AddressInfo, createServer } from 'net';
import { tmpdir } from 'os';
import { basename, dirname, join } from 'path';
import { Client } from 'pg';
import type { INestApplication } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';

const PREFIX = 'kovanano_nest_test_';
const cluster = globalThis as typeof globalThis & { __pg?: { bin: string; root: string; data: string } };

function postgresBin(): string | null {
  if (process.env.POSTGRES_BIN) return process.env.POSTGRES_BIN;
  const exe = process.platform === 'win32' ? 'initdb.exe' : 'initdb';
  for (const dir of (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':')) if (dir && existsSync(join(dir, exe))) return dir;
  const base = join(process.env.ProgramFiles ?? 'C:/Program Files', 'PostgreSQL');
  if (!existsSync(base)) return null;
  for (const v of readdirSync(base).sort((a, b) => Number(b) - Number(a))) if (existsSync(join(base, v, 'bin', exe))) return join(base, v, 'bin');
  return null;
}

/** Ghi đầu ra ra file thay vì pipe: trên Windows tiến trình con của postgres giữ pipe làm lệnh treo */
function runPg(bin: string, root: string, tool: string, args: string[]): void {
  const log = join(root, `${tool}-command.log`);
  const fd = openSync(log, 'w');
  const result = spawnSync(join(bin, tool), args, { stdio: ['ignore', fd, fd], timeout: 90_000, windowsHide: true });
  closeSync(fd);
  if (result.status !== 0) throw new Error(`${tool} failed: ${readFileSync(log, 'utf8')}`);
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

export default async function globalSetupOrTeardown(): Promise<void> {
  if (cluster.__pg) {
    const { bin, root, data } = cluster.__pg;
    cluster.__pg = undefined;
    runPg(bin, root, 'pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    // Chỉ xóa đúng thư mục tạm do bài kiểm thử tạo ra
    if (dirname(root) === realpathSync(tmpdir()) && basename(root).startsWith(PREFIX)) rmSync(root, { recursive: true, force: true });
    return;
  }
  if (process.env.TEST_PG_URL) return; // dùng máy chủ PostgreSQL có sẵn
  const bin = postgresBin();
  if (!bin) {
    // CI đặt REQUIRE_POSTGRES=1: thiếu PostgreSQL là lỗi, không lặng lẽ bỏ qua các bài kiểm thử cơ sở dữ liệu
    if (process.env.REQUIRE_POSTGRES) throw new Error('REQUIRE_POSTGRES: không tìm thấy initdb/pg_ctl — đặt POSTGRES_BIN');
    process.env.TEST_PG_URL = '';
    console.warn('Không tìm thấy PostgreSQL (initdb/pg_ctl) — bỏ qua các bài kiểm thử cần cơ sở dữ liệu; đặt POSTGRES_BIN');
    return;
  }
  const root = realpathSync(mkdtempSync(join(tmpdir(), PREFIX)));
  const data = join(root, 'pgdata');
  const port = await freePort();
  runPg(bin, root, 'initdb', ['-D', data, '-U', 'test_runner', '-A', 'trust', '-E', 'UTF8', '--no-locale']);
  // Trên Linux ổ cắm Unix mặc định nằm ở /var/run/postgresql (người dùng thường không có quyền ghi): đặt vào thư mục tạm
  const socketDir = process.platform === 'win32' ? '' : ` -k ${root}`;
  runPg(bin, root, 'pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-o', `-h 127.0.0.1 -p ${port}${socketDir} -c fsync=off -c synchronous_commit=off -c full_page_writes=off`, '-w', 'start']);
  cluster.__pg = { bin, root, data };
  process.env.TEST_PG_URL = `postgresql://test_runner@127.0.0.1:${port}/postgres?sslmode=disable`;
}

// ---------------------------------------------------------------------- Cơ sở dữ liệu & ứng dụng
export const hasPostgres = (): boolean => Boolean(process.env.TEST_PG_URL);
/** describe chỉ chạy khi có PostgreSQL */
export const describeDb = (name: string, fn: () => void): void => (hasPostgres() ? describe : describe.skip)(name, fn);

const plain = (url: string) => url.replace('?sslmode=disable', '');

export async function createDatabase(name: string): Promise<string> {
  const base = process.env.TEST_PG_URL!;
  const client = new Client({ connectionString: plain(base) });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${name}`);
  } finally {
    await client.end();
  }
  return base.replace('/postgres?', `/${name}?`);
}

export async function sql<T = Record<string, unknown>>(url: string, text: string, params: unknown[] = []): Promise<T[]> {
  const client = new Client({ connectionString: plain(url) });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

/** Các thư mục tạm file kiểm thử này đã tạo: tự xóa khi chạy xong file (globalSetup cũng nạp file này, ở đó không có afterAll) */
const tempDirs: string[] = [];
if (typeof afterAll === 'function') afterAll(() => tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** Thư mục tạm để chép file migration vào cho một bài kiểm thử */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kovanano_mig_'));
  tempDirs.push(dir);
  return dir;
}

export interface Started {
  app: INestApplication;
  base: string;
  url: string;
  moduleRef: TestingModule;
  close(): Promise<void>;
}

/** Tài khoản quản trị máy chủ tự tạo (ADMIN_USERNAME viết hoa như trên Render; lưu thành chữ thường) */
export const ADMIN = { username: 'KOVANL', password: 'Admin-Bootstrap-1' };

/** Khởi động backend NestJS thật trên cổng ngẫu nhiên với cơ sở dữ liệu riêng. `env` ghi đè biến môi trường. */
export async function startApp(dbName: string, env: Record<string, string> = {}, existingUrl?: string): Promise<Started> {
  const url = existingUrl ?? (await createDatabase(dbName));
  Object.assign(process.env, {
    DATABASE_URL: url,
    AUTH_SECRET_KEY: 'kovanano-test-secret',
    ADMIN_USERNAME: ADMIN.username,
    ADMIN_PASSWORD: ADMIN.password,
    BCRYPT_ROUNDS: '4',
    CHANGE_WATCH_SECONDS: '0',
    EVENTS_HEARTBEAT_SECONDS: '20',
    // sao lưu tự động tắt trong kiểm thử (bài kiểm thử sao lưu tự bật)
    BACKUP_CHECK_MINUTES: '0',
    BACKUP_FIRST_DELAY_SECONDS: '0',
    BACKUP_KEEP: '365',
    BACKUP_MAX_MB: '250',
    BACKUP_MIN_KEEP: '30',
    ...env,
  });
  const { config } = await import('../src/config');
  // config được đọc một lần cho mỗi file kiểm thử: cập nhật theo env của lần khởi động này
  Object.assign(config, {
    databaseUrl: process.env.DATABASE_URL ?? '',
    adminPassword: process.env.ADMIN_PASSWORD ?? '',
    changeWatchSeconds: Number(process.env.CHANGE_WATCH_SECONDS) || 0,
    connectRetrySeconds: Number(process.env.DB_RETRY_SECONDS) || 30,
    heartbeatSeconds: Number(process.env.EVENTS_HEARTBEAT_SECONDS) || 20,
    backupCheckMinutes: Number(process.env.BACKUP_CHECK_MINUTES) || 0,
    backupFirstDelaySeconds: Number(process.env.BACKUP_FIRST_DELAY_SECONDS) || 0,
    backupKeep: Number(process.env.BACKUP_KEEP) || 365,
    backupMaxMb: Number(process.env.BACKUP_MAX_MB) || 0,
    backupMinKeep: Number(process.env.BACKUP_MIN_KEEP) || 30,
    bcryptRounds: 4,
  });
  const { Test } = await import('@nestjs/testing');
  const { AppModule, configureApp } = await import('../src/app.module');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(moduleRef.createNestApplication({ logger: ['error'] }));
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${port}`, url, moduleRef, close: () => app.close() };
}

// ---------------------------------------------------------------------- HTTP
export interface Res<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

export async function call<T = any>(base: string, method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}): Promise<Res<T>> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

/** Quản trị viên tạo từ ADMIN_USERNAME / ADMIN_PASSWORD đăng nhập (dùng được ngay, không bắt đổi mật khẩu) → token */
export async function adminToken(base: string): Promise<string> {
  const login = await call(base, 'POST', '/api/auth/login', ADMIN);
  if (login.status !== 200 || login.body.user.must_change_password) throw new Error(`Không đăng nhập được: ${JSON.stringify(login.body)}`);
  return login.body.token;
}

/** Quản trị viên tạo tài khoản; người đó đăng nhập (không bắt đổi mật khẩu) → token */
export async function makeUser(base: string, admin: string, username: string, role: 'admin' | 'operator' | 'viewer', fullName = username): Promise<{ id: string; token: string }> {
  const password = `Mat-khau-${username}`;
  const created = await call(base, 'POST', '/api/users', { username, full_name: fullName, role, password, must_change_password: false }, admin);
  if (created.status !== 201) throw new Error(`Không tạo được tài khoản: ${JSON.stringify(created.body)}`);
  const login = await call(base, 'POST', '/api/auth/login', { username, password });
  if (login.status !== 200) throw new Error(`Không đăng nhập được: ${JSON.stringify(login.body)}`);
  return { id: created.body.user.id, token: login.body.token };
}

export interface SseEvent {
  event: string;
  data: any;
}

/** Mở kênh cập nhật tức thì như trình duyệt (fetch + header Authorization); gom sự kiện nhận được */
export async function openEvents(base: string, token: string) {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/events`, { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, signal: ctrl.signal });
  const events: SseEvent[] = [];
  const waiters: Array<() => void> = [];
  let closed = false;
  if (res.ok && res.body) {
    void (async () => {
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            let event = 'message';
            const data: string[] = [];
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) data.push(line.slice(5).trim());
            }
            if (data.length) events.push({ event, data: JSON.parse(data.join('\n')) });
            waiters.splice(0).forEach((w) => w());
          }
        }
      } catch {
        /* đã đóng */
      }
      closed = true;
      waiters.splice(0).forEach((w) => w());
    })();
  }
  /** Chờ tới khi có sự kiện thỏa điều kiện (hoặc hết giờ) */
  const waitFor = async (pred: (e: SseEvent) => boolean, ms = 5000): Promise<SseEvent> => {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = events.find(pred);
      if (hit) return hit;
      if (closed) throw new Error(`Kênh đã đóng; đã nhận: ${events.map((e) => e.event).join(', ')}`);
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`Hết giờ chờ sự kiện; đã nhận: ${events.map((e) => e.event).join(', ')}`);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, left);
        waiters.push(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  };
  return { status: res.status, events, waitFor, isClosed: () => closed, close: () => ctrl.abort() };
}

/** Dòng mẫu theo đúng cột SQL (như KNDbMap của giao diện gửi lên) */
export const rows = {
  material: (id: string, code: string, extra: Record<string, unknown> = {}) => ({
    id, code, name: `Nguyên liệu ${code}`, density: 1.05, lead_time_days: 3, safety_days: 2, note: '', extra: {}, ...extra,
  }),
  tank: (id: string, code: string, extra: Record<string, unknown> = {}) => ({
    id, code, name: `Bồn ${code}`, material_id: null, location: '', note: '', shape: 'vcyl',
    geometry: { D: 1200, H: 1500, bottom: 'flat' }, max_fill_pct: 95, low_pct: 20, crit_pct: 10, dead_volume_l: 0, ref_height_mm: 0, extra: {}, ...extra,
  }),
  tx: (id: string, tankId: string, extra: Record<string, unknown> = {}) => ({
    id, tank_id: tankId, type: 'refill', ts: '2026-12-16T01:00:00.000Z', qty_kg: 100, qty_l: null, measured_kg: null, density: 1.05,
    unit: 'kg', height_mm: null, volume_l: null, input: null, material_id: null, material_name: null, lot: 'L-01', supplier: null,
    doc_no: null, batch_no: null, product: null, reason: null, operator: 'An', note: null, created_ms: 1765846800000, extra: {}, ...extra,
  }),
};

export const plan = (p: Record<string, unknown>) => ({
  materials: { insert: [], update: [], delete: [] },
  tanks: { insert: [], update: [], delete: [] },
  tx: { insert: [], update: [], delete: [] },
  settings: null,
  ...p,
});
