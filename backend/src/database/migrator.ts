/**
 * Migration PostgreSQL theo thứ tự, có checksum — chạy khi backend khởi động và bằng lệnh `npm run migrate`.
 * Lịch sử ghi ở bảng public.kovanano_schema_migrations; checksum = SHA-256 của nội dung (bỏ BOM, CRLF -> LF)
 * nên file lấy về trên Windows và Linux cho cùng kết quả. Không sửa file đã chạy: tạo file mới.
 */
import { createHash } from 'crypto';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { Client, ClientConfig } from 'pg';

export class MigrationError extends Error {}

export interface Migration {
  version: number;
  name: string;
  sql: string;
  checksum: string;
}

export const HISTORY_TABLE = 'kovanano_schema_migrations';
const FILENAME = /^([0-9]{3,})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;
/** Khóa advisory riêng của KovaNano: nhiều tiến trình khởi động cùng lúc thì xếp hàng */
const LOCK_ID = BigInt('0x4B4F56414E414E4F').toString();
const FORBIDDEN_FIRST = new Set(['BEGIN', 'START', 'COMMIT', 'END', 'ROLLBACK', 'ABORT', 'SAVEPOINT', 'RELEASE', 'VACUUM', 'DISCARD']);
const FORBIDDEN = /^(?:PREPARE\s+TRANSACTION|ALTER\s+SYSTEM|(?:CREATE|DROP)\s+DATABASE|(?:CREATE\s+(?:UNIQUE\s+)?INDEX|REINDEX\b.*?)\s+CONCURRENTLY)\b/;

/** Kiểm tra các lệnh cấp ngoài cùng (bỏ qua comment, chuỗi, thân DO $$ ... $$): không được tự mở/đóng transaction. */
export function validateSql(sql: string, name: string): void {
  const plain: string[] = [];
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith('--', i)) {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? sql.length : end + 1;
      plain.push(' ');
    } else if (sql.startsWith('/*', i)) {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth) {
        if (sql.startsWith('/*', i)) {
          depth += 1;
          i += 2;
        } else if (sql.startsWith('*/', i)) {
          depth -= 1;
          i += 2;
        } else i += 1;
      }
      if (depth) throw new MigrationError(`Unclosed SQL comment: ${name}`);
      plain.push(' ');
    } else if (sql[i] === "'" || sql[i] === '"') {
      const quote = sql[i];
      const escapeString = quote === "'" && i > 0 && 'eE'.includes(sql[i - 1]) && (i < 2 || !/[\p{L}\p{N}_]/u.test(sql[i - 2]));
      i += 1;
      let closed = false;
      while (i < sql.length) {
        if (escapeString && sql[i] === '\\') i += 2;
        else if (sql[i] === quote) {
          i += 1;
          if (i < sql.length && sql[i] === quote) i += 1;
          else {
            closed = true;
            break;
          }
        } else i += 1;
      }
      if (!closed) throw new MigrationError(`Unclosed SQL string: ${name}`);
      plain.push(' ');
    } else if (sql[i] === '$' && /^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/.test(sql.slice(i))) {
      const tag = /^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/.exec(sql.slice(i))![0];
      const end = sql.indexOf(tag, i + tag.length);
      if (end < 0) throw new MigrationError(`Unclosed SQL dollar quote: ${name}`);
      i = end + tag.length;
      plain.push(' ');
    } else {
      plain.push(sql[i]);
      i += 1;
    }
  }
  const commands = plain
    .join('')
    .split(';')
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean);
  if (!commands.length) throw new MigrationError(`Migration has no SQL statements: ${name}`);
  for (const command of commands) {
    if (FORBIDDEN_FIRST.has(command.split(/\s+/)[0]) || FORBIDDEN.test(command)) {
      throw new MigrationError(`Migration must run inside the runner's transaction: ${name}`);
    }
  }
}

export function loadMigrations(directory: string): Migration[] {
  let names: string[];
  try {
    if (!statSync(directory).isDirectory()) throw new Error();
    names = readdirSync(directory).filter((f) => f.endsWith('.sql')).sort();
  } catch {
    throw new MigrationError('Migration directory is missing');
  }
  const result: Migration[] = [];
  const versions = new Set<number>();
  for (const name of names) {
    const match = FILENAME.exec(name);
    if (!match) throw new MigrationError(`Invalid migration filename: ${name}`);
    const version = Number(match[1]);
    if (versions.has(version)) throw new MigrationError(`Duplicate migration number: ${version}`);
    versions.add(version);
    let sql: string;
    try {
      sql = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(join(directory, name)));
    } catch {
      throw new MigrationError(`Cannot read UTF-8 migration: ${name}`);
    }
    sql = sql.replace(/^﻿/, '').replace(/\r\n/g, '\n');
    if (!sql.trim()) throw new MigrationError(`Empty migration: ${name}`);
    validateSql(sql, name);
    result.push({ version, name, sql, checksum: createHash('sha256').update(sql, 'utf8').digest('hex') });
  }
  if (!result.length) throw new MigrationError('No SQL migrations found');
  return result.sort((a, b) => a.version - b.version);
}

/** Chỗ điền mật khẩu trong mẫu chuỗi kết nối của Supabase: [YOUR-PASSWORD] / [YOUR-DATABASE-PASSWORD] */
const PASSWORD_PLACEHOLDER = /^\[?\s*YOUR[-_ ]?(DATABASE[-_ ]?)?PASSWORD\s*\]?$/i;
const URL_SHAPE = 'postgresql://người-dùng:mật-khẩu@máy-chủ:5432/postgres';

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part; // có dấu % lẻ: coi là mật khẩu dán thẳng
  }
}

/**
 * Kết nối PostgreSQL: mặc định bắt buộc SSL (Supabase); chỉ CSDL thử nghiệm trên máy mới ghi sslmode=disable.
 * Chấp nhận mật khẩu dán thẳng có ký tự đặc biệt (@ # / ? % …: tự mã hóa lại) và bỏ dấu [ ] còn sót từ mẫu
 * [YOUR-PASSWORD] của Supabase. Lỗi báo bằng tiếng Việt, không nhắc lại chuỗi kết nối.
 */
export function pgConfig(databaseUrl: string): ClientConfig {
  let raw = databaseUrl.trim();
  if (!raw) throw new MigrationError('Chưa đặt DATABASE_URL.');
  const scheme = /^postgres(?:ql)?:\/\//i.exec(raw);
  if (!scheme) throw new MigrationError(`DATABASE_URL phải có dạng ${URL_SHAPE} — chép chuỗi "Session pooler" ở Supabase → Connect.`);
  const rest = raw.slice(scheme[0].length);
  const at = rest.lastIndexOf('@'); // tên máy chủ không có @ → @ cuối cùng ngăn phần người dùng:mật-khẩu
  if (at >= 0) {
    const userinfo = rest.slice(0, at);
    const colon = userinfo.indexOf(':');
    const user = decodePart(colon < 0 ? userinfo : userinfo.slice(0, colon));
    let password = colon < 0 ? null : decodePart(userinfo.slice(colon + 1));
    if (password !== null && PASSWORD_PLACEHOLDER.test(password)) {
      throw new MigrationError('DATABASE_URL vẫn còn chữ [YOUR-PASSWORD] — thay bằng mật khẩu cơ sở dữ liệu Supabase (bỏ cả dấu [ ]).');
    }
    if (password !== null && password.length > 2 && password.startsWith('[') && password.endsWith(']')) password = password.slice(1, -1);
    const auth = encodeURIComponent(user) + (password === null ? '' : ':' + encodeURIComponent(password));
    raw = `postgresql://${auth}@${rest.slice(at + 1)}`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new MigrationError(`DATABASE_URL không đúng dạng ${URL_SHAPE}.`);
  }
  if (!url.hostname) throw new MigrationError(`DATABASE_URL không đúng dạng ${URL_SHAPE}.`);
  const mode = url.searchParams.get('sslmode');
  url.searchParams.delete('sslmode');
  return { connectionString: url.toString(), ssl: mode === 'disable' ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 15_000 };
}

/** Thử kết nối (SELECT 1) trước khi chạy migration: tách lỗi kết nối khỏi lỗi migration. */
export async function checkConnection(databaseUrl: string): Promise<void> {
  const client = new Client(pgConfig(databaseUrl));
  client.on('error', () => undefined);
  try {
    await client.connect();
    await client.query('SELECT 1');
  } finally {
    await client.end().catch(() => undefined);
  }
}

/**
 * Lý do không kết nối được (tiếng Việt, không chứa mật khẩu) và có nên tự thử lại không. Sai mật khẩu / sai chuỗi thì không
 * thử lại (thử sai nhiều lần có thể bị Supabase tạm chặn); sửa DATABASE_URL trên Render thì máy chủ tự khởi động lại.
 */
export function explainConnectionError(exc: unknown, databaseUrl: string): { problem: string; retry: boolean } {
  if (exc instanceof MigrationError) return { problem: exc.message, retry: false };
  const e = (exc ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  const text = `${code} ${message}`;
  let host = '';
  try {
    host = new URL(String(pgConfig(databaseUrl).connectionString)).hostname;
  } catch {
    /* chuỗi hỏng đã được báo ở trên */
  }
  if (code === '28P01' || /password authentication failed/i.test(text)) {
    return { problem: 'Sai mật khẩu cơ sở dữ liệu trong DATABASE_URL. Quên mật khẩu: Supabase → Connect → Reset database password, rồi sửa DATABASE_URL trên Render.', retry: false };
  }
  if (/tenant or user not found/i.test(text)) {
    return { problem: 'Sai tên người dùng hoặc máy chủ trong DATABASE_URL — chép lại nguyên chuỗi "Session pooler" ở Supabase → Connect.', retry: false };
  }
  if (/^db\.[^.]+\.supabase\.co$/i.test(host)) {
    return { problem: 'DATABASE_URL đang là chuỗi "Direct connection" (chỉ IPv6, Render không kết nối được) — dùng chuỗi "Session pooler" ở Supabase → Connect.', retry: false };
  }
  if (code === '3D000') return { problem: 'Không có cơ sở dữ liệu ghi ở cuối DATABASE_URL (Supabase dùng /postgres).', retry: true };
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) return { problem: `Không tìm thấy máy chủ cơ sở dữ liệu "${host}" — kiểm tra lại DATABASE_URL.`, retry: true };
  if (/ETIMEDOUT|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|timeout|terminated/i.test(text)) {
    return { problem: 'Không kết nối được cơ sở dữ liệu (hết thời gian chờ hoặc bị từ chối) — xem dự án Supabase có đang tạm dừng (Paused) không.', retry: true };
  }
  return { problem: `Không kết nối được cơ sở dữ liệu (${text.trim().slice(0, 160) || 'lỗi không rõ'}).`, retry: true };
}

type History = Map<number, { name: string; checksum: string }>;

async function readHistory(client: Client): Promise<History> {
  const exists = await client.query(`SELECT to_regclass('public.${HISTORY_TABLE}') AS t`);
  const history: History = new Map();
  if (!exists.rows[0].t) return history;
  const rows = await client.query(`SELECT version, name, checksum FROM public.${HISTORY_TABLE} ORDER BY version`);
  for (const r of rows.rows) history.set(Number(r.version), { name: r.name, checksum: r.checksum });
  return history;
}

function validateHistory(migrations: Migration[], history: History): void {
  const files = new Map(migrations.map((m) => [m.version, m]));
  for (const [version, { name, checksum }] of history) {
    const file = files.get(version);
    if (!file) throw new MigrationError(`Applied migration is missing from this release: ${name}`);
    if (file.name !== name || file.checksum !== checksum) throw new MigrationError(`Applied migration was changed: ${name}; create a new SQL file`);
  }
  const maxApplied = Math.max(0, ...history.keys());
  if (history.size && migrations.some((m) => m.version < maxApplied && !history.has(m.version))) {
    throw new MigrationError('A pending migration was inserted before applied migrations');
  }
}

/** Lỗi an toàn để ghi log: chỉ loại lỗi và SQLSTATE, không lộ chuỗi kết nối hay nội dung SQL. */
function safeError(exc: unknown): MigrationError {
  const code = (exc as { code?: string })?.code ?? 'unavailable';
  return new MigrationError(`PostgreSQL migration failed (${(exc as Error)?.name ?? 'Error'}, SQLSTATE ${code}); connection and SQL details omitted`);
}

/** Đọc lịch sử, không tạo bảng hay chạy SQL. */
export async function migrationStatus(databaseUrl: string, directory: string): Promise<Array<{ name: string; applied: boolean }>> {
  const migrations = loadMigrations(directory);
  const client = new Client(pgConfig(databaseUrl));
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const history = await readHistory(client);
    validateHistory(migrations, history);
    await client.query('COMMIT');
    return migrations.map((m) => ({ name: m.name, applied: history.has(m.version) }));
  } catch (exc) {
    if (exc instanceof MigrationError) throw exc;
    throw safeError(exc);
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** Chạy cả lô migration còn thiếu trong một transaction; nhiều tiến trình cùng lúc sẽ xếp hàng trên một khóa advisory. */
export async function applyMigrations(databaseUrl: string, directory: string): Promise<string[]> {
  const migrations = loadMigrations(directory);
  const client = new Client(pgConfig(databaseUrl));
  const applied: string[] = [];
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query("SET LOCAL statement_timeout = '120s'");
    await client.query('SET LOCAL standard_conforming_strings = on');
    await client.query('SET LOCAL search_path = public, pg_catalog');
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.${HISTORY_TABLE} (
          version BIGINT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          checksum TEXT NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    // Trình duyệt không đọc được bảng này qua API của Supabase (không có chính sách RLS nào)
    await client.query(`ALTER TABLE public.${HISTORY_TABLE} ENABLE ROW LEVEL SECURITY`);
    const history = await readHistory(client);
    validateHistory(migrations, history);
    for (const m of migrations) {
      if (history.has(m.version)) continue;
      await client.query(m.sql);
      await client.query(`INSERT INTO public.${HISTORY_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`, [m.version, m.name, m.checksum]);
      applied.push(m.name);
    }
    await client.query('COMMIT');
    return applied;
  } catch (exc) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (exc instanceof MigrationError) throw exc;
    throw safeError(exc);
  } finally {
    await client.end().catch(() => undefined);
  }
}
