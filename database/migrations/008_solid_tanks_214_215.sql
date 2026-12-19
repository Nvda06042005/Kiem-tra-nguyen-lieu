-- KovaNano — thêm bồn 214 và 215 (nhóm "Kiểm soát chất rắn" trên Màn hình giám sát) theo yêu cầu của xưởng.
-- Nhóm giám sát tính theo mã bồn ở trang web: 214, 215 → chất rắn; 205 (P3), 206 (PC), 207 (P6), 208 (P5), 218 (PD2),
-- 219 (PA) → pasti; các bồn khác → chất lỏng. Muốn đổi nhóm một bồn: Bồn chứa → Sửa cấu hình → Nhóm giám sát
-- (lưu trong extra.group, không cần cột mới). Ngưỡng cảnh báo của từng bồn (nút gạt) lưu trong extra.alert.
-- Hai bồn mới dùng kích thước mặc định như các bồn khác; sửa thể tích, đường kính thật trong Sửa cấu hình hoặc bảng Đo mức.
-- Bồn đã có (cùng mã) thì không thêm lại.

insert into public.kovanano_tanks (id, code, name, shape, geometry, max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra)
select 't' || n.code, n.code, 'Bồn ' || n.code, 'vcyl',
       '{"D": 1200, "H": 1500, "L": 2000, "W": 1000, "bottom": "flat", "coneH": 300, "coneD": 0, "dishZ": 0, "heads": "flat", "headZ": 0, "table": []}'::jsonb,
       95, 20, 10, 0, 0,
       jsonb_build_object('createdAt', ms.v, 'updatedAt', ms.v)
from (values ('214'), ('215')) as n(code)
cross join (select (floor(extract(epoch from now()) * 1000))::bigint as v) ms
where not exists (select 1 from public.kovanano_tanks t where lower(t.code) = n.code)
on conflict do nothing;
