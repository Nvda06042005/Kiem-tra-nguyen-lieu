-- KovaNano — tài khoản đăng nhập do máy chủ API quản lý (quản trị viên tạo tên đăng nhập + mật khẩu).
--   admin    : quản trị — tài khoản, thông số dùng chung, khôi phục sao lưu, mọi dữ liệu
--   operator : vận hành — ghi nạp/xuất/đo, sửa bồn và nguyên liệu
--   viewer   : chỉ xem
-- Mật khẩu chỉ lưu bản băm bcrypt. token_version tăng khi đổi mật khẩu, khóa tài khoản hoặc đăng xuất mọi nơi
-- → mọi phiên đăng nhập cũ mất hiệu lực.

create table if not exists public.kovanano_users (
  id                   uuid primary key default gen_random_uuid(),
  username             text not null unique check (username ~ '^[a-z0-9._-]{3,40}$'),
  full_name            text not null default '' check (length(full_name) <= 120),
  role                 text not null default 'operator' check (role in ('admin', 'operator', 'viewer')),
  password_hash        text not null,
  must_change_password boolean not null default false,
  is_active            boolean not null default true,
  token_version        integer not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  last_login_at        timestamptz
);

alter table public.kovanano_users enable row level security;  -- không có chính sách nào: chỉ máy chủ API đọc/ghi
