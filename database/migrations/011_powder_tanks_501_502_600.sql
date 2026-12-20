-- KovaNano — bồn chứa bột theo yêu cầu của xưởng: thêm bồn 501 (35 m³), 502 (50 m³), 600 (75 m³); bồn 214, 215 là 50 m³.
-- Cả năm bồn thuộc nhóm "Kiểm soát chất rắn", loại Bột: trang web tự gán theo mã bồn (frontend/js/calc.js) nên ở đây chỉ bỏ
-- nhóm / loại đã chọn khác đi (nếu có). Loại bồn (hình hiển thị) lưu trong extra.models như 006: "35m3", "50m3", "75m3".
--
-- Thể tích ghi đúng số m³ của bồn. Chưa biết đường kính: D chỉ là số tạm để ra đúng dung tích, kèm extra.noD = true — giống bồn
-- thêm trên trang web mà để trống ô đường kính; đường kính thật nhập ở phiếu Đo mức hoặc nút Sửa.
-- Số đã nhập thì giữ: đường kính đã nhập, thể tích đã nhập lệch không quá 15% so với cỡ bồn (số đo thật của chính bồn đó).
-- Mã đã gồm nhiều bồn (extra.parts) thì không đổi. Không thêm, sửa hay xóa giao dịch nào.

insert into public.kovanano_tanks (id, code, name, shape, geometry, max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra)
select 't' || n.code || case when exists (select 1 from public.kovanano_tanks t where t.id = 't' || n.code) then '-' || ms.v else '' end,
       n.code, 'Bồn ' || n.code, 'vcyl',
       '{"D": 1200, "H": 1500, "L": 2000, "W": 1000, "bottom": "flat", "coneH": 300, "coneD": 0, "dishZ": 0, "heads": "flat", "headZ": 0, "table": []}'::jsonb,
       95, 20, 10, 0, 0,
       jsonb_build_object('createdAt', ms.v, 'updatedAt', ms.v)
from (values ('214'), ('215'), ('501'), ('502'), ('600')) as n(code)
cross join (select (floor(extract(epoch from now()) * 1000))::bigint as v) ms
where not exists (select 1 from public.kovanano_tanks t where lower(t.code) = n.code);

with size(code, m3) as (
  values ('214', 50), ('215', 50), ('501', 35), ('502', 50), ('600', 75)
),
-- same: thể tích đang lưu đã đúng cỡ bồn · d: đường kính người dùng đã nhập (mm), null = chưa nhập (kích thước mặc định 1200 × 1500)
-- View kovanano_tank_stock ghi mã nhiều bồn là "t214~1", "t214~2" nên các mã đó không khớp t.id và được giữ nguyên
now_is as (
  select t.id, s.m3, coalesce(abs(v.volume_m3 - s.m3) <= s.m3 * 0.15, false) as same,
         case when t.shape = 'vcyl' and t.extra -> 'noD' is distinct from 'true'::jsonb and not t.geometry @> '{"D": 1200, "H": 1500}'
              then jsonb_path_query_first(t.geometry, '$.D ? (@ > 0)')::float8 end as d
  from size s
  join public.kovanano_tanks t on lower(t.code) = s.code
  join public.kovanano_tank_stock v on v.tank_id = t.id
)
update public.kovanano_tanks t
   set shape = case when n.same then t.shape else 'vcyl' end,
       geometry = case when n.same then t.geometry
                       else t.geometry || jsonb_build_object('bottom', 'flat', 'D', g.d, 'H', round((n.m3 * 1e9 / (pi() / 4 * g.d * g.d))::numeric, 2)) end,
       extra = (t.extra - array['group', 'kind'])
               || case when n.same or n.d is not null then '{}'::jsonb else '{"noD": true}'::jsonb end
               || jsonb_build_object('models', jsonb_build_array(n.m3 || 'm3'), 'updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
  from now_is n
  cross join lateral (select coalesce(n.d, round(1000 * cbrt(n.m3)))) g(d)
 where t.id = n.id;

-- Tự kiểm tra: đủ năm bồn, đúng loại và thể tích; sai thì cả lô migration bị hủy, máy chủ giữ bản đang chạy
do $$
declare missing text;
begin
  select string_agg(s.code, ', ') into missing
  from (values ('214', 50), ('215', 50), ('501', 35), ('502', 50), ('600', 75)) as s(code, m3)
  where not exists (
    select 1 from public.kovanano_tank_stock v
    where lower(v.code) = s.code
      and (v.part is not null or (v.size = s.m3 || 'm3' and abs(v.volume_m3 - s.m3) <= s.m3 * 0.15))
  );
  if missing is not null then
    raise exception 'Chưa ghi đúng bồn: %', missing;
  end if;
end $$;
