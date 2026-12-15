-- =====================================================================================
-- KovaNano — Cơ sở dữ liệu PostgreSQL trên Supabase
--
--   kovanano_members    tài khoản được cấp quyền + vai trò (admin / operator / viewer)
--   kovanano_materials  danh mục nguyên liệu (khối lượng riêng, thời gian chờ hàng…)
--   kovanano_tanks      bồn chứa (hình dạng, kích thước, ngưỡng cảnh báo)
--   kovanano_tx         sổ giao dịch: nạp / xuất dùng / đo kiểm / điều chỉnh
--   kovanano_settings   thông số tính toán dùng chung
--   kovanano_tank_stock (view) tồn hiện tại của từng bồn, tính bằng SQL từ sổ giao dịch
--
-- Bảo mật bằng Row Level Security: chỉ thành viên đọc được dữ liệu; operator ghi giao dịch
-- (xóa được giao dịch của chính mình trong 24 giờ); admin quản lý bồn, nguyên liệu, cài đặt,
-- tài khoản. Realtime gửi thay đổi tới mọi máy đang mở ứng dụng.
--
-- Chạy được nhiều lần. Nếu đã có kho JSON cũ (kovanano_workspace), dữ liệu trong đó được
-- chuyển sang các bảng mới ở lần chạy đầu tiên.
-- =====================================================================================

begin;

-- -------------------------------------------------------------------------------------
-- 1. Thành viên và vai trò
-- -------------------------------------------------------------------------------------
create table if not exists public.kovanano_members (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.kovanano_members add column if not exists role text;
alter table public.kovanano_members add column if not exists display_name text;
alter table public.kovanano_members add column if not exists created_at timestamptz not null default now();
-- Thành viên của kho dùng chung phiên bản trước có toàn quyền → giữ quyền quản trị.
update public.kovanano_members set role = 'admin' where role is null;
alter table public.kovanano_members alter column role set default 'viewer';
alter table public.kovanano_members alter column role set not null;
do $$ begin
  alter table public.kovanano_members
    add constraint kovanano_members_role_check check (role in ('admin', 'operator', 'viewer'));
exception when duplicate_object then null; end $$;

-- Hàm đọc vai trò của người đang đăng nhập (security definer: không bị RLS gọi vòng).
create or replace function public.kovanano_role()
returns text language sql stable security definer set search_path = ''
as $$ select m.role from public.kovanano_members m where m.user_id = (select auth.uid()) $$;

create or replace function public.kovanano_is_member()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.kovanano_members m where m.user_id = (select auth.uid())) $$;

create or replace function public.kovanano_can_write()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.kovanano_members m where m.user_id = (select auth.uid()) and m.role in ('admin', 'operator')) $$;

create or replace function public.kovanano_is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.kovanano_members m where m.user_id = (select auth.uid()) and m.role = 'admin') $$;

-- -------------------------------------------------------------------------------------
-- 2. Bảng dữ liệu
-- -------------------------------------------------------------------------------------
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
  updated_by     uuid references auth.users (id) on delete set null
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
  updated_by    uuid references auth.users (id) on delete set null,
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
  demo          boolean not null default false,
  created_ms    bigint not null default (floor(extract(epoch from clock_timestamp()) * 1000))::bigint,
  extra         jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object'),
  inserted_at   timestamptz not null default now(),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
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
  updated_by uuid references auth.users (id) on delete set null
);
insert into public.kovanano_settings (id) values (1) on conflict (id) do nothing;

-- -------------------------------------------------------------------------------------
-- 3. Trigger: ghi người/thời điểm sửa; người tạo giao dịch không sửa được
-- -------------------------------------------------------------------------------------
create or replace function public.kovanano_stamp()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

create or replace function public.kovanano_stamp_tx()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.inserted_at := now();
    if auth.uid() is not null then new.created_by := auth.uid(); end if;
  else
    new.inserted_at := old.inserted_at;
    new.created_by := old.created_by;
  end if;
  return new;
end $$;

revoke execute on function public.kovanano_stamp(), public.kovanano_stamp_tx() from public, anon, authenticated;

drop trigger if exists kovanano_materials_stamp on public.kovanano_materials;
create trigger kovanano_materials_stamp before insert or update on public.kovanano_materials
  for each row execute function public.kovanano_stamp();
drop trigger if exists kovanano_tanks_stamp on public.kovanano_tanks;
create trigger kovanano_tanks_stamp before insert or update on public.kovanano_tanks
  for each row execute function public.kovanano_stamp();
drop trigger if exists kovanano_settings_stamp on public.kovanano_settings;
create trigger kovanano_settings_stamp before insert or update on public.kovanano_settings
  for each row execute function public.kovanano_stamp();
drop trigger if exists kovanano_tx_stamp on public.kovanano_tx;
create trigger kovanano_tx_stamp before insert or update on public.kovanano_tx
  for each row execute function public.kovanano_stamp_tx();

-- -------------------------------------------------------------------------------------
-- 4. Quyền truy cập (GRANT) + Row Level Security
-- -------------------------------------------------------------------------------------
alter table public.kovanano_members   enable row level security;
alter table public.kovanano_materials enable row level security;
alter table public.kovanano_tanks     enable row level security;
alter table public.kovanano_tx        enable row level security;
alter table public.kovanano_settings  enable row level security;

revoke all on public.kovanano_members, public.kovanano_materials, public.kovanano_tanks,
  public.kovanano_tx, public.kovanano_settings from public, anon, authenticated;
grant select on public.kovanano_members to authenticated;
grant select, insert, update, delete on public.kovanano_materials, public.kovanano_tanks, public.kovanano_tx to authenticated;
grant select, update on public.kovanano_settings to authenticated;

revoke execute on function public.kovanano_role(), public.kovanano_is_member(),
  public.kovanano_can_write(), public.kovanano_is_admin() from public, anon;
grant execute on function public.kovanano_role(), public.kovanano_is_member(),
  public.kovanano_can_write(), public.kovanano_is_admin() to authenticated;

-- Thành viên: mỗi người thấy dòng của mình; admin thấy tất cả. Thêm/sửa/xóa qua hàm kovanano_set_role.
drop policy if exists kovanano_read_membership on public.kovanano_members;
drop policy if exists kovanano_members_read on public.kovanano_members;
create policy kovanano_members_read on public.kovanano_members for select to authenticated
  using (user_id = (select auth.uid()) or (select public.kovanano_is_admin()));

-- Nguyên liệu, bồn: mọi thành viên xem; admin thêm/sửa/xóa.
drop policy if exists kovanano_materials_read on public.kovanano_materials;
create policy kovanano_materials_read on public.kovanano_materials for select to authenticated
  using ((select public.kovanano_is_member()));
drop policy if exists kovanano_materials_insert on public.kovanano_materials;
create policy kovanano_materials_insert on public.kovanano_materials for insert to authenticated
  with check ((select public.kovanano_is_admin()));
drop policy if exists kovanano_materials_update on public.kovanano_materials;
create policy kovanano_materials_update on public.kovanano_materials for update to authenticated
  using ((select public.kovanano_is_admin())) with check ((select public.kovanano_is_admin()));
drop policy if exists kovanano_materials_delete on public.kovanano_materials;
create policy kovanano_materials_delete on public.kovanano_materials for delete to authenticated
  using ((select public.kovanano_is_admin()));

drop policy if exists kovanano_tanks_read on public.kovanano_tanks;
create policy kovanano_tanks_read on public.kovanano_tanks for select to authenticated
  using ((select public.kovanano_is_member()));
drop policy if exists kovanano_tanks_insert on public.kovanano_tanks;
create policy kovanano_tanks_insert on public.kovanano_tanks for insert to authenticated
  with check ((select public.kovanano_is_admin()));
drop policy if exists kovanano_tanks_update on public.kovanano_tanks;
create policy kovanano_tanks_update on public.kovanano_tanks for update to authenticated
  using ((select public.kovanano_is_admin())) with check ((select public.kovanano_is_admin()));
drop policy if exists kovanano_tanks_delete on public.kovanano_tanks;
create policy kovanano_tanks_delete on public.kovanano_tanks for delete to authenticated
  using ((select public.kovanano_is_admin()));

-- Giao dịch: thành viên xem; operator/admin ghi; admin sửa; xóa: admin, hoặc người tạo trong 24 giờ.
drop policy if exists kovanano_tx_read on public.kovanano_tx;
create policy kovanano_tx_read on public.kovanano_tx for select to authenticated
  using ((select public.kovanano_is_member()));
drop policy if exists kovanano_tx_insert on public.kovanano_tx;
create policy kovanano_tx_insert on public.kovanano_tx for insert to authenticated
  with check ((select public.kovanano_can_write()));
drop policy if exists kovanano_tx_update on public.kovanano_tx;
create policy kovanano_tx_update on public.kovanano_tx for update to authenticated
  using ((select public.kovanano_is_admin())) with check ((select public.kovanano_is_admin()));
drop policy if exists kovanano_tx_delete on public.kovanano_tx;
create policy kovanano_tx_delete on public.kovanano_tx for delete to authenticated
  using (
    (select public.kovanano_is_admin())
    or ((select public.kovanano_can_write()) and created_by = (select auth.uid()) and inserted_at > now() - interval '24 hours')
  );

-- Cài đặt dùng chung: thành viên xem; admin sửa.
drop policy if exists kovanano_settings_read on public.kovanano_settings;
create policy kovanano_settings_read on public.kovanano_settings for select to authenticated
  using ((select public.kovanano_is_member()));
drop policy if exists kovanano_settings_update on public.kovanano_settings;
create policy kovanano_settings_update on public.kovanano_settings for update to authenticated
  using ((select public.kovanano_is_admin())) with check ((select public.kovanano_is_admin()));

-- -------------------------------------------------------------------------------------
-- 5. Quản lý tài khoản (gọi từ ứng dụng bằng tài khoản admin)
-- -------------------------------------------------------------------------------------
create or replace function public.kovanano_list_users()
returns table (user_id uuid, email text, display_name text, role text, created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.kovanano_is_admin() then
    raise exception 'Chỉ quản trị viên mới xem được danh sách tài khoản.' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text,
           coalesce(nullif(m.display_name, ''), u.raw_user_meta_data ->> 'display_name', '')::text,
           m.role, u.created_at, u.last_sign_in_at
    from auth.users u
    left join public.kovanano_members m on m.user_id = u.id
    order by (m.role is null) desc, u.created_at;
end $$;

create or replace function public.kovanano_set_role(target uuid, new_role text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.kovanano_is_admin() then
    raise exception 'Chỉ quản trị viên mới phân quyền được.' using errcode = '42501';
  end if;
  if new_role is not null and new_role not in ('admin', 'operator', 'viewer') then
    raise exception 'Vai trò không hợp lệ: %', new_role using errcode = '22023';
  end if;
  if new_role is distinct from 'admin'
     and exists (select 1 from public.kovanano_members where user_id = target and role = 'admin')
     and (select count(*) from public.kovanano_members where role = 'admin') <= 1 then
    raise exception 'Cần giữ lại ít nhất một quản trị viên.' using errcode = '23514';
  end if;
  if new_role is null then
    delete from public.kovanano_members where user_id = target;
  else
    insert into public.kovanano_members (user_id, role) values (target, new_role)
    on conflict (user_id) do update set role = excluded.role;
  end if;
end $$;

-- Dùng trong SQL Editor để cấp quyền lần đầu:  select public.kovanano_grant('ban@congty.vn', 'admin');
create or replace function public.kovanano_grant(user_email text, new_role text default 'admin')
returns text language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid;
begin
  if new_role not in ('admin', 'operator', 'viewer') then
    raise exception 'Vai trò không hợp lệ: %', new_role;
  end if;
  select id into uid from auth.users where lower(email) = lower(trim(user_email));
  if uid is null then
    raise exception 'Chưa có tài khoản % — tạo trong Authentication → Users hoặc đăng ký trên ứng dụng trước.', user_email;
  end if;
  insert into public.kovanano_members (user_id, role) values (uid, new_role)
  on conflict (user_id) do update set role = excluded.role;
  return user_email || ' → ' || new_role;
end $$;

revoke execute on function public.kovanano_list_users(), public.kovanano_set_role(uuid, text) from public, anon;
grant execute on function public.kovanano_list_users(), public.kovanano_set_role(uuid, text) to authenticated;
revoke execute on function public.kovanano_grant(text, text) from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 6. View tồn hiện tại theo bồn (tính lại từ sổ giao dịch, áp dụng RLS của người xem)
--    Tồn = lần đo kiểm gần nhất + nạp − xuất ± điều chỉnh phát sinh sau lần đo đó.
-- -------------------------------------------------------------------------------------
create or replace view public.kovanano_tank_stock with (security_invoker = true) as
with last_measure as (
  select distinct on (x.tank_id) x.tank_id, x.id, x.ts, x.created_ms, x.measured_kg
  from public.kovanano_tx x
  where x.type = 'measure'
  order by x.tank_id, x.ts desc, x.created_ms desc, x.id desc
),
movement as (
  select x.tank_id,
         sum(case x.type when 'refill' then abs(x.qty_kg) when 'usage' then -abs(x.qty_kg) else x.qty_kg end) as kg,
         count(*) filter (where x.type = 'refill') as refills,
         max(x.ts) filter (where x.type = 'refill') as last_refill_at
  from public.kovanano_tx x
  left join last_measure lm on lm.tank_id = x.tank_id
  where x.type <> 'measure'
    and (lm.tank_id is null or (x.ts, x.created_ms, x.id) > (lm.ts, lm.created_ms, lm.id))
  group by x.tank_id
)
select t.id as tank_id, t.code, t.name, t.location,
       t.material_id, m.code as material_code, m.name as material_name, m.density,
       lm.ts as last_measure_at, lm.measured_kg as last_measure_kg,
       mv.last_refill_at,
       (lm.tank_id is not null or mv.tank_id is not null) as has_data,
       round(coalesce(lm.measured_kg, 0) + coalesce(mv.kg, 0), 3) as balance_kg,
       case when m.density > 0 then round((coalesce(lm.measured_kg, 0) + coalesce(mv.kg, 0)) / m.density, 3) end as balance_l
from public.kovanano_tanks t
left join public.kovanano_materials m on m.id = t.material_id
left join last_measure lm on lm.tank_id = t.id
left join movement mv on mv.tank_id = t.id;

revoke all on public.kovanano_tank_stock from public, anon;
grant select on public.kovanano_tank_stock to authenticated;

-- -------------------------------------------------------------------------------------
-- 7. Realtime: gửi thay đổi của các bảng tới ứng dụng
-- -------------------------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['kovanano_materials', 'kovanano_tanks', 'kovanano_tx', 'kovanano_settings'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- -------------------------------------------------------------------------------------
-- 8. Chuyển dữ liệu từ kho JSON cũ (kovanano_workspace) — chỉ khi các bảng mới còn trống
-- -------------------------------------------------------------------------------------
do $$
declare snap jsonb;
begin
  if to_regclass('public.kovanano_workspace') is null then return; end if;
  execute 'select snapshot from public.kovanano_workspace where id = 1' into snap;
  if snap is null or jsonb_typeof(snap) <> 'object' then return; end if;
  if exists (select 1 from public.kovanano_tanks) or exists (select 1 from public.kovanano_materials) then return; end if;

  update public.kovanano_settings
     set data = coalesce(snap -> 'settings', '{}'::jsonb) - array['operator', 'theme', 'lastBackupAt', 'legacyDismissed']
   where id = 1 and jsonb_typeof(snap -> 'settings') = 'object';

  insert into public.kovanano_materials (id, code, name, density, lead_time_days, safety_days, note, extra)
  select m ->> 'id',
         coalesce(nullif(m ->> 'code', ''), m ->> 'id'),
         m ->> 'name',
         coalesce(nullif(m ->> 'density', '')::numeric, 1),
         greatest(coalesce(nullif(m ->> 'leadTimeDays', '')::numeric, 0), 0),
         greatest(coalesce(nullif(m ->> 'safetyDays', '')::numeric, 0), 0),
         coalesce(m ->> 'note', ''),
         m - array['id', 'code', 'name', 'density', 'leadTimeDays', 'safetyDays', 'note']
  from jsonb_array_elements(case when jsonb_typeof(snap -> 'materials') = 'array' then snap -> 'materials' else '[]'::jsonb end) m
  where coalesce(m ->> 'id', '') <> '' and coalesce(m ->> 'name', '') <> ''
    and coalesce(nullif(m ->> 'density', '')::numeric, 1) > 0 and coalesce(nullif(m ->> 'density', '')::numeric, 1) < 25
  on conflict do nothing;

  insert into public.kovanano_tanks (id, code, name, material_id, location, note, shape, geometry,
                                     max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra)
  select t ->> 'id', t ->> 'code', coalesce(t ->> 'name', ''),
         (select mm.id from public.kovanano_materials mm where mm.id = t ->> 'materialId'),
         coalesce(t ->> 'location', ''), coalesce(t ->> 'note', ''), t ->> 'shape',
         jsonb_strip_nulls(jsonb_build_object(
           'D', t -> 'D', 'H', t -> 'H', 'L', t -> 'L', 'W', t -> 'W', 'bottom', t -> 'bottom',
           'coneH', t -> 'coneH', 'coneD', t -> 'coneD', 'dishZ', t -> 'dishZ',
           'heads', t -> 'heads', 'headZ', t -> 'headZ', 'table', t -> 'table')),
         coalesce(nullif(t ->> 'maxFillPct', '')::numeric, 95),
         coalesce(nullif(t ->> 'lowPct', '')::numeric, 20),
         coalesce(nullif(t ->> 'critPct', '')::numeric, 10),
         greatest(coalesce(nullif(t ->> 'deadVolumeL', '')::numeric, 0), 0),
         coalesce(nullif(t ->> 'refHeightMm', '')::numeric, 0),
         t - array['id', 'code', 'name', 'materialId', 'location', 'note', 'shape', 'D', 'H', 'L', 'W', 'bottom',
                   'coneH', 'coneD', 'dishZ', 'heads', 'headZ', 'table', 'maxFillPct', 'lowPct', 'critPct',
                   'deadVolumeL', 'refHeightMm']
  from jsonb_array_elements(case when jsonb_typeof(snap -> 'tanks') = 'array' then snap -> 'tanks' else '[]'::jsonb end) t
  where coalesce(t ->> 'id', '') <> '' and coalesce(t ->> 'code', '') <> ''
    and t ->> 'shape' in ('vcyl', 'hcyl', 'rect', 'table')
    and coalesce(nullif(t ->> 'critPct', '')::numeric, 10) >= 0
    and coalesce(nullif(t ->> 'critPct', '')::numeric, 10) <= coalesce(nullif(t ->> 'lowPct', '')::numeric, 20)
    and coalesce(nullif(t ->> 'lowPct', '')::numeric, 20) < coalesce(nullif(t ->> 'maxFillPct', '')::numeric, 95)
    and coalesce(nullif(t ->> 'maxFillPct', '')::numeric, 95) between 0.000001 and 100
  on conflict do nothing;

  insert into public.kovanano_tx (id, tank_id, type, ts, qty_kg, qty_l, measured_kg, density, unit, height_mm, volume_l,
                                  input, material_id, material_name, lot, supplier, doc_no, batch_no, product, reason,
                                  operator, note, demo, created_ms, extra)
  select x ->> 'id', x ->> 'tankId', x ->> 'type', (x ->> 'ts')::timestamptz,
         nullif(x ->> 'qtyKg', '')::numeric, nullif(x ->> 'qtyL', '')::numeric, nullif(x ->> 'measuredKg', '')::numeric,
         case when nullif(x ->> 'density', '')::numeric > 0 then (x ->> 'density')::numeric end,
         x ->> 'unit', nullif(x ->> 'heightMm', '')::numeric, nullif(x ->> 'volumeL', '')::numeric,
         x -> 'input', x ->> 'materialId', x ->> 'materialName', x ->> 'lot', x ->> 'supplier', x ->> 'docNo',
         x ->> 'batchNo', x ->> 'product', x ->> 'reason', x ->> 'operator', x ->> 'note',
         coalesce((x ->> 'demo')::boolean, false),
         coalesce(round(nullif(x ->> 'createdAt', '')::numeric)::bigint, 0),
         x - array['id', 'tankId', 'type', 'ts', 'qtyKg', 'qtyL', 'measuredKg', 'density', 'unit', 'heightMm', 'volumeL',
                   'input', 'materialId', 'materialName', 'lot', 'supplier', 'docNo', 'batchNo', 'product', 'reason',
                   'operator', 'note', 'demo', 'createdAt']
  from jsonb_array_elements(case when jsonb_typeof(snap -> 'tx') = 'array' then snap -> 'tx' else '[]'::jsonb end) x
  where coalesce(x ->> 'id', '') <> ''
    and exists (select 1 from public.kovanano_tanks k where k.id = x ->> 'tankId')
    and (
      (x ->> 'type' in ('refill', 'usage') and nullif(x ->> 'qtyKg', '')::numeric > 0)
      or (x ->> 'type' = 'adjust' and coalesce(nullif(x ->> 'qtyKg', '')::numeric, 0) <> 0)
      or (x ->> 'type' = 'measure' and nullif(x ->> 'measuredKg', '')::numeric >= 0)
    )
  on conflict do nothing;
end $$;

commit;

-- Sau khi chạy xong: tạo tài khoản (Authentication → Users → Add user, hoặc đăng ký trên ứng dụng),
-- rồi cấp quyền quản trị cho tài khoản đầu tiên bằng lệnh:
--   select public.kovanano_grant('email-cua-ban@congty.vn', 'admin');
-- Các tài khoản sau đó được duyệt và phân quyền ngay trong ứng dụng (trang "Tài khoản & đồng bộ").
