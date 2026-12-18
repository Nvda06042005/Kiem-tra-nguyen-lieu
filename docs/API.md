# API máy chủ KovaNano

Địa chỉ: `https://kova-nl-api.onrender.com` (trên máy: `http://localhost:8000`). Mọi đường dẫn bắt đầu bằng `/api`.
Dữ liệu gửi/nhận là JSON (UTF-8). Lỗi trả dạng `{ "detail": "Lý do bằng tiếng Việt" }` (có thể kèm `code`).

Đăng nhập xong, gửi token ở header `Authorization: Bearer <token>`. Token giữ 30 ngày (`TOKEN_TTL_HOURS`) và mất hiệu lực
ngay khi người đó đổi mật khẩu, bị đặt lại mật khẩu, bị khóa/xóa hoặc chọn đăng xuất mọi nơi. Sửa thẳng bảng
`kovanano_users` bằng SQL thì có hiệu lực sau tối đa 30 giây, vì máy chủ nhớ kết quả kiểm tra phiên trong 30 giây.

| Mã | Nghĩa |
|---|---|
| 400 / 422 | Dữ liệu gửi lên không hợp lệ (`detail` nói rõ chỗ sai) |
| 401 | Chưa đăng nhập, token hết hạn hoặc đã mất hiệu lực, sai tên đăng nhập/mật khẩu |
| 403 | Không đủ quyền; `code: "password_change_required"` = phải đổi mật khẩu tạm trước |
| 409 | Trùng (tên đăng nhập đã có, giao dịch đã được lưu) |
| 429 | Sai mật khẩu quá 5 lần — chờ 15 phút |
| 503 | Máy chủ chưa kết nối được cơ sở dữ liệu |

## Chung

| Lệnh | Quyền | Trả về |
|---|---|---|
| `GET /api/health` | ai cũng gọi được | `{ status, version, database: "ok" \| "missing_url" \| "starting" \| "error", database_problem, admin_ready, commit, time }` — `database_problem`: lý do chưa kết nối được (tiếng Việt) khi `database` là `"error"` |

## Đăng nhập — `/api/auth`

| Lệnh | Gửi | Trả về |
|---|---|---|
| `POST /api/auth/login` | `{ username, password }` | `{ token, user }` |
| `GET /api/auth/me` | — | `{ user }` |
| `PATCH /api/auth/me` | `{ full_name }` | `{ user }` |
| `POST /api/auth/change-password` | `{ current_password, new_password }` | `{ token, user }` — token mới, các phiên khác bị đăng xuất |
| `POST /api/auth/logout-all` | — | 204 — mọi phiên (kể cả phiên này) mất hiệu lực |

`user` = `{ id, username, full_name, role: "admin" | "operator" | "viewer", must_change_password, is_active, created_at,
updated_at, last_login_at }`. Khi `must_change_password` là `true`, mọi lệnh khác ngoài `me`, `change-password`,
`logout-all` trả 403 `password_change_required`.

## Tài khoản — `/api/users` (chỉ quản trị viên)

Giao diện không dùng nhóm lệnh này (cả xưởng dùng chung một tài khoản); giữ lại để tạo thêm tài khoản khi cần.

| Lệnh | Gửi | Trả về |
|---|---|---|
| `GET /api/users` | — | `{ users: [user…] }` |
| `POST /api/users` | `{ username, full_name, role, password, must_change_password? }` | 201 `{ user }` |
| `PATCH /api/users/:id` | `{ full_name?, role?, is_active? }` | `{ user }` |
| `POST /api/users/:id/password` | `{ password, must_change_password? }` | `{ user }` |
| `DELETE /api/users/:id` | — | 204 |

Tên đăng nhập: 3–40 ký tự `a-z 0-9 . _ -` (đăng nhập gõ hoa hay thường đều được). Mật khẩu: ít nhất 6 ký tự, khác tên
đăng nhập, tối đa 72 byte.
Không tự hạ quyền, tự khóa hay tự xóa tài khoản đang dùng; luôn phải còn ít nhất một quản trị viên đang hoạt động.

## Dữ liệu kho — `/api/data`

| Lệnh | Quyền | Trả về |
|---|---|---|
| `GET /api/data` | mọi vai trò | `{ version, settings, materials: [...], tanks: [...], tx: [...] }` |
| `POST /api/data/apply` | quản trị viên, vận hành | `{ version, by: { id, name }, rows, deleted, settings }` |

Dòng dữ liệu dùng tên cột của cơ sở dữ liệu (`snake_case`); danh sách cột được ghi nằm ở `backend/src/inventory/tables.ts`.
Cột do máy chủ ghi (`updated_at`, `updated_by`, `inserted_at`, `created_by`) chỉ có khi đọc.

Gửi lên `apply` (mục nào không đổi thì bỏ):

```json
{
  "materials": { "insert": [], "update": [], "delete": ["id…"] },
  "tanks":     { "insert": [], "update": [], "delete": ["id…"] },
  "tx":        { "insert": [ { "id": "…", "tank_id": "t101", "type": "usage", "ts": "2026-12-16T08:00:00+07:00", "qty_kg": 120 } ] },
  "settings":  { "plantName": "Xưởng 1", "avgWindowDays": 14 }
}
```

- Ghi tất cả trong một transaction: lỗi một dòng thì không ghi dòng nào.
- Thứ tự: xóa (giao dịch → bồn, kèm giao dịch của bồn → nguyên liệu, bồn đang dùng nguyên liệu đó được bỏ liên kết) rồi ghi.
- `tx.insert` gửi lại mã giao dịch đã có → 409 (chống ghi trùng khi bấm hai lần hoặc gửi lại sau lỗi mạng).
- `settings` chỉ quản trị viên được đổi. Tối đa 200.000 dòng một lần (khôi phục file sao lưu).
- `rows` / `deleted` trả về các dòng đúng như đã lưu, để trang cập nhật ngay.

## Cập nhật tức thì — `GET /api/events`

Server-Sent Events (`text/event-stream`), cần header `Authorization` (trang dùng `fetch` để đọc luồng).

| Sự kiện | Dữ liệu | Khi nào |
|---|---|---|
| `hello` | `{ version, user }` | Vừa kết nối — `version` khác bản đang có thì trang tải lại toàn bộ |
| `change` | `{ version, by: { id, name }, rows: { materials, tanks, tx }, deleted: { … }, settings? }` | Có người ghi qua API |
| `resync` | `{ version }` | Thay đổi quá lớn (trên 400 dòng) hoặc sửa ngoài API (SQL Editor, quay dữ liệu) — trang tải lại toàn bộ |
| `bye` | `{ reason }` | Tài khoản bị khóa/xóa, mật khẩu bị đổi/đặt lại, đăng xuất mọi nơi |

Dòng `: ping` gửi mỗi 20 giây để giữ kết nối qua proxy.
