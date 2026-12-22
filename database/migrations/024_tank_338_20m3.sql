-- 024: bồn 338 là loại 20m3 — yêu cầu ngày 22/12/2026 ("Cập nhật bồn 338 là 20m3 lun nha").
-- Bồn 338 không có trong danh sách bồn mặc định (005–011): chưa có thì thêm mới ("Bồn 338", nhóm theo mã bồn như bồn thêm trên
-- trang web); đã có (thêm ở nút Thêm bồn) thì đổi thành loại 20m3. Kết quả đúng như bấm Sửa → chọn hình 20m3 → Lưu trên trang web
-- (frontend/js/forms.js, calc.js resizeTank / fitVcyl):
--   · loại bồn extra.models = ["20m3"] (hình bồn 20m3), bồn trụ đứng, thể tích 20 m³;
--   · chiều cao bồn ref_height_mm = 4400 (chiều cao của loại 20m3, số xưởng cho ngày 21/12/2026);
--   · đường kính: giữ số xưởng đã nhập; chưa nhập thì để trống (extra.noD = true, D chỉ là số tạm 2714 mm = ∛20 m³ để ra đúng
--     thể tích, không hiển thị ở đâu); chiều cao thân trụ geometry.H tính lại cho đủ 20 m³, giữ kiểu đáy.
-- Giữ nguyên: mã, tên, ngưỡng cảnh báo, bật / tắt dùng bồn, nhóm giám sát, loại (Lỏng / Bột…) đã chọn, quy cách nạp, mọi phiếu.
-- Mã 338 đã gồm nhiều bồn (extra.parts hoặc nhiều loại trong extra.models) thì không đổi — chưa rõ bồn nào là 20m3.

-- 1) Chưa có bồn 338 thì thêm (kích thước ghi ở bước 2)
insert into public.kovanano_tanks (id, code, name, shape, geometry, max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra)
select case when exists (select 1 from public.kovanano_tanks t where t.id = 't338') then 't338-' || ms.v else 't338' end,
       '338', 'Bồn 338', 'vcyl',
       '{"D": 1200, "H": 1500, "L": 2000, "W": 1000, "bottom": "flat", "coneH": 300, "coneD": 0, "dishZ": 0, "heads": "flat", "headZ": 0, "table": []}'::jsonb,
       95, 20, 10, 0, 0,
       jsonb_build_object('noD', true, 'createdAt', ms.v, 'updatedAt', ms.v)
from (select (floor(extract(epoch from now()) * 1000))::bigint as v) ms
where not exists (select 1 from public.kovanano_tanks t where lower(t.code) = '338');

-- 2) Bồn 338 (một bồn) thành loại 20m3
with t0 as (
  select t.id, t.geometry, t.extra,
         -- đường kính xưởng đã nhập (mm); null = chưa nhập (extra.noD) hoặc bồn chưa phải trụ đứng
         case when t.shape = 'vcyl' and t.extra -> 'noD' is distinct from 'true'::jsonb
              then jsonb_path_query_first(t.geometry, '$.D ? (@ > 0)')::float8 end as typed_d,
         case when t.shape = 'vcyl' then coalesce(t.geometry ->> 'bottom', 'flat') else 'flat' end as bottom
  from public.kovanano_tanks t
  where lower(t.code) = '338'
    and coalesce(jsonb_array_length(case when jsonb_typeof(t.extra -> 'parts') = 'array' then t.extra -> 'parts' end), 0) <= 1
    and coalesce(jsonb_array_length(case when jsonb_typeof(t.extra -> 'models') = 'array' then t.extra -> 'models' end), 0) <= 1
),
fit as (
  select t0.*, d.d, d.d * d.d * pi() / 4 as area,
         -- phần đáy quy ra chiều dài thân trụ cùng thể tích (mm), như calc.js geometry và view kovanano_tank_stock
         case t0.bottom
           when 'cone' then coalesce((t0.geometry ->> 'coneH')::float8, 0)
                            * (1 + r.r + r.r * r.r) / 3
           when 'ellip21' then d.d / 6
           when 'hemi' then d.d / 3
           when 'dish' then coalesce((t0.geometry ->> 'dishZ')::float8, 0) * 2 / 3
           else 0 end as eq
  from t0
  cross join lateral (select coalesce(t0.typed_d, round(1000 * cbrt(20::float8)))::float8 as d) d
  cross join lateral (select coalesce((t0.geometry ->> 'coneD')::float8, 0) / d.d as r) r
),
sized as (
  select f.*, case when 20e9 / f.area - f.eq > 0 then f.bottom else 'flat' end as bottom2,
         round((case when 20e9 / f.area - f.eq > 0 then 20e9 / f.area - f.eq else 20e9 / f.area end)::numeric, 2) as h
  from fit f
)
update public.kovanano_tanks t
set shape = 'vcyl',
    geometry = t.geometry || jsonb_build_object('D', s.d, 'H', s.h, 'bottom', s.bottom2),
    ref_height_mm = 4400,
    extra = (t.extra - 'noD')
            || case when s.typed_d is null then '{"noD": true}'::jsonb else '{}'::jsonb end
            || jsonb_build_object('models', jsonb_build_array('20m3'), 'updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
from sized s
where t.id = s.id;

-- Tự kiểm tra trên view (như trang web tính): bồn 338 là 20m3, 20 m³, cao 4,4 m; sai thì cả lô migration bị hủy
do $$
declare
  one boolean;
  got text;
begin
  if not exists (select 1 from public.kovanano_tanks where lower(code) = '338') then
    raise exception '024: không có bồn 338';
  end if;
  select bool_and(v.part is null), string_agg(v.tank_id || ' ' || coalesce(v.size, '?') || ' ' || v.volume_m3 || ' m³ cao '
         || coalesce(v.height_m::text, '—') || ' m, đường kính ' || coalesce(v.diameter_m::text, 'chưa có'), '; ')
    into one, got
  from public.kovanano_tank_stock v
  where lower(v.code) = '338';
  if one and not exists (select 1 from public.kovanano_tank_stock v
                         where lower(v.code) = '338' and v.size = '20m3' and v.volume_m3 = 20 and v.height_m = 4.4) then
    raise exception '024: bồn 338 chưa đúng loại 20m3: %', got;
  end if;
  raise notice '024: %', case when one then 'bồn 338 là 20m3 — ' else 'mã 338 gồm nhiều bồn, không đổi — ' end || got;
end $$;
