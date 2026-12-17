-- KovaNano — bảng dữ liệu chính
--   kovanano_materials  danh mục nguyên liệu (khối lượng riêng, thời gian chờ hàng…)
--   kovanano_tanks      bồn chứa (hình dạng, kích thước, ngưỡng cảnh báo)
--   kovanano_tx         sổ giao dịch: nạp / xuất dùng / đo kiểm / điều chỉnh
--   kovanano_settings   thông số tính toán dùng chung
-- Chạy được trên PostgreSQL thường (kiểm thử) và trên cơ sở dữ liệu Supabase đã cài bản trước (create ... if not exists).
-- Máy chủ API ghi tài khoản đang thao tác vào biến phiên kovanano.user_id; trigger đọc biến này để ghi người sửa.

create or replace function public.kovanano_actor()
returns uuid language sql stable set search_path = ''
as $$ select nullif(current_setting('kovanano.user_id', true), '')::uuid $$;

create table if not exists public.kovanano_materials (
  id             text primary key check (length(id) between 1 and 64),
  code           text not null check (length(code) between 1 and 40),
  name           text not null check (length(name) between 1 and 160),
  density        numeric not null check (density > 0 and density < 25),       -- kg/L
  lead_time_days numeric not null default 0 check (lead_time_days >= 0),
  safety_days    numeric not null default 0 check (safety_days >= 0),
  note           text not null default '',
  extra          jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object'),
  updated_at     timestamptz not null default now(),
  updated_by     uuid
);
create unique index if not exists kovanano_materials_code_key on public.kovanano_materials (lower(code));

create table if not exists public.kovanano_tanks (
  id            text primary key check (length(id) between 1 and 64),
  code          text not null check (length(code) between 1 and 40),
  name          text not null default '',
  material_id   text references public.kovanano_materials (id) on delete set null,
  location      text not null default '',
  note          text not null default '',
  shape         text not null check (shape in ('vcyl', 'hcyl', 'rect', 'table')),
  -- Kích thước trong lòng bồn (mm): D, H, L, W, bottom, coneH, coneD, dishZ, heads, headZ; table = barem [[mm, lít], …]
  geometry      jsonb not null default '{}'::jsonb check (jsonb_typeof(geometry) = 'object'),
  max_fill_pct  numeric not null default 95 check (max_fill_pct > 0 and max_fill_pct <= 100),
  low_pct       numeric not null default 20,
  crit_pct      numeric not null default 10,
  dead_volume_l numeric not null default 0 check (dead_volume_l >= 0),
  ref_height_mm numeric not null default 0,
  extra         jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object'),
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  constraint kovanano_tanks_thresholds check (crit_pct >= 0 and crit_pct <= low_pct and low_pct < max_fill_pct)
);
create unique index if not exists kovanano_tanks_code_key on public.kovanano_tanks (lower(code));
create index if not exists kovanano_tanks_material_idx on public.kovanano_tanks (material_id);

create table if not exists public.kovanano_tx (
  id            text primary key check (length(id) between 1 and 64),
  tank_id       text not null references public.kovanano_tanks (id) on delete cascade,
  type          text not null check (type in ('refill', 'usage', 'measure', 'adjust')),
  ts            timestamptz not null,                 -- thời điểm phát sinh
  qty_kg        numeric,                              -- nạp/xuất: > 0; điều chỉnh: ± kg
  qty_l         numeric,
  measured_kg   numeric,                              -- đo kiểm: tồn thực tế (kg)
  density       numeric check (density is null or density > 0),
  unit          text,
  height_mm     numeric,
  volume_l      numeric,
  input         jsonb,                                -- cách nhập khi đo (chiều cao / thể tích / khối lượng)
  material_id   text,                                 -- nguyên liệu tại thời điểm ghi (lưu lại để truy vết)
  material_name text,
  lot           text,
  supplier      text,
  doc_no        text,
  batch_no      text,
  product       text,
  reason        text,
  operator      text,
  note          text,
  created_ms    bigint not null default (floor(extract(epoch from clock_timestamp()) * 1000))::bigint,
  extra         jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object'),
  inserted_at   timestamptz not null default now(),
  created_by    uuid default public.kovanano_actor(),
  constraint kovanano_tx_quantity check (
    (type in ('refill', 'usage') and qty_kg > 0)
    or (type = 'adjust' and qty_kg is not null and qty_kg <> 0)
    or (type = 'measure' and measured_kg >= 0)
  )
);
create index if not exists kovanano_tx_tank_ts_idx on public.kovanano_tx (tank_id, ts, created_ms);
create index if not exists kovanano_tx_ts_idx on public.kovanano_tx (ts desc);

create table if not exists public.kovanano_settings (
  id         smallint primary key default 1 check (id = 1),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.kovanano_settings (id) values (1) on conflict (id) do nothing;

-- Thời điểm sửa và người sửa do máy chủ ghi; người tạo và thời điểm lưu giao dịch không đổi khi sửa
create or replace function public.kovanano_stamp()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := public.kovanano_actor();
  return new;
end $$;

create or replace function public.kovanano_stamp_tx()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.inserted_at := now();
    new.created_by := coalesce(public.kovanano_actor(), new.created_by);
  else
    new.inserted_at := old.inserted_at;
    new.created_by := old.created_by;
  end if;
  return new;
end $$;

create or replace trigger kovanano_materials_stamp before insert or update on public.kovanano_materials
  for each row execute function public.kovanano_stamp();
create or replace trigger kovanano_tanks_stamp before insert or update on public.kovanano_tanks
  for each row execute function public.kovanano_stamp();
create or replace trigger kovanano_settings_stamp before insert or update on public.kovanano_settings
  for each row execute function public.kovanano_stamp();
create or replace trigger kovanano_tx_stamp before insert or update on public.kovanano_tx
  for each row execute function public.kovanano_stamp_tx();

revoke all on function public.kovanano_actor(), public.kovanano_stamp(), public.kovanano_stamp_tx() from public;
