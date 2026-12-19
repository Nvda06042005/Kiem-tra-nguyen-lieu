import 'dotenv/config';
import { randomBytes } from 'crypto';
import { resolve } from 'path';

/** Cấu hình đọc từ biến môi trường (trên Render) hoặc file backend/.env khi chạy trên máy. */
const env = (key: string, fallback = ''): string => (process.env[key] ?? fallback).trim();
const repoRoot = resolve(__dirname, '..', '..');
const secret = env('AUTH_SECRET_KEY');

/** Website được gọi API: Vercel và bản sao trên Render (localhost luôn được phép khi chạy thử trên máy) */
const DEFAULT_ORIGINS = 'https://kova-nl.vercel.app,https://kova-nl.onrender.com';

export const config = {
  port: Number(env('PORT', '8000')) || 8000,
  /** PostgreSQL (Supabase, Session pooler): backend tự chạy database/migrations/*.sql khi khởi động */
  databaseUrl: env('DATABASE_URL'),
  /** Khóa ký phiên đăng nhập; để trống thì sinh tạm mỗi lần khởi động (mọi phiên mất hiệu lực khi khởi động lại) */
  authSecret: secret || randomBytes(32).toString('hex'),
  authSecretFromEnv: Boolean(secret),
  /** Phiên đăng nhập giữ 30 ngày; đăng xuất mọi nơi, đổi mật khẩu, khóa tài khoản làm phiên mất hiệu lực ngay */
  tokenTtlHours: Number(env('TOKEN_TTL_HOURS', '720')) || 720,
  /** Tài khoản quản trị tạo ở lần chạy đầu tiên (khi chưa có quản trị viên nào đang hoạt động); tên đăng nhập lưu chữ thường */
  adminUsername: env('ADMIN_USERNAME', 'KOVANL').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  adminFullName: env('ADMIN_FULL_NAME', 'Quản trị viên'),
  /** Số vòng băm bcrypt (kiểm thử đặt thấp cho nhanh) */
  bcryptRounds: Math.min(14, Math.max(4, Number(env('BCRYPT_ROUNDS', '12')) || 12)),
  corsOrigins: env('CORS_ORIGINS', DEFAULT_ORIGINS)
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  migrationsDir: env('MIGRATIONS_DIR') ? resolve(env('MIGRATIONS_DIR')) : resolve(repoRoot, 'database', 'migrations'),
  /** Chưa kết nối được cơ sở dữ liệu (mạng, Supabase tạm dừng…) thì thử lại sau chừng này giây, tăng dần tới 5 phút */
  connectRetrySeconds: Math.max(1, Number(env('DB_RETRY_SECONDS', '30')) || 30),
  /** Kiểm tra thay đổi làm ngoài API (ví dụ quay dữ liệu về thời điểm trước bằng SQL) mỗi chừng này giây khi có máy đang theo dõi; 0 = tắt */
  changeWatchSeconds: Math.max(0, Number(env('CHANGE_WATCH_SECONDS', '15')) || 0),
  /** Nhịp giữ kết nối của kênh cập nhật tức thì (giây) */
  heartbeatSeconds: Math.max(1, Number(env('EVENTS_HEARTBEAT_SECONDS', '20')) || 20),
  /** Sao lưu tự động: kiểm tra mỗi chừng này phút, hôm nay (giờ Việt Nam) chưa có bản sao lưu thì tạo; 0 = tắt */
  backupCheckMinutes: Math.max(0, Number(env('BACKUP_CHECK_MINUTES', '60')) || 0),
  /** Lần kiểm tra sao lưu đầu tiên sau khi máy chủ khởi động (giây) */
  backupFirstDelaySeconds: Math.max(0, Number(env('BACKUP_FIRST_DELAY_SECONDS', '30')) || 0),
  /** Số bản sao lưu giữ lại (mỗi ngày một bản, bỏ bản cũ nhất): 365 = khôi phục được về bất kỳ ngày nào trong khoảng 1 năm qua */
  backupKeep: Math.max(1, Number(env('BACKUP_KEEP', '365')) || 365),
  /**
   * Giới hạn tổng dung lượng các bản sao lưu (MB, đã nén) để cơ sở dữ liệu không vượt giới hạn gói Supabase miễn phí
   * (500 MB). Vượt thì bỏ bớt bản cũ nhất nhưng luôn giữ ít nhất BACKUP_MIN_KEEP bản gần nhất; 0 = không giới hạn.
   */
  backupMaxMb: Math.max(0, Number(env('BACKUP_MAX_MB', '250')) || 0),
  backupMinKeep: Math.max(1, Number(env('BACKUP_MIN_KEEP', '30')) || 30),
};
