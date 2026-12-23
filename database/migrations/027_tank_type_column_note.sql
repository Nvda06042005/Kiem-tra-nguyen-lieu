-- 027: bảng Bồn chứa ghi bồn loại nào ngay dưới mã bồn — yêu cầu ngày 23/12/2026 ("Ở menu bồn chứa á để dưới bồn nào đi giống
-- dạng mà 2 bồn á. Ví dụ 125 ở dưới để bồn 14m3 á thì giờ 1 bồn cũng vậy mà không chỉ bồn có thể phuy tote").
-- Trang web (frontend/js/pages/tanks.js): dưới mã bồn là dòng nhỏ "2m3", "14m3", "Tote", "Phuy", cỡ tự nhập "10m3"; bồn của mã gồm
-- nhiều bồn ghi tên bồn của dòng đó (VD 125: dòng 20m3 và dòng 14m3); bồn pasti ghi thêm tên gọi ("P5 · 14m3"); chưa chọn loại bồn thì
-- ghi "chưa chọn loại bồn". Cùng lúc trang Lịch sử nạp và Tiêu thụ có bảng lịch sử tất cả bồn ở cuối trang — chỉ đọc phiếu đã có
-- trong kovanano_tx, không cần bảng hay cột mới.
-- Trong Supabase, view kovanano_tank_stock đã có cột size là đúng loại bồn đó (trống = chưa chọn) nhưng chưa có chú thích. Migration
-- này chỉ ghi chú thích cho cột size và cho view; không đổi dòng dữ liệu nào.

comment on column public.kovanano_tank_stock.size is
  'Loại bồn: 2m3, 6m3, 7m3, 14m3, 20m3, 35m3, 50m3, 75m3, Tote, Phuy hoặc cỡ tự nhập (VD 10m3) — giống dòng nhỏ dưới mã bồn ở bảng Bồn chứa trên trang web (bồn pasti trang web ghi thêm tên gọi, VD "P5 · 14m3"); mã gồm nhiều bồn: loại của từng bồn. Trống = chưa chọn loại bồn (trang web ghi "chưa chọn loại bồn"; chọn ở nút Sửa của bồn)';

comment on view public.kovanano_tank_stock is
  'Tồn kho hiện tại của từng bồn, số liệu như trên trang web (chỉ để xem). part: số của bồn trong mã gồm nhiều bồn; size: loại bồn (2m3, 14m3, Tote, Phuy…; trống = chưa chọn); in_use: đang dùng; diameter_m: đường kính xưởng đã nhập (trống = chưa có); height_m: chiều cao bồn từ miệng tới đáy (trống = chưa có); *_vn: giờ Việt Nam; slips: số phiếu của bồn';

-- Tự kiểm tra: hai chú thích đã ghi — sai thì cả lô migration bị hủy, máy chủ giữ bản đang chạy
do $$
declare
  size_note text := col_description('public.kovanano_tank_stock'::regclass,
    (select attnum from pg_attribute where attrelid = 'public.kovanano_tank_stock'::regclass and attname = 'size'));
  view_note text := obj_description('public.kovanano_tank_stock'::regclass, 'pg_class');
begin
  if coalesce(size_note, '') not like 'Loại bồn: 2m3%' or coalesce(view_note, '') not like '%size: loại bồn%' then
    raise exception '027: chưa ghi được chú thích cột size / view kovanano_tank_stock';
  end if;
  raise notice '027: đã ghi chú thích — cột size của kovanano_tank_stock là loại bồn (như dòng dưới mã bồn ở trang Bồn chứa)';
end $$;
