-- KovaNano — quy cách nạp: công thức tính khối lượng nạp của từng mã bồn, xem được ngay trong Supabase.
-- Trang web nay khai báo quy cách ở trang riêng "Quy cách nạp" (menu Sổ kho), không còn trong nút Sửa của bồn; trang
-- Hướng dẫn & công thức có mục 11 ghi công thức:
--   1 pallet (kg)       = số phuy / tote trên 1 pallet × kg mỗi phuy / tote      (pallet_kg = per_pallet × kg_each)
--   khối lượng nạp (kg) = số pallet × pallet_kg, hoặc số phuy / tote × kg_each
--   thể tích nạp (L)    = khối lượng nạp ÷ tỉ trọng (lần đo mức gần nhất của bồn)
-- Migration này:
--   1. view kovanano_refill_specs thêm cột formula ở cuối (các cột cũ giữ nguyên):
--        mã nạp theo pallet: 'Khối lượng nạp = số pallet × 800 kg hoặc số phuy × 200 kg'
--        mã nạp từng cái (1 cái một pallet): 'Khối lượng nạp = số tote × 1.000 kg'
--   2. chú thích của view: chỗ khai báo trên trang web và công thức
-- Không thêm, sửa hay xóa dòng dữ liệu nào.

create or replace view public.kovanano_refill_specs with (security_invoker = true) as
select t.id as tank_id,
       t.code,
       p.type as pack_type,
       p.kg as kg_each,
       p.per::int as per_pallet,
       p.kg * p.per as pallet_kg,
       case when p.per > 1 then format('1 pallet = %s %s × %s kg = %s kg', p.per::int, p.type, f.kg, f.pallet)
            when p.type is not null then format('1 %s = %s kg', p.type, f.kg) end as spec,
       case when p.per > 1 then format('Khối lượng nạp = số pallet × %s kg hoặc số %s × %s kg', f.pallet, p.type, f.kg)
            when p.type is not null then format('Khối lượng nạp = số %s × %s kg', p.type, f.kg) end as formula
from public.kovanano_tanks t
-- Như C.packNorm (frontend/js/calc.js): loại phuy / tote, 0 < kg ≤ 100.000, per nguyên 1–100 (không ghi thì 1); sai thì để trống
left join lateral (
  select x.type, x.kg, x.per
  from (
    select t.extra #>> '{pack,type}' as type,
           case when jsonb_typeof(t.extra #> '{pack,kg}') = 'number' then (t.extra #>> '{pack,kg}')::numeric end as kg,
           case when coalesce(jsonb_typeof(t.extra #> '{pack,per}'), 'null') = 'null' or t.extra #>> '{pack,per}' = '' then 1
                when jsonb_typeof(t.extra #> '{pack,per}') = 'number' then (t.extra #>> '{pack,per}')::numeric end as per
    where jsonb_typeof(t.extra -> 'pack') = 'object'
  ) x
  where x.type in ('phuy', 'tote') and x.kg > 0 and x.kg <= 100000 and x.per between 1 and 100 and x.per = trunc(x.per)
) p on true
-- Số viết kiểu Việt Nam: 1.000 kg, 180,5 kg
cross join lateral (
  select translate(rtrim(to_char(p.kg, 'FM999,999,990.999'), '.'), ',.', '.,') as kg,
         translate(rtrim(to_char(p.kg * p.per, 'FM999,999,999,990.999'), '.'), ',.', '.,') as pallet
) f
order by t.code;

comment on view public.kovanano_refill_specs is
  'Quy cách nạp của từng mã bồn (chỉ để xem; khai báo, sửa ở trang Quy cách nạp trong menu Sổ kho của trang web): pack_type phuy hoặc tote, kg_each kg mỗi phuy/tote, per_pallet số phuy/tote trên một pallet, pallet_kg = per_pallet × kg_each, spec viết gọn, formula cách tính khối lượng nạp (số pallet × pallet_kg hoặc số phuy/tote × kg_each); mã chưa khai báo để trống';

-- Khóa công khai (anon) và tài khoản Supabase (authenticated) vẫn không có quyền gì trên view (khi hai vai trò này có)
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('revoke all on public.kovanano_refill_specs from %I', r);
    end if;
  end loop;
end $$;

-- Tự kiểm tra trên dữ liệu đang có: mã có quy cách thì có công thức; view vẫn chạy với quyền của người xem — sai thì hủy cả lô
do $$
declare bad text;
begin
  select string_agg(s.code, ', ') into bad from public.kovanano_refill_specs s where (s.spec is null) <> (s.formula is null);
  if bad is not null then
    raise exception 'Mã % có quy cách nạp nhưng thiếu công thức', bad;
  end if;
  if not exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relname = 'kovanano_refill_specs' and 'security_invoker=true' = any (c.reloptions)) then
    raise exception 'View kovanano_refill_specs phải chạy với quyền của người xem (security_invoker)';
  end if;
end $$;
