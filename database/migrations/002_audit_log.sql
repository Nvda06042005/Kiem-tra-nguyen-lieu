-- KovaNano — nhật ký mọi lần thêm/sửa/xóa (kovanano_audit) và quay dữ liệu về một thời điểm trước.
-- Chỉ dùng trong SQL Editor của Supabase (trang web không đọc/ghi được bảng này):
--   select public.kovanano_rollback_to(now() - interval '30 minutes');
--   select public.kovanano_rollback_to('2026-12-16 08:00+07');   -- giờ Việt Nam
-- Lần quay lại cũng được ghi nhật ký, nên lỡ chọn nhầm thời điểm thì quay lại tiếp về lúc ngay trước lần đó.

create table if not exists public.kovanano_audit (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  table_name text not null,
  op         text not null check (op in ('INSERT', 'UPDATE', 'DELETE')),
  row_id     text not null,
  old_row    jsonb,                                   -- dòng trước khi sửa/xóa (trống khi thêm mới)
  new_row    jsonb                                    -- dòng sau khi thêm/sửa (trống khi xóa)
);
-- Tài khoản đã thao tác (kovanano_users.id); trống khi sửa trực tiếp bằng SQL
alter table public.kovanano_audit add column if not exists actor uuid;
create index if not exists kovanano_audit_at_idx on public.kovanano_audit (at desc);
create index if not exists kovanano_audit_row_idx on public.kovanano_audit (table_name, row_id);

create or replace function public.kovanano_audit_row()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.kovanano_audit (table_name, op, row_id, new_row, actor)
    values (tg_table_name, tg_op, new.id::text, to_jsonb(new), public.kovanano_actor());
  elsif tg_op = 'UPDATE' then
    insert into public.kovanano_audit (table_name, op, row_id, old_row, new_row, actor)
    values (tg_table_name, tg_op, old.id::text, to_jsonb(old), to_jsonb(new), public.kovanano_actor());
  else
    insert into public.kovanano_audit (table_name, op, row_id, old_row, actor)
    values (tg_table_name, tg_op, old.id::text, to_jsonb(old), public.kovanano_actor());
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['kovanano_materials', 'kovanano_tanks', 'kovanano_tx', 'kovanano_settings'] loop
    execute format('create or replace trigger %I after insert or update or delete on public.%I for each row execute function public.kovanano_audit_row()', t || '_audit', t);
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
-- nội dung cũ cho các dòng bị sửa hoặc xóa.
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

revoke all on function public.kovanano_audit_row(), public.kovanano_rollback_table(text, timestamptz, boolean),
  public.kovanano_rollback_to(timestamptz) from public;

-- Tồn hiện tại theo bồn, tính lại từ sổ giao dịch (để xem nhanh trong SQL Editor):
-- tồn = lần đo kiểm gần nhất + nạp − xuất ± điều chỉnh phát sinh sau lần đo đó.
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
