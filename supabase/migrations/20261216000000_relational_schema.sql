-- =====================================================================================
-- KovaNano — Cơ sở dữ liệu PostgreSQL trên Supabase (dùng chung, KHÔNG cần đăng nhập)
--
--   kovanano_materials  danh mục nguyên liệu (khối lượng riêng, thời gian chờ hàng…)
--   kovanano_tanks      bồn chứa (hình dạng, kích thước, ngưỡng cảnh báo)
--   kovanano_tx         sổ giao dịch: nạp / xuất dùng / đo kiểm / điều chỉnh
--   kovanano_settings   thông số tính toán dùng chung
--   kovanano_tank_stock (view) tồn hiện tại của từng bồn, tính bằng SQL từ sổ giao dịch
--   kovanano_audit      nhật ký mọi lần thêm/sửa/xóa — chỉ xem được trong SQL Editor
--
-- Truy cập: ai mở được trang web đều xem và ghi được dữ liệu (vai trò anon của Supabase,
-- khóa công khai sb_publishable_… trong js/cloud.js) — không có tài khoản, không phân quyền.
-- Lỡ tay xóa, sửa sai, xóa toàn bộ hay nạp đè dữ liệu mẫu: đưa mọi thứ về đúng như lúc trước đó:
--   select public.kovanano_rollback_to(now() - interval '30 minutes');
-- Realtime gửi thay đổi tới mọi máy đang mở ứng dụng.
--
-- Chạy được nhiều lần. Nếu đã có kho JSON cũ (kovanano_workspace), dữ liệu trong đó được
-- chuyển sang các bảng mới ở lần chạy đầu tiên.
-- =====================================================================================

begin;

-- -------------------------------------------------------------------------------------
-- 1. Bảng dữ liệu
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
-- 2. Trigger: ghi thời điểm sửa; thời điểm ghi giao dịch do máy chủ đặt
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
-- 3. Chuyển dữ liệu từ kho JSON cũ (kovanano_workspace) — chỉ khi các bảng mới còn trống
--    Chạy trước khi bật nhật ký (mục 4) nên phần chép sang không tính là một thay đổi.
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

-- -------------------------------------------------------------------------------------
-- 4. Nhật ký thêm/sửa/xóa + quay dữ liệu về một thời điểm trước
--    Không đọc/ghi được qua API (trang web); chỉ dùng trong SQL Editor của Supabase.
-- -------------------------------------------------------------------------------------
create table if not exists public.kovanano_audit (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  table_name text not null,
  op         text not null check (op in ('INSERT', 'UPDATE', 'DELETE')),
  row_id     text not null,
  old_row    jsonb,                                   -- dòng trước khi sửa/xóa (trống khi thêm mới)
  new_row    jsonb                                    -- dòng sau khi thêm/sửa (trống khi xóa)
);
create index if not exists kovanano_audit_at_idx on public.kovanano_audit (at desc);
create index if not exists kovanano_audit_row_idx on public.kovanano_audit (table_name, row_id);

create or replace function public.kovanano_audit_row()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.kovanano_audit (table_name, op, row_id, new_row)
    values (tg_table_name, tg_op, new.id::text, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into public.kovanano_audit (table_name, op, row_id, old_row, new_row)
    values (tg_table_name, tg_op, old.id::text, to_jsonb(old), to_jsonb(new));
  else
    insert into public.kovanano_audit (table_name, op, row_id, old_row)
    values (tg_table_name, tg_op, old.id::text, to_jsonb(old));
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['kovanano_materials', 'kovanano_tanks', 'kovanano_tx', 'kovanano_settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.kovanano_audit_row()', t || '_audit', t);
  end loop;
end $$;

-- (dùng bên trong kovanano_rollback_to) Một bước cho một bảng, dựa trên thay đổi đầu tiên của
-- từng dòng sau thời điểm `target`:
--   drop_new = true : xóa các dòng được thêm sau `target` (lúc đó chưa có);
--   drop_new = false: trả lại nội dung lúc `target` cho các dòng bị sửa/xóa sau đó.
-- Dòng đã đúng như lúc `target` thì để nguyên. Trả về số dòng đã đổi.
create or replace function public.kovanano_rollback_table(tbl text, target timestamptz, drop_new boolean)
returns bigint language plpgsql volatile security definer set search_path = ''
as $$
declare
  e record; cur jsonb; cols text; sets text; c bigint; n bigint := 0;
  stamps constant text[] := array['updated_at', 'updated_by', 'inserted_at', 'created_by'];
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
         string_agg(format('%1$I = excluded.%1$I', a.attname), ', ' order by a.attnum) filter (where a.attname <> 'id')
    into cols, sets
    from pg_catalog.pg_attribute a
   where a.attrelid = format('public.%I', tbl)::regclass and a.attnum > 0 and not a.attisdropped;

  for e in
    select distinct on (a.row_id) a.row_id, a.op, a.old_row
      from public.kovanano_audit a
     where a.table_name = tbl and a.at > target
     order by a.row_id, a.id
  loop
    if drop_new then
      if e.op = 'INSERT' then
        execute format('delete from public.%I where id::text = $1', tbl) using e.row_id;
        get diagnostics c = row_count;
        n := n + c;
      end if;
    elsif e.op <> 'INSERT' then  -- old_row của thay đổi đầu tiên = nội dung lúc `target`
      execute format('select to_jsonb(t) from public.%I t where t.id::text = $1', tbl) into cur using e.row_id;
      if cur is null or (cur - stamps) <> (e.old_row - stamps) then
        execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) '
                       || 'on conflict (id) do update set %3$s', tbl, cols, sets)
          using e.old_row;
        n := n + 1;
      end if;
    end if;
  end loop;
  return n;
end $$;

-- Đưa toàn bộ dữ liệu về đúng như lúc `target`: bỏ các dòng thêm sau thời điểm đó, trả lại
-- nội dung cũ cho các dòng bị sửa hoặc xóa. Lần quay lại cũng được ghi nhật ký, nên lỡ chọn
-- nhầm thời điểm thì quay lại tiếp về lúc ngay trước lần đó.
--   select public.kovanano_rollback_to(now() - interval '30 minutes');
--   select public.kovanano_rollback_to('2026-12-16 08:00+07');   -- giờ Việt Nam
create or replace function public.kovanano_rollback_to(target timestamptz)
returns text language plpgsql volatile security definer set search_path = ''
as $$
declare dx bigint; dt bigint; dm bigint; rm bigint; rt bigint; rx bigint; rs bigint;
begin
  if target is null or target >= now() then
    raise exception 'Cần một thời điểm đã qua, ví dụ: select public.kovanano_rollback_to(now() - interval ''30 minutes'');';
  end if;
  -- Trang web vẫn đọc được nhưng phải chờ tới khi quay lại xong mới ghi tiếp.
  lock table public.kovanano_materials, public.kovanano_tanks, public.kovanano_tx, public.kovanano_settings in exclusive mode;

  dx := public.kovanano_rollback_table('kovanano_tx', target, true);          -- 1) bỏ dòng thêm sau đó
  dt := public.kovanano_rollback_table('kovanano_tanks', target, true);
  dm := public.kovanano_rollback_table('kovanano_materials', target, true);
  rm := public.kovanano_rollback_table('kovanano_materials', target, false);  -- 2) trả lại nội dung cũ
  rt := public.kovanano_rollback_table('kovanano_tanks', target, false);
  rx := public.kovanano_rollback_table('kovanano_tx', target, false);
  rs := public.kovanano_rollback_table('kovanano_settings', target, false);

  return format('Đã đưa dữ liệu về lúc %s (giờ Việt Nam): trả lại %s nguyên liệu, %s bồn, %s giao dịch%s; bỏ %s nguyên liệu, %s bồn, %s giao dịch thêm sau đó.',
                to_char(target at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI:SS DD/MM/YYYY'),
                rm, rt, rx, case when rs > 0 then ' và thông số dùng chung' else '' end, dm, dt, dx);
end $$;

revoke execute on function public.kovanano_audit_row(), public.kovanano_rollback_table(text, timestamptz, boolean),
  public.kovanano_rollback_to(timestamptz) from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- 5. Quyền truy cập: mở cho mọi người dùng trang web, không cần đăng nhập
-- -------------------------------------------------------------------------------------
alter table public.kovanano_materials enable row level security;
alter table public.kovanano_tanks     enable row level security;
alter table public.kovanano_tx        enable row level security;
alter table public.kovanano_settings  enable row level security;
alter table public.kovanano_audit     enable row level security;  -- không có chính sách → API không đọc/ghi được

revoke all on public.kovanano_materials, public.kovanano_tanks, public.kovanano_tx,
  public.kovanano_settings, public.kovanano_audit from public, anon, authenticated;
grant select, insert, update, delete on public.kovanano_materials, public.kovanano_tanks, public.kovanano_tx to anon, authenticated;
grant select, update on public.kovanano_settings to anon, authenticated;

-- Bỏ các chính sách theo tài khoản/vai trò của bản trước (nếu đã từng chạy).
do $$
declare t text; a text;
begin
  foreach t in array array['kovanano_materials', 'kovanano_tanks', 'kovanano_tx'] loop
    foreach a in array array['read', 'insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_' || a, t);
    end loop;
  end loop;
end $$;

drop policy if exists kovanano_materials_open on public.kovanano_materials;
create policy kovanano_materials_open on public.kovanano_materials for all to anon, authenticated using (true) with check (true);
drop policy if exists kovanano_tanks_open on public.kovanano_tanks;
create policy kovanano_tanks_open on public.kovanano_tanks for all to anon, authenticated using (true) with check (true);
drop policy if exists kovanano_tx_open on public.kovanano_tx;
create policy kovanano_tx_open on public.kovanano_tx for all to anon, authenticated using (true) with check (true);
drop policy if exists kovanano_settings_read on public.kovanano_settings;
create policy kovanano_settings_read on public.kovanano_settings for select to anon, authenticated using (true);
drop policy if exists kovanano_settings_update on public.kovanano_settings;
create policy kovanano_settings_update on public.kovanano_settings for update to anon, authenticated using (true) with check (true);

-- -------------------------------------------------------------------------------------
-- 6. View tồn hiện tại theo bồn (tính lại từ sổ giao dịch)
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

revoke all on public.kovanano_tank_stock from public, anon, authenticated;
grant select on public.kovanano_tank_stock to anon, authenticated;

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

commit;

-- Sau khi chạy xong: mở trang web là dùng được ngay, không cần tài khoản.
-- Xem 50 thay đổi gần nhất (giờ Việt Nam):
--   select at at time zone 'Asia/Ho_Chi_Minh' as luc, table_name, op, row_id,
--          coalesce(new_row, old_row) ->> 'operator' as nguoi_ghi
--   from public.kovanano_audit order by id desc limit 50;
-- Đưa dữ liệu về đúng như 30 phút trước (lần quay lại cũng được ghi nhật ký):
--   select public.kovanano_rollback_to(now() - interval '30 minutes');
-- Hoặc về một giờ cụ thể (giờ Việt Nam):
--   select public.kovanano_rollback_to('2026-12-16 08:00+07');
