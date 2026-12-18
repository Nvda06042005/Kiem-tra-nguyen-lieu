-- KovaNano — sao lưu tự động mỗi ngày do máy chủ API tạo (không cần ai bấm tải file sao lưu).
-- Mỗi ngày (theo giờ Việt Nam) một bản: toàn bộ nguyên liệu, bồn, giao dịch và thông số dùng chung, dạng JSON nén gzip.
-- Máy chủ giữ các bản của 30 ngày gần nhất. Chỉ máy chủ API đọc/ghi: bật RLS, không có chính sách nào.
-- Không gắn trigger nhật ký: bản sao lưu không phải dữ liệu kho — ghi bản sao lưu không làm phiên bản dữ liệu đổi
-- (các máy đang mở trang không phải tải lại) và không bị kovanano_rollback_to đụng tới.

create table if not exists public.kovanano_backups (
  day        date primary key,                       -- ngày sao lưu theo giờ Việt Nam
  created_at timestamptz not null default now(),
  version    bigint not null default 0,              -- phiên bản dữ liệu (max id nhật ký) lúc sao lưu
  materials  integer not null default 0,
  tanks      integer not null default 0,
  tx         integer not null default 0,
  size_bytes integer not null default 0,             -- kích thước JSON trước khi nén
  data       bytea not null                          -- JSON nén gzip
);

comment on table public.kovanano_backups is 'Sao lưu tự động mỗi ngày (JSON nén gzip) do máy chủ API tạo; giữ 30 ngày gần nhất';

alter table public.kovanano_backups enable row level security;  -- không có chính sách nào: chỉ máy chủ API đọc/ghi

-- Khóa công khai (anon) và tài khoản Supabase (authenticated) không có quyền gì trên bảng này (khi hai vai trò này có)
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('revoke all on public.kovanano_backups from %I', r);
    end if;
  end loop;
end $$;
