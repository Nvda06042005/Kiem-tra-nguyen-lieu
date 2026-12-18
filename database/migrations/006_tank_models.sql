-- KovaNano — loại bồn (hình bồn trên màn hình giám sát) theo danh sách của xưởng, và thêm 6 bồn 205–208, 218, 219.
-- Loại bồn lưu trong extra.models: mảng mã loại ("2m3", "6m3", "7m3", "14m3", "20m3", "tote", "phuy"), tối đa 2 phần tử
-- vì một mã bồn có thể gồm 2 bồn đặt cạnh nhau (117 = bồn 6 m³ + bồn 20 m³; 125 = bồn 20 m³ + bồn 14 m³).
-- Trang web đọc/ghi trường này như các trường khác của bồn (Bồn chứa → Sửa cấu hình → Loại bồn), không cần cột mới.
-- Bồn 113, 115, 122 để trống, chọn sau trên trang web. Bồn đã có loại bồn thì giữ nguyên.
-- Chỉ là hình hiển thị: kích thước để tính thể tích không đổi (bồn mới dùng kích thước mặc định như các bồn khác).

with m(code, models) as (
  values
    ('101', '["2m3"]'), ('102', '["2m3"]'), ('104', '["2m3"]'), ('105', '["2m3"]'), ('106', '["2m3"]'),
    ('107', '["2m3"]'), ('108', '["2m3"]'), ('110', '["2m3"]'), ('116', '["2m3"]'), ('123', '["2m3"]'),
    ('109', '["6m3"]'), ('112', '["6m3"]'), ('120', '["6m3"]'), ('124', '["6m3"]'), ('126', '["6m3"]'),
    ('117', '["6m3", "20m3"]'),
    ('125', '["20m3", "14m3"]'),
    ('103', '["tote"]'), ('118', '["tote"]'),
    ('111', '["phuy"]'), ('114', '["phuy"]'), ('119', '["phuy"]'), ('121', '["phuy"]')
)
update public.kovanano_tanks t
   set extra = t.extra || jsonb_build_object('models', m.models::jsonb)
  from m
 -- bồn 112, 124, 126 mang mã FM112, FM124, FM126
 where lower(t.code) in (m.code, 'fm' || m.code)
   and not (t.extra ? 'models');

insert into public.kovanano_tanks (id, code, name, shape, geometry, max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra)
select 't' || n.code, n.code, 'Bồn ' || n.code, 'vcyl',
       '{"D": 1200, "H": 1500, "L": 2000, "W": 1000, "bottom": "flat", "coneH": 300, "coneD": 0, "dishZ": 0, "heads": "flat", "headZ": 0, "table": []}'::jsonb,
       95, 20, 10, 0, 0,
       jsonb_build_object('createdAt', ms.v, 'updatedAt', ms.v, 'models', n.models::jsonb)
from (values ('205', '["14m3"]'), ('206', '["14m3"]'), ('207', '["14m3"]'), ('208', '["14m3"]'),
             ('218', '["7m3"]'), ('219', '["7m3"]')) as n(code, models)
cross join (select (floor(extract(epoch from now()) * 1000))::bigint as v) ms
where not exists (select 1 from public.kovanano_tanks t where lower(t.code) = n.code)
on conflict do nothing;
