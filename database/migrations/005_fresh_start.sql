-- KovaNano — bắt đầu với kho sạch: từ bản này mọi dữ liệu được lưu thẳng vào cơ sở dữ liệu qua máy chủ API.
-- Xóa toàn bộ dữ liệu của các bản trước (dữ liệu mẫu 35 ngày, dữ liệu chuyển từ website cũ, dữ liệu chạy thử),
-- bỏ cột đánh dấu dữ liệu mẫu, rồi tạo sẵn 26 bồn 101–126 (bồn 112, 124, 126 mang mã FM) với kích thước mặc định.
-- Các dòng bị xóa vẫn còn bản sao trong nhật ký kovanano_audit (quay lại được bằng kovanano_rollback_to nếu cần).

delete from public.kovanano_tx;
delete from public.kovanano_tanks;
delete from public.kovanano_materials;

alter table public.kovanano_tx drop column if exists demo;

-- Thông số dùng chung giữ lại; bỏ các khóa riêng từng máy / dữ liệu mẫu của bản cũ
update public.kovanano_settings
   set data = data - array['operator', 'theme', 'lastBackupAt', 'legacyDismissed', 'demoActive']
 where id = 1;

insert into public.kovanano_tanks (id, code, name, shape, geometry, max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra)
select 't' || c.code, c.code, 'Bồn ' || c.code, 'vcyl',
       '{"D": 1200, "H": 1500, "L": 2000, "W": 1000, "bottom": "flat", "coneH": 300, "coneD": 0, "dishZ": 0, "heads": "flat", "headZ": 0, "table": []}'::jsonb,
       95, 20, 10, 0, 0,
       jsonb_build_object('createdAt', ms.v, 'updatedAt', ms.v)
from (select case when i in (112, 124, 126) then 'FM' || i else i::text end as code
      from generate_series(101, 126) as i) c
cross join (select (floor(extract(epoch from now()) * 1000))::bigint as v) ms
on conflict do nothing;
