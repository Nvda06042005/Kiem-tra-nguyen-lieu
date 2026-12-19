-- KovaNano — đổi tên hiển thị của tài khoản quản trị dùng chung từ "Quản trị viên" thành "CR" theo yêu cầu của xưởng
-- (20/12/2026). Tên này hiện ở ô người đăng nhập (góc trái thanh trên cùng, đầu menu trên điện thoại).
-- Chỉ đổi tài khoản quản trị còn mang tên mặc định "Quản trị viên"; tài khoản đã tự đặt tên khác giữ nguyên.
-- Đổi lại tên khác: trang #/account → "Tên hiển thị" → Lưu tên. Không đổi tên đăng nhập, mật khẩu hay quyền.
-- Bảng tài khoản không có trigger nhật ký (không phải dữ liệu kho) nên không làm phiên bản dữ liệu kho đổi.

update public.kovanano_users
   set full_name = 'CR', updated_at = now()
 where role = 'admin' and full_name = 'Quản trị viên';
