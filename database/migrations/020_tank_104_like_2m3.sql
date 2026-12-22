-- KovaNano — bồn 104 giống các bồn 2m3 (2,1 m³) khác (yêu cầu ngày 22/12/2026).
--
-- Bồn 104 còn giữ đường kính 1,274 m nhập từ trước, các bồn 2m3 khác chưa có đường kính, nên trang bồn, phiếu Đo mức và mức trong
-- bồn của 104 khác các bồn kia. Migration này chép kích thước của các bồn 2m3 khác sang bồn 104: hình dạng, kích thước (geometry),
-- chiều cao bồn (ref_height_mm), loại bồn (extra.models), có hay chưa có đường kính (extra.noD).
--   "Các bồn 2m3 khác": mã một bồn, loại 2m3, trừ 104; nhóm đông nhất theo thể tích, đường kính, chiều cao trong view
--   kovanano_tank_stock. Bồn có mã nhỏ nhất trong nhóm làm mẫu
--   Mã 104 đã gồm nhiều bồn: chỉ bồn loại 2m3 trong đó đổi theo mẫu (thể tích, đường kính, chiều cao của riêng bồn đó)
-- Giữ nguyên: mã, nhóm giám sát, loại, ngưỡng cảnh báo, bật / tắt, quy cách nạp và mọi phiếu (tồn kg của bồn 104 không đổi).

-- Mẫu: bồn 2m3 của nhóm đông nhất
create temporary table kn_104_ref on commit drop as
  select g.volume_m3, g.diameter_m, g.height_m, g.tank_id
  from (
    select v.volume_m3, v.diameter_m, v.height_m, min(v.tank_id) as tank_id, count(*) as n
    from public.kovanano_tank_stock v
    where v.size = '2m3' and v.part is null and v.tank_id <> 't104'
    group by v.volume_m3, v.diameter_m, v.height_m
  ) g
  order by g.n desc, g.tank_id
  limit 1;

-- Tồn từng bồn của mã 104 trước khi đổi, để so lại ở cuối
create temporary table kn_104_before on commit drop as
  select tank_id, balance_kg, slips from public.kovanano_tank_stock where code = '104';

-- Mã 104 một bồn: chép nguyên kích thước của bồn mẫu
update public.kovanano_tanks t
   set shape = m.shape,
       geometry = m.geometry,
       ref_height_mm = m.ref_height_mm,
       extra = (t.extra - 'noD' - 'models')
               || jsonb_strip_nulls(jsonb_build_object('models', m.extra -> 'models', 'noD', m.extra -> 'noD'))
               || jsonb_build_object('updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
  from kn_104_ref r
  join public.kovanano_tanks m on m.id = r.tank_id
 where t.id = 't104'
   and coalesce(jsonb_array_length(case when jsonb_typeof(t.extra -> 'parts') = 'array' then t.extra -> 'parts' end), 0) <= 1
   and coalesce(jsonb_array_length(case when jsonb_typeof(t.extra -> 'models') = 'array' then t.extra -> 'models' end), 0) <= 1
   and (t.shape, t.geometry, t.ref_height_mm, t.extra -> 'models', t.extra -> 'noD')
       is distinct from (m.shape, m.geometry, m.ref_height_mm, m.extra -> 'models', m.extra -> 'noD');

-- Mã 104 nhiều bồn: bồn loại 2m3 lấy thể tích (L), đường kính (mm, không có = chưa nhập), chiều cao (mm) của bồn mẫu
with parts as (
  select t.id,
         jsonb_agg(case when t.extra -> 'models' ->> (e.i - 1)::int = '2m3' and jsonb_typeof(e.v) = 'object' and not (e.v ? 'geo')
                        then (e.v - 'D' - 'capL' - 'H')
                             || jsonb_build_object('capL', round(r.volume_m3 * 1000, 2), 'H', round(r.height_m * 1000, 1))
                             || case when r.diameter_m is null then '{}'::jsonb else jsonb_build_object('D', round(r.diameter_m * 1000, 1)) end
                        else e.v end order by e.i) as list
  from public.kovanano_tanks t
  cross join kn_104_ref r
  cross join lateral jsonb_array_elements(t.extra -> 'parts') with ordinality e(v, i)
  where t.id = 't104' and jsonb_typeof(t.extra -> 'parts') = 'array' and jsonb_array_length(t.extra -> 'parts') > 1
    and r.volume_m3 > 0 and r.height_m > 0
  group by t.id
)
update public.kovanano_tanks t
   set extra = t.extra || jsonb_build_object('parts', p.list, 'updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
  from parts p
 where t.id = p.id and p.list is distinct from t.extra -> 'parts';

-- Tự kiểm tra: bồn 2m3 của mã 104 có cùng thể tích, đường kính, chiều cao với bồn mẫu; tồn kg và số phiếu không đổi — sai thì cả lô
-- migration bị hủy, máy chủ giữ bản đang chạy
do $$
declare bad text;
begin
  if not exists (select 1 from pg_temp.kn_104_ref) then
    raise notice 'Không có bồn 2m3 nào khác để làm mẫu — bỏ qua';
    return;
  end if;
  select string_agg(v.name || ' (' || coalesce(v.volume_m3::text, '-') || ' m³, ' || coalesce(v.diameter_m::text, 'chưa có') || ' m, '
                    || coalesce(v.height_m::text, '-') || ' m)', ', ') into bad
  from public.kovanano_tank_stock v
  cross join pg_temp.kn_104_ref r
  where v.code = '104' and v.size = '2m3'
    and (v.volume_m3, v.diameter_m, v.height_m) is distinct from (r.volume_m3, r.diameter_m, r.height_m);
  if bad is not null then
    raise exception 'Bồn 104 chưa giống bồn mẫu: %', bad;
  end if;
  select string_agg(b.tank_id, ', ') into bad
  from pg_temp.kn_104_before b
  left join public.kovanano_tank_stock v on v.tank_id = b.tank_id
  where v.tank_id is null or v.balance_kg is distinct from b.balance_kg or v.slips is distinct from b.slips;
  if bad is not null then
    raise exception 'Tồn hoặc phiếu của bồn 104 bị đổi: %', bad;
  end if;
end $$;

drop table pg_temp.kn_104_ref, pg_temp.kn_104_before;
