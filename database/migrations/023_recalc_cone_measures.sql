-- 023: tính lại phiếu Đo mức (bảng đo) của bồn 2,1 m³ ghi trước khi có công thức đáy côn — xưởng chọn "Tính lại số đo cũ" ngày
-- 22/12/2026.
-- Từ 3667f51 (021), bồn 2,1 m³ (đường kính 1,274 m, cao 1,85 m) có đáy côn: thân trụ thẳng chứa đủ 2,1 m³ chỉ cao 164,82 cm, nên
-- dưới 154,73 cm là đáy côn cao 30,27 cm. Đo vào đáy côn thì:
--   khối lượng = đáy côn chứa đầy × ((chiều cao bồn − h) ÷ chiều cao côn)³ × tỉ trọng
-- Phiếu ghi trước đó tính bằng công thức Excel của thân trụ thẳng, ra ít hơn (VD bồn 107 đo 160 cm: 61,417 kg; nay 72,426 kg, mức
-- 250 mm = 185 − 160 cm). Migration này tính lại đúng các phiếu đó theo số ghi trong phiếu (thể tích V, đường kính D, h, tỉ trọng) và
-- chiều cao bồn hiện tại, như trang web (calc.js: coneDepth, sheetMass): khối lượng (measured_kg), thể tích còn (volume_l), mức tính
-- từ đáy (height_mm). Không đổi: phiếu đo trong thân trụ, đo tới đáy bồn, phiếu đã đúng số, phiếu nhập kiểu khác, phiếu nạp/xuất/
-- điều chỉnh, phiếu của bồn khác (kể cả bồn khác có đáy côn theo đường kính tự nhập — xưởng chỉ duyệt bồn 2,1 m³), phiếu của mã gồm
-- nhiều bồn mà không ghi là của bồn nào (từ 017 không còn). Mỗi dòng sửa có trong kovanano_audit (lấy lại được).

-- Mọi phiếu trước khi sửa (để kiểm tra phiếu khác không đổi)
create temp table kn_23_rows as
  select x.id, md5(row(x.*)::text) as h from public.kovanano_tx x;

-- Phiếu cần tính lại và số mới
create temp table kn_23_fix as
with m as (
  select x.id, x.tank_id, x.ts, x.measured_kg, x.extra,
         (x.input ->> 'V')::float8 as v, (x.input ->> 'D')::float8 as d, (x.input ->> 'hCm')::float8 as h,
         coalesce(nullif(x.density, 0)::float8, nullif(x.input ->> 'density', '')::float8, 1) as den
  from public.kovanano_tx x
  where x.type = 'measure' and x.input ->> 'mode' = 'sheet'
    and jsonb_typeof(x.input -> 'V') = 'number' and jsonb_typeof(x.input -> 'D') = 'number' and jsonb_typeof(x.input -> 'hCm') = 'number'
),
-- Bồn ghi phiếu (mã gồm nhiều bồn: bồn số extra.part), chiều cao bồn (cm) như trang web đang dùng; chỉ bồn 2,1 m³
u as (
  select m.*, s.name, s.height_m::float8 * 100 as deep
  from m
  join public.kovanano_tank_stock s
    on s.tank_id = m.tank_id || case when s.part is null then '' else '~' || coalesce(m.extra ->> 'part', '') end
  where s.volume_m3 = 2.1 and s.height_m > 0 and m.v > 0 and m.d > 0
)
select u.id, u.name, u.ts, u.h, u.measured_kg as old_kg,
       round((k.m3 * u.den * 1000)::numeric, 3) as new_kg,
       round((k.m3 * 1000)::numeric, 3) as new_l,
       round(((u.deep - u.h) * 10)::numeric, 3) as new_mm
from u
cross join lateral (select 3.14::float8 * (u.d / 2) * (u.d / 2) as a) g              -- tiết diện (m²), π = 3,14 như bảng Excel
cross join lateral (select u.v / g.a * 100 as zero) z                                -- thân trụ thẳng chứa hết V thì sâu bao nhiêu (cm)
cross join lateral (select case when u.deep > 0 and z.zero > 0 and z.zero < u.deep and z.zero * 3 >= u.deep
                                then 1.5 * (u.deep - z.zero) else 0 end as c) c     -- chiều cao đáy côn (cm), 0 = không có
cross join lateral (select case when c.c > 0 then (g.a * c.c / 300) * power((u.deep - u.h) / c.c, 3) end as m3) k
where c.c > 0
  and u.h > u.deep - c.c        -- đo vào đáy côn
  and u.h < u.deep - 1e-6       -- chưa tới đáy bồn (đo tới đáy là hết, 0 kg như cũ)
  and abs(round((k.m3 * u.den * 1000)::numeric, 3) - u.measured_kg) > 0.0005;

update public.kovanano_tx x
set measured_kg = f.new_kg, volume_l = f.new_l, height_mm = f.new_mm
from pg_temp.kn_23_fix f
where x.id = f.id;

-- Tự kiểm tra: phiếu đã tính lại đúng số mới; mọi phiếu khác giữ nguyên, không thêm, không mất phiếu nào
do $$
declare
  bad int;
  list text;
begin
  select count(*) into bad
  from pg_temp.kn_23_fix f
  left join public.kovanano_tx x on x.id = f.id
  where x.id is null or x.measured_kg is distinct from f.new_kg or x.volume_l is distinct from f.new_l
     or x.height_mm is distinct from f.new_mm or x.measured_kg < 0;
  if bad > 0 then
    raise exception '023: % phiếu chưa đúng số mới', bad;
  end if;
  select count(*) into bad
  from (
    select b.id
    from pg_temp.kn_23_rows b
    left join public.kovanano_tx x on x.id = b.id
    where not exists (select 1 from pg_temp.kn_23_fix f where f.id = b.id) and (x.id is null or md5(row(x.*)::text) <> b.h)
    union all
    select x.id from public.kovanano_tx x where not exists (select 1 from pg_temp.kn_23_rows b where b.id = x.id)
  ) z;
  if bad > 0 then
    raise exception '023: % phiếu khác bị đổi', bad;
  end if;
  select string_agg(f.name || ' ' || to_char(f.ts at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI') || ' đo ' || f.h || ' cm: '
                    || f.old_kg || ' → ' || f.new_kg || ' kg', '; ' order by f.name, f.ts)
    into list
  from pg_temp.kn_23_fix f;
  raise notice '023: tính lại % phiếu đo vào đáy côn%', (select count(*) from pg_temp.kn_23_fix), coalesce(': ' || list, '');
end $$;

drop table pg_temp.kn_23_rows, pg_temp.kn_23_fix;
