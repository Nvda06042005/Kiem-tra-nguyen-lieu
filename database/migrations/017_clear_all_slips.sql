-- KovaNano — xóa hết phiếu đã nhập để mọi bồn về 0 (người dùng yêu cầu và xác nhận ngày 21/12/2026).
-- Xóa mọi phiếu Đo mức, Nạp, Xuất dùng, Điều chỉnh mà máy chủ đã lưu tới 16:41 ngày 21/12/2026 (giờ Việt Nam) — tính theo lúc lưu
-- (inserted_at), không theo thời gian ghi trên phiếu. Phiếu nhập sau lúc đó giữ nguyên.
--
-- Giữ nguyên: danh sách bồn, thể tích, đường kính, loại bồn, quy cách nạp, ngưỡng cảnh báo, bồn đang tắt, thông số dùng chung,
-- tài khoản và các bản sao lưu mỗi ngày.
-- Mỗi phiếu bị xóa còn nguyên một bản sao trong nhật ký kovanano_audit. Cách lấy lại: database/HUONG_DAN_SUPABASE.md, mục
-- "Lấy lại phiếu đã xóa".

do $$
declare
  cutoff constant timestamptz := '2026-12-21 16:41+07';
  last_id bigint;
  gone bigint;
  copies bigint;
begin
  -- Trang web vẫn đọc được, lần ghi mới chờ tới khi xóa xong: số đếm bên dưới không lẫn phiếu của lần ghi khác
  lock table public.kovanano_tx in exclusive mode;
  select coalesce(max(a.id), 0) into last_id from public.kovanano_audit a;

  delete from public.kovanano_tx x where x.inserted_at <= cutoff;
  get diagnostics gone = row_count;

  -- Tự kiểm tra: phiếu nào bị xóa cũng phải có bản sao trong nhật ký; thiếu thì hủy cả lô, không xóa phiếu nào
  select count(*) into copies
  from public.kovanano_audit a
  where a.id > last_id and a.table_name = 'kovanano_tx' and a.op = 'DELETE' and a.old_row is not null;
  if copies <> gone then
    raise exception 'Xóa % phiếu nhưng nhật ký chỉ có % bản sao', gone, copies;
  end if;
end $$;
