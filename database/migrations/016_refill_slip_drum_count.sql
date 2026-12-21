-- KovaNano — phiếu Nạp nhập kg và chọn luôn số phuy / tote (xưởng yêu cầu 21/12/2026).
--
-- Cách ghi phiếu nạp của mã đã khai báo quy cách nạp (extra.pack), từ bản này:
--   qty_kg, unit   như mọi phiếu: số kg thật, nhập theo kg, t (tấn) hoặc L
--   input          {"mode": "pack", "n": 4, "type": "phuy", "kg": 200}: số phuy / tote đã chọn và quy cách lúc nạp; phiếu không
--                  chọn số phuy thì để trống. Cân thực tế có thể khác n × kg (VD 780 kg của 4 phuy): tồn kho tính theo qty_kg
-- Phiếu đã ghi trước đây theo đơn vị phuy, tote (n là số đã nhập) và pallet (n số pallet, per số phuy một pallet) giữ nguyên,
-- trang web vẫn đọc ra số phuy / tote.
--
-- Migration này chỉ sửa chú thích hai cột; không đổi dòng dữ liệu nào.

comment on column public.kovanano_tx.unit is
  'Đơn vị của số lượng đã nhập ở phiếu: kg, t (tấn), L; phiếu cũ nhập theo quy cách nạp: phuy, tote, pallet. Số kg luôn ở qty_kg';
comment on column public.kovanano_tx.input is
  'Số đã nhập ở phiếu: đo mức theo bảng {mode: sheet, V, D, hCm, density} hoặc cách cũ; phiếu nạp có chọn số phuy/tote {mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}, cân thực tế ở qty_kg có thể khác n × kg; phiếu cũ theo pallet (unit = pallet): n là số pallet, per số phuy/tote một pallet';
