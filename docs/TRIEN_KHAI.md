# Triển khai KovaNano

| Phần | Nơi chạy | Địa chỉ | Tự cập nhật |
|---|---|---|---|
| Giao diện (`frontend/`) | Vercel | https://kova-nl.vercel.app | Mỗi lần đẩy lên nhánh `main` |
| Máy chủ API (`backend/`) | Render — dịch vụ web `kova-nl-api` | https://kova-nl-api.onrender.com | Mỗi lần đẩy lên `main` có thay đổi trong `backend/`, `database/` hoặc `render.yaml` |
| Cơ sở dữ liệu | Supabase — PostgreSQL | (chỉ máy chủ API kết nối) | Máy chủ API tự chạy migration mới khi khởi động |
| Kiểm thử | GitHub Actions — `CI` | tab **Actions** của kho GitHub | Mỗi lần đẩy mã |

Mật khẩu cơ sở dữ liệu, `DATABASE_URL`, `AUTH_SECRET_KEY`, `ADMIN_PASSWORD` chỉ đặt trên Render (hoặc file `backend/.env`
trên máy) — **không bao giờ** ghi vào mã nguồn hay đưa lên GitHub.

## Cài lần đầu (một lần)

### 1. Lấy chuỗi kết nối Supabase

1. Mở https://supabase.com/dashboard/project/zoiuwdhntcnhzhpmtrld?showConnect=true&method=session (hoặc Supabase
   Dashboard → dự án KovaNano → nút **Connect** ở trên cùng).
2. Chọn **Session pooler** (cổng 5432 — chạy được trên Render; kết nối "Direct" cần IPv6 nên Render không dùng được).
3. Chép chuỗi dạng `postgresql://postgres.zoiuwdhntcnhzhpmtrld:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`
   và thay `[YOUR-PASSWORD]` (cả dấu `[ ]`) bằng mật khẩu cơ sở dữ liệu. Mật khẩu có ký tự đặc biệt (`@ # / ?`…) cứ dán
   thẳng, máy chủ tự xử lý.
   - Quên mật khẩu: trong hộp **Connect** bấm **Reset database password** (hoặc **Database Settings → Database password**).
     Chỉ máy chủ API dùng mật khẩu này.

### 2. Tạo máy chủ API trên Render

1. Đăng nhập Render rồi mở https://render.com/deploy?repo=https://github.com/Nvda06042005/Kiem-tra-nguyen-lieu
   (hoặc Render Dashboard → **New → Blueprint** → chọn kho GitHub `Kiem-tra-nguyen-lieu`, nhánh `main`).
2. Render đọc `render.yaml` và hỏi hai giá trị:
   - `DATABASE_URL`: chuỗi ở bước 1.
   - `ADMIN_PASSWORD`: mật khẩu của tài khoản quản trị `KOVANL` (ít nhất 6 ký tự, khác tên đăng nhập), dùng luôn để đăng nhập.
     Chỉ nhập trên Render — kho GitHub công khai nên không ghi mật khẩu vào mã nguồn.
     Biến này chỉ có tác dụng khi chưa có quản trị viên nào đang hoạt động; đổi mật khẩu về sau thì làm ở trang **Tài khoản**
     (không có trên menu — mở https://kova-nl.vercel.app/#/account).
3. Bấm **Apply**. Lần build đầu mất vài phút. Khi xong, mở https://kova-nl-api.onrender.com/api/health — phải thấy
   `"database":"ok"` và `"admin_ready":true`.
   - `"database":"missing_url"`: chưa đặt `DATABASE_URL` (Environment của dịch vụ → thêm → **Save, rebuild and deploy**).
   - Log báo lỗi kết nối/mật khẩu: kiểm tra lại chuỗi ở bước 1 (đúng **Session pooler**, đúng mật khẩu, đã mã hóa ký tự đặc biệt).
4. Nếu Render đặt địa chỉ khác `kova-nl-api.onrender.com` (tên đã có người dùng), sửa cùng lúc hai chỗ rồi đẩy lên `main`:
   `PRODUCTION_API` trong `frontend/js/config.js` và `connect-src` trong `vercel.json`. CI báo lỗi nếu hai chỗ không khớp.

`AUTH_SECRET_KEY` do Render tự sinh. Đổi giá trị này thì mọi người phải đăng nhập lại (không mất dữ liệu).

### 3. Vercel

Không phải đổi gì: `vercel.json` đã chỉ thư mục `frontend/`. Mỗi lần đẩy lên `main`, Vercel tự triển khai.
Header `Content-Security-Policy` chỉ cho trang gọi tới `https://kova-nl-api.onrender.com`.

### 4. Đăng nhập lần đầu

1. Mở https://kova-nl.vercel.app → đăng nhập `KOVANL` (gõ hoa hay thường đều được) với mật khẩu đã nhập ở `ADMIN_PASSWORD`.
2. Cả xưởng dùng chung tài khoản này: báo tên đăng nhập và mật khẩu cho người cần dùng, không cần tạo tài khoản riêng.
3. Cất mật khẩu ở nơi an toàn: quên thì phải đặt lại bằng SQL (`database/HUONG_DAN_SUPABASE.md` → "Lấy lại quyền quản trị").

## Hằng ngày

- Sửa mã → commit → đẩy lên `main`: Vercel cập nhật giao diện, Render cập nhật máy chủ (và chạy migration mới nếu có).
- Xem kết quả kiểm thử ở tab **Actions** trên GitHub (`CI`); CI không đụng tới Supabase/Render/Vercel thật.
- Thêm/đổi bảng: tạo file migration mới (xem `database/HUONG_DAN_SUPABASE.md`), không sửa file đã chạy.

## Giới hạn gói miễn phí

- **Render (gói Free)**: máy chủ "ngủ" sau 15 phút không ai dùng. Trang bắt đầu kết nối ngay khi mở và tự thử lại
  trong lúc máy chủ khởi động (thường khoảng 1 phút). Mỗi workspace Render có **750 giờ chạy miễn phí mỗi tháng, dùng chung
  cho mọi dịch vụ Free** trong workspace (ví dụ `dong-a-api` của DATN). Hết giờ thì Render **tạm dừng mọi dịch vụ Free của
  workspace tới đầu tháng sau**.
- **Đánh thức trong giờ xưởng**: GitHub Actions gọi API lúc 04:00 rồi mỗi 10 phút từ 04:04 đến 23:54 hằng ngày theo
  giờ Việt Nam. Tab đã đăng nhập và đang hiển thị cũng gọi API mỗi 10 phút trong khung này. Khi người dùng quay lại
  tab, trang thử kết nối ngay nếu đang chờ máy chủ. GitHub có thể chạy
  [lịch gọi API](../.github/workflows/keep-render-awake.yml) chậm hoặc tạm tắt lịch sau 60 ngày kho công khai không có
  hoạt động. Có thể chạy thủ công tại **Actions → Đánh thức API KovaNano → Run workflow**.
- **Supabase (gói Free)**: dự án không có hoạt động trong một thời gian dài (khoảng một tuần) có thể bị tạm dừng — mở lại ở
  Supabase Dashboard. Dữ liệu không mất.

## Sao lưu

- **Máy chủ tự sao lưu mỗi ngày**: lần đầu máy chủ chạy trong ngày (giờ Việt Nam) nó chụp toàn bộ dữ liệu kho vào bảng
  `kovanano_backups` (nén gzip) và giữ 365 bản gần nhất (khoảng 1 năm). Không cần ai bấm hay tải file.
- Kiểm tra: `/api/health` có `"backup_day":"YYYY-MM-DD"` (ngày của bản sao lưu đã có; `null` trong 30 giây đầu sau khi máy
  chủ khởi động).
- Xem / tải file / khôi phục / sao lưu ngay: quản trị viên mở https://kova-nl.vercel.app/#/settings (trang này và trang
  Tài khoản không có trên menu).
- Biến môi trường (không bắt buộc): `BACKUP_CHECK_MINUTES` (mặc định 60; 0 = tắt), `BACKUP_FIRST_DELAY_SECONDS`
  (mặc định 30), `BACKUP_KEEP` (mặc định 365), `BACKUP_MAX_MB` (mặc định 250; tổng dung lượng các bản sao lưu, vượt thì bỏ
  bản cũ nhất; 0 = không giới hạn), `BACKUP_MIN_KEEP` (mặc định 30; số bản gần nhất luôn giữ dù vượt dung lượng).
- Bản sao lưu nằm cùng cơ sở dữ liệu với dữ liệu chính. Muốn có thêm bản ngoài Supabase thì thỉnh thoảng bấm "Tải file"
  ở trang `#/settings` và cất file ở nơi khác.

## Tốc độ

Máy chủ API chạy ở Singapore (`region: singapore` trong `render.yaml`), còn dự án Supabase hiện đặt ở London (`eu-west-2`).
Mỗi lượt máy chủ hỏi cơ sở dữ liệu vì vậy mất khoảng 170 ms. Mã đã gom để mỗi lần tải hay lưu chỉ tốn một lượt (xem
`docs/KIEN_TRUC.md`, mục **Tốc độ**). Muốn nhanh hơn nữa thì chuyển cơ sở dữ liệu sang một dự án Supabase ở Singapore; các
bước cũng ở mục đó.

## Khi có sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Đăng nhập báo "Máy chủ API chưa chạy…" | Chưa tạo dịch vụ `kova-nl-api` trên Render (làm bước 2), dịch vụ đang triển khai lần đầu (chờ vài phút) hoặc bị tạm dừng (hết giờ Free — xem mục trên). |
| Đăng nhập báo "Máy chủ chưa kết nối được cơ sở dữ liệu: …" | Làm theo lý do ghi sau dấu hai chấm (sai mật khẩu, dùng nhầm chuỗi Direct, Supabase tạm dừng…). Sửa `DATABASE_URL` ở **Environment** của `kova-nl-api` → **Save, rebuild and deploy**. Lý do cũng hiện ở `/api/health` (`database_problem`). |
| Trang báo "Chưa kết nối được máy chủ dữ liệu" quá 2 phút | Mở `/api/health` của máy chủ; xem **Logs** của `kova-nl-api` trên Render. Dịch vụ bị tạm dừng (hết giờ Free) thì xem mục trên. |
| Quên mật khẩu tài khoản dùng chung | Xem `database/HUONG_DAN_SUPABASE.md` → "Lấy lại quyền quản trị". |
| Lỡ xóa / khôi phục nhầm dữ liệu | Quản trị viên: trang `#/settings` → **Sao lưu tự động trên máy chủ** → "Khôi phục…" bản của ngày cần lấy lại; hoặc trang `#/account` → "Lỡ xóa nhầm? Đưa dữ liệu về lúc trước", hoặc `database/HUONG_DAN_SUPABASE.md` → "Quay dữ liệu về thời điểm trước". |
| Đổi tên miền / thêm trang web gọi API | Thêm địa chỉ vào `CORS_ORIGINS` (Environment trên Render, cách nhau dấu phẩy) và `connect-src` nếu cần. |

## Phần còn lại của bản cũ

- Trang tĩnh `kova-nl.onrender.com` (Render Static Site) giờ chỉ chuyển sang `/frontend/` và vẫn dùng được; không cần thì xóa
  dịch vụ đó trên Render.
- Tài khoản Supabase Auth của bản đăng nhập cũ không còn được dùng (tài khoản nay do máy chủ API quản lý); có thể xóa ở
  Supabase → Authentication → Users.
- Dữ liệu của các bản trước đã được xóa khi nâng cấp (migration `005_fresh_start.sql`) nhưng vẫn còn bản sao trong nhật ký
  `kovanano_audit`. Quay về thời điểm trước khi nâng cấp sẽ lấy lại dữ liệu cũ **và bỏ mọi thay đổi làm sau thời điểm đó**.

## Chạy trên máy tính

Cần Node.js 22 và PostgreSQL (bản cài trên máy, hoặc dùng luôn Supabase).

```bash
# Máy chủ API — cổng 8000
cd backend
cp .env.example .env    # sửa DATABASE_URL (PostgreSQL trên máy: thêm ?sslmode=disable) và ADMIN_PASSWORD
npm ci
npm run dev

# Giao diện — mở http://localhost:5500 (tự gọi API ở http://localhost:8000)
cd frontend
npx serve -l 5500 .     # hoặc: python -m http.server 5500
```

Kiểm thử: `cd backend && npm test` (tự dựng PostgreSQL tạm; cần `initdb`/`pg_ctl` trong PATH hoặc biến `POSTGRES_BIN`),
`cd frontend && npm test`.
