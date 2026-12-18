# Kiến trúc KovaNano

```
Trình duyệt ──HTTPS (JSON + kênh cập nhật tức thì SSE)──▶ Máy chủ API ──SQL (SSL)──▶ PostgreSQL
kova-nl.vercel.app                                         kova-nl-api.onrender.com     Supabase (Session pooler)
frontend/  (Vercel)                                        backend/  (Render, NestJS)   database/migrations/*.sql
```

- **Trình duyệt không kết nối thẳng cơ sở dữ liệu.** Mọi lần đọc/ghi đi qua máy chủ API; máy chủ kiểm tra đăng nhập,
  quyền và dữ liệu rồi mới ghi vào PostgreSQL.
- **Không lưu dữ liệu trên trình duyệt.** Trang chỉ giữ số liệu trong bộ nhớ khi đang mở; mất kết nối thì không ghi được
  (báo lỗi ngay, không lưu tạm để gửi sau). Trên máy chỉ còn token đăng nhập và vài lựa chọn riêng của máy: tên đăng nhập
  gần nhất, giao diện sáng/tối, tên người ghi phiếu gần nhất, ngày tải file sao lưu gần nhất.

## Thư mục

| Thư mục / file | Nội dung |
|---|---|
| `frontend/` | Giao diện (HTML/CSS/JavaScript thuần, không cần build). Vercel phục vụ thư mục này (`vercel.json` → `outputDirectory`). |
| `frontend/js/config.js` | Địa chỉ máy chủ API (`PRODUCTION_API`); chạy trên `localhost` thì tự dùng `http://localhost:8000`. |
| `frontend/js/api.js` | Đăng nhập, gọi API (tự thử lại khi máy chủ đang khởi động), kênh cập nhật tức thì. |
| `frontend/js/store.js` | Số liệu đang mở trên trang: đọc từ máy chủ, ghi qua máy chủ, nhận thay đổi của máy khác. |
| `frontend/js/calc.js` | Công thức thể tích bồn, tồn kho, tiêu thụ theo ngày, dự báo (chạy trên trình duyệt). |
| `frontend/js/paint-fx.js` | Hiệu ứng sơn bóng (WebGL2) cho dải sơn dọc mép dưới thanh trên; chuyển từ React Bits "Metallic Paint" (giấy phép trong `frontend/third-party/react-bits/`). Chỉ để trang trí: không có WebGL2 thì không hiện, máy vẽ bằng CPU hoặc bật giảm chuyển động thì đứng yên. |
| `frontend/js/charts.js` | Biểu đồ SVG và hình bồn: bồn đã chọn loại thì dùng hình trong `frontend/assets/tanks/` và vẽ mức chất lỏng (màu theo trạng thái, vạch chia 10%, ngưỡng) đè lên ống thủy của hình; bồn chưa chọn loại thì vẽ theo hình học. |
| `frontend/assets/tanks/` | Hình các loại bồn (WebP nền trong, cao 640 px): 2, 6, 7, 14, 20 m³, tote, phuy. Loại bồn lưu ở trường `models` (danh sách, tối đa 2 bồn cho một mã) trong cột `extra` của `kovanano_tanks`, không cần cột mới; chỉ để hiển thị, thể tích vẫn tính theo kích thước hoặc barem. |
| `frontend/js/pages/` | Từng trang: Tổng quan (chỉ số, cảnh báo, tiêu thụ; hình từng bồn chỉ ở Giám sát), Giám sát, Bồn, Nạp, Tiêu thụ, Nhật ký, Nguyên liệu, Tính bồn, Hướng dẫn, Tài khoản, Cài đặt. |
| `backend/` | Máy chủ API NestJS: `auth` (đăng nhập), `users` (tài khoản), `inventory` (dữ liệu kho), `events` (cập nhật tức thì), `database` (kết nối + migration). |
| `database/migrations/` | Các file SQL thay đổi cấu trúc cơ sở dữ liệu, máy chủ tự chạy khi khởi động. Xem `database/HUONG_DAN_SUPABASE.md`. |
| `render.yaml` | Cấu hình dịch vụ API trên Render (Blueprint). |
| `vercel.json`, `.vercelignore` | Cấu hình trang web trên Vercel (thư mục `frontend/`, header bảo mật, CSP chỉ cho gọi API KovaNano). |
| `index.html` (gốc) | Chuyển hướng sang `frontend/` cho trang tĩnh cũ `kova-nl.onrender.com`. |
| `.github/workflows/ci.yml` | Kiểm thử tự động mỗi lần đẩy mã. |

## Luồng dữ liệu

1. **Mở trang** → chưa có token thì hiện màn hình đăng nhập. `POST /api/auth/login` trả token (giữ 30 ngày), lưu trên máy.
   Tài khoản đang dùng mật khẩu tạm phải đặt mật khẩu mới trước khi vào.
2. **Tải số liệu**: `GET /api/data` trả toàn bộ nguyên liệu, bồn, giao dịch và thông số dùng chung, kèm `version`
   (số thứ tự của lần thay đổi gần nhất trong nhật ký).
3. **Theo dõi**: trang mở kênh `GET /api/events` (Server-Sent Events). Mỗi lần có máy ghi dữ liệu, máy chủ gửi sự kiện
   `change` kèm các dòng vừa đổi → mọi máy đang mở cập nhật ngay, không cần tải lại.
4. **Ghi**: trang tính sẵn thay đổi (thêm/sửa/xóa) rồi gửi `POST /api/data/apply`. Máy chủ ghi tất cả trong **một transaction**
   (lỗi một dòng thì không ghi dòng nào), ghi rõ người thực hiện, trả lại các dòng đã lưu.
5. **Sửa ngoài API** (SQL Editor, quay dữ liệu về thời điểm trước): máy chủ kiểm tra nhật ký mỗi ~15 giây; thấy thay đổi
   thì báo các máy tải lại toàn bộ (`resync`).

Hai máy cùng sửa: các thay đổi được áp theo thứ tự máy chủ nhận; một giao dịch đã lưu thì gửi lại lần nữa bị từ chối (409)
và trang tự tải lại số liệu mới nhất.

## Tài khoản và quyền

Cả xưởng dùng chung tài khoản quản trị `KOVANL`; giao diện không có trang tạo tài khoản cho nhân viên. Ai làm phiếu nào thì
ghi ở ô **Người thực hiện** của phiếu. Máy chủ vẫn hỗ trợ nhiều tài khoản với ba vai trò dưới đây (API `/api/users`, chỉ
quản trị viên gọi được) để dùng sau nếu cần.

| Vai trò | Được làm |
|---|---|
| `admin` — Quản trị viên | Mọi việc: tạo/khóa/xóa tài khoản, đặt lại mật khẩu, đổi thông số dùng chung, khôi phục file sao lưu. |
| `operator` — Vận hành | Ghi nạp / xuất dùng / đo kiểm / điều chỉnh, sửa bồn và nguyên liệu. |
| `viewer` — Chỉ xem | Xem số liệu, xuất Excel, tải file sao lưu. |

- Mật khẩu chỉ lưu bản băm bcrypt. Tài khoản đang dùng mật khẩu tạm (tạo qua API hoặc đặt lại bằng SQL) phải đặt mật khẩu riêng ở lần đăng nhập đầu.
- Sai mật khẩu 5 lần liên tiếp → tên đăng nhập đó bị chặn 15 phút (khởi động lại máy chủ thì hết chặn).
- Đổi mật khẩu, bị đặt lại mật khẩu, bị khóa, bị xóa, "Đăng xuất trên mọi thiết bị" → mọi phiên cũ mất hiệu lực ngay;
  trang đang mở của người đó tự về màn hình đăng nhập kèm lý do.
- Máy chủ kiểm tra quyền ở từng yêu cầu; việc ẩn nút trên giao diện chỉ để dễ dùng.
- Tài khoản quản trị đầu tiên do máy chủ tạo khi chưa có quản trị viên nào đang hoạt động: tên `ADMIN_USERNAME` (`KOVANL`),
  mật khẩu `ADMIN_PASSWORD` đặt trên Render, dùng luôn (không bắt đổi).

## Cơ sở dữ liệu

| Bảng / hàm | Nội dung |
|---|---|
| `kovanano_users` | Tài khoản (tên đăng nhập, họ tên, vai trò, bản băm mật khẩu). |
| `kovanano_materials` | Danh mục nguyên liệu (khối lượng riêng, thời gian chờ hàng, số ngày dự phòng). |
| `kovanano_tanks` | Bồn chứa (hình dạng, kích thước, barem, ngưỡng cảnh báo, nguyên liệu đang chứa). |
| `kovanano_tx` | Sổ giao dịch: nạp, xuất dùng, đo kiểm, điều chỉnh (người tạo ghi ở `created_by`). |
| `kovanano_settings` | Thông số tính toán dùng chung (một dòng). |
| `kovanano_audit` | Nhật ký mọi lần thêm/sửa/xóa: bản trước, bản sau, người thực hiện, thời điểm. |
| `kovanano_tank_stock` | View tồn kho hiện tại theo bồn (để xem nhanh trong SQL Editor). |
| `kovanano_rollback_to(thời điểm)` | Quay dữ liệu kho về đúng một thời điểm trước (lần quay cũng được ghi nhật ký). |
| `kovanano_schema_migrations` | Các file migration đã chạy (tên + mã kiểm tra nội dung). |

RLS bật trên mọi bảng và không có chính sách nào; vai trò `anon` / `authenticated` của Supabase không có quyền gì,
nên khóa công khai của Supabase không đọc/ghi được dữ liệu. Chỉ máy chủ API (kết nối bằng `DATABASE_URL`) truy cập.

## Vì sao như vậy

- **API riêng thay vì gọi Supabase từ trình duyệt**: quyền và kiểm tra dữ liệu nằm một chỗ (máy chủ), tài khoản do máy chủ
  tự quản lý (không cần email), đổi nhà cung cấp cơ sở dữ liệu không phải sửa giao diện.
- **Giao diện không build**: sửa file là chạy; Vercel chỉ phục vụ file tĩnh.
- **Migration tự chạy khi khởi động**: triển khai lên Render là cơ sở dữ liệu được cập nhật theo, không phải chạy SQL bằng tay.
- **Không kết nối được cơ sở dữ liệu thì máy chủ vẫn chạy**: `/api/health` (`database_problem`) và lời báo khi đăng nhập
  nói rõ lý do bằng tiếng Việt (sai mật khẩu, nhầm chuỗi Direct, Supabase tạm dừng…); lỗi mạng thì tự thử lại (30 giây,
  tăng dần tới 5 phút). Migration lỗi lúc khởi động thì dừng hẳn để Render giữ bản đang chạy.
