-- 025: bảng Đo mức có ô Chiều cao bồn, ô số đo không giới hạn — yêu cầu ngày 22/12/2026 ("chiều cao bồn có thể tự nhập được thêm
-- trong ảnh này … phần đo được mắc gì 185 thui … tui đứng từ trên cao đó xuống đến mực chất lỏng thì có thể hơn 185cm").
-- Trang web (frontend/js/forms.js): bảng đo có thêm ô Chiều cao bồn (m) — điền sẵn số đã lưu của bồn, sửa được như thể tích và
-- đường kính, số mới lưu vào bồn (ref_height_mm; bồn của mã gồm nhiều bồn: extra.parts[].H) cùng kết quả đo; phiếu ghi thêm input.H.
-- Ô chiều cao phần đo được (input.hCm) không còn bị chặn ở chiều cao bồn: đo tới hoặc sâu hơn đáy bồn thì khối lượng là 0, không
-- bao giờ ra số âm.
-- Migration này chỉ sửa chú thích hai cột cho đúng; không đổi dòng dữ liệu nào. Phiếu cũ không có input.H vẫn đọc như trước.

comment on column public.kovanano_tx.input is
  'Số đã nhập ở phiếu: đo mức theo bảng {mode: sheet, V thể tích m³, D đường kính m, H chiều cao bồn m (phiếu từ 22/12/2026; chưa có chiều cao thì không ghi), hCm số đo cm (không giới hạn; tới hoặc sâu hơn đáy bồn thì measured_kg = 0), density} hoặc cách cũ; phiếu nạp có chọn số phuy/tote {mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}, cân thực tế ở qty_kg có thể khác n × kg; phiếu cũ theo pallet (unit = pallet): n là số pallet, per số phuy/tote một pallet';

comment on column public.kovanano_tanks.ref_height_mm is
  'Chiều cao bồn (mm), từ miệng bồn tới đáy — VD bồn 2,1 m³ là 1850; 0 = chưa có (trang web lấy theo loại bồn). Nhập ở nút Sửa của bồn hoặc ngay trong bảng Đo mức (lưu cùng kết quả đo). Mã gồm nhiều bồn: chiều cao từng bồn ở extra.parts[].H';

-- Tự kiểm tra: hai chú thích đã đổi — sai thì cả lô migration bị hủy, máy chủ giữ bản cũ
do $$
declare
  tx_note text := col_description('public.kovanano_tx'::regclass,
    (select attnum from pg_attribute where attrelid = 'public.kovanano_tx'::regclass and attname = 'input'));
  h_note text := col_description('public.kovanano_tanks'::regclass,
    (select attnum from pg_attribute where attrelid = 'public.kovanano_tanks'::regclass and attname = 'ref_height_mm'));
begin
  if coalesce(tx_note, '') not like '%H chiều cao bồn m%' or coalesce(h_note, '') not like '%ngay trong bảng Đo mức%' then
    raise exception '025: chưa ghi được chú thích cột input / ref_height_mm';
  end if;
  raise notice '025: đã ghi chú thích — phiếu Đo mức có input.H (chiều cao bồn), số đo hCm không giới hạn';
end $$;
