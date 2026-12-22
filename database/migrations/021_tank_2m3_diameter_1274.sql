-- KovaNano — mọi bồn 2,1 m³ (loại 2m3) có đường kính 1,274 m, cao 1,85 m (số xưởng cho ngày 22/12/2026, không riêng bồn 104).
--
-- Xưởng cho số thật của bồn 2,1 m³: đường kính 1,274 m, chiều cao từ miệng bồn tới đáy 1,85 m. Migration này ghi hai số đó cho mọi bồn
-- trụ đứng có thể tích 2,1 m³ (cột volume_m3 của view kovanano_tank_stock):
--   mã một bồn (đáy phẳng trong geometry): geometry.D = 1274 mm, geometry.H tính lại để thể tích vẫn đúng 2,1 m³ — đúng như trang web lưu
--     khi nhập đường kính (frontend/js/calc.js fitVcyl: H = V ÷ (π × 637²), làm tròn 0,01 mm); bỏ extra.noD (đã có đường kính);
--     ref_height_mm = 1850
--   bồn của mã gồm nhiều bồn (extra.parts, bồn không có kích thước riêng kiểu khác): D = 1274, H = 1850 ở phần riêng của bồn đó
-- Thân trụ đường kính 1,274 m chứa 2,1 m³ chỉ cao 164,82 cm, bồn cao 185 cm: phần dưới là đáy côn (như hình bồn 2m3). Trang web tự tính
-- đáy côn từ ba số này (calc.js coneDepth: côn cao 1,5 × (185 − 164,82) = 30,27 cm) nên phiếu Đo mức không còn ra số âm; không lưu thêm
-- số nào.
-- Giữ nguyên: thể tích, mã, nhóm, loại, ngưỡng cảnh báo, bật / tắt, quy cách nạp và mọi phiếu (tồn kg không đổi; tự kiểm tra ở cuối).

-- Thể tích, tồn, số phiếu từng bồn trước khi đổi, để so lại ở cuối
create temporary table kn_21_before on commit drop as
  select tank_id, name, volume_m3, balance_kg, slips from public.kovanano_tank_stock;

-- Bồn sẽ đổi: bồn 2,1 m³ của mã một bồn trụ đứng đáy phẳng, hoặc bồn 2,1 m³ trong extra.parts không có kích thước riêng (geo)
create temporary table kn_21_target on commit drop as
  select v.tank_id, v.part, v.name, v.volume_m3
  from public.kovanano_tank_stock v
  join public.kovanano_tanks t on t.id = split_part(v.tank_id, '~', 1)
  where v.volume_m3 = 2.1
    and case
      when v.part is null then t.shape = 'vcyl' and coalesce(t.geometry ->> 'bottom', 'flat') = 'flat'
      else exists (
        select 1
        from jsonb_array_elements(case when jsonb_typeof(t.extra -> 'parts') = 'array' and jsonb_array_length(t.extra -> 'parts') > 1
                                       then t.extra -> 'parts' else '[]'::jsonb end) with ordinality e(p, i)
        where jsonb_typeof(e.p) = 'object' and not (e.p ? 'geo')
          and coalesce(jsonb_path_query_first(e.p, '$.n ? (@ > 0)')::int, e.i::int) = v.part)
    end;

-- Mã một bồn
update public.kovanano_tanks t
   set geometry = t.geometry || jsonb_build_object('D', 1274, 'H', round((g.volume_m3::float8 * 1e9 / (pi() * 637 * 637))::numeric, 2)),
       ref_height_mm = 1850,
       extra = (t.extra - 'noD') || jsonb_build_object('updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
  from pg_temp.kn_21_target g
 where g.part is null and t.id = g.tank_id
   and (t.geometry -> 'D' is distinct from '1274'::jsonb or t.extra ? 'noD' or t.ref_height_mm is distinct from 1850);

-- Mã gồm nhiều bồn: bồn 2,1 m³ trong đó
with parts as (
  select t.id,
         jsonb_agg(case when g.tank_id is not null then (e.p - 'D' - 'H') || jsonb_build_object('D', 1274, 'H', 1850) else e.p end
                   order by e.i) as list
  from public.kovanano_tanks t
  cross join lateral jsonb_array_elements(t.extra -> 'parts') with ordinality e(p, i)
  left join pg_temp.kn_21_target g
    on g.part is not null and g.tank_id = t.id || '~' || coalesce(jsonb_path_query_first(e.p, '$.n ? (@ > 0)')::int, e.i::int)
  where jsonb_typeof(t.extra -> 'parts') = 'array' and jsonb_array_length(t.extra -> 'parts') > 1
  group by t.id
)
update public.kovanano_tanks t
   set extra = t.extra || jsonb_build_object('parts', p.list, 'updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
  from parts p
 where t.id = p.id and p.list is distinct from t.extra -> 'parts';

comment on column public.kovanano_tanks.geometry is
  'Kích thước trong lòng bồn (mm): D đường kính, H chiều cao thân bồn tính ra từ thể tích và đường kính (chiều cao đo thật ở cột ref_height_mm)… Khi extra.noD = true thì bồn CHƯA CÓ đường kính: D và H ở đây chỉ là số tạm để ra đúng thể tích, không phải số đo. Bồn 2,1 m³: D = 1274 (xưởng cho ngày 22/12/2026), cao 1850; bồn sâu hơn thân trụ cùng thể tích nên phần dưới là đáy côn, trang web tự tính từ thể tích, đường kính, chiều cao. Mã gồm nhiều bồn: kích thước từng bồn ở extra.parts. Xem nhanh ở view kovanano_tank_stock';

-- Tự kiểm tra: bồn 2,1 m³ có đường kính 1,274 m, cao 1,85 m; thể tích, tồn kg, số phiếu của mọi bồn y như trước — sai thì cả lô
-- migration bị hủy, máy chủ giữ bản đang chạy
do $$
declare bad text;
begin
  select string_agg(v.name || ' (' || coalesce(v.diameter_m::text, 'chưa có') || ' m, cao ' || coalesce(v.height_m::text, '-') || ' m)', ', '
                    order by v.tank_id) into bad
  from public.kovanano_tank_stock v
  join pg_temp.kn_21_target g on g.tank_id = v.tank_id
  where (v.diameter_m, v.height_m) is distinct from (1.274::numeric, 1.85::numeric);
  if bad is not null then
    raise exception 'Bồn 2,1 m³ chưa có đường kính 1,274 m, cao 1,85 m: %', bad;
  end if;
  select string_agg(b.name, ', ' order by b.tank_id) into bad
  from pg_temp.kn_21_before b
  left join public.kovanano_tank_stock v on v.tank_id = b.tank_id
  where v.tank_id is null or v.volume_m3 is distinct from b.volume_m3 or v.balance_kg is distinct from b.balance_kg
     or v.slips is distinct from b.slips;
  if bad is not null then
    raise exception 'Thể tích, tồn hoặc số phiếu của bồn bị đổi: %', bad;
  end if;
  select string_agg(v.name, ', ' order by v.tank_id) into bad
  from public.kovanano_tank_stock v
  where v.volume_m3 = 2.1 and not exists (select 1 from pg_temp.kn_21_target g where g.tank_id = v.tank_id);
  if bad is not null then
    raise notice 'Bồn 2,1 m³ có kích thước kiểu khác (không phải trụ đứng đáy phẳng), giữ nguyên: %', bad;
  end if;
end $$;

drop table pg_temp.kn_21_before, pg_temp.kn_21_target;
