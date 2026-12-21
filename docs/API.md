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
| `GET /api/health` | ai cũng gọi được | `{ status, version, database: "ok" \| "missing_url" \| "starting" \| "error", database_problem, admin_ready, backup_day, commit, time }` — `database_problem`: lý do chưa kết nối được (tiếng Việt) khi `database` là `"error"`; `backup_day`: ngày (`YYYY-MM-DD`, giờ Việt Nam) của bản sao lưu tự động đã có, `null` khi máy chủ chưa kiểm tra sao lưu từ lúc khởi động |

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
| `GET /api/data/version` | mọi vai trò | `{ version }` để trang đối chiếu khi kênh cập nhật tức thì bị gián đoạn |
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
- Phiếu nạp có chọn số phuy / tote: `qty_kg` là số kg thật, `unit` là đơn vị đã nhập (`kg`, `t`, `L`) như mọi phiếu; số phuy ở `input` =
  `{ "mode": "pack", "n": 4, "type": "phuy", "kg": 200 }` (`kg`: bản chép quy cách lúc nạp). Cân thực tế có thể khác `n × kg`
  (VD `qty_kg` 780). Máy chủ lưu nguyên, không tính lại; quy cách của mã nằm ở `extra.pack` của bồn (xem `docs/KIEN_TRUC.md`,
  mục Quy cách nạp). Phiếu cũ có thể có `unit` = `phuy`, `tote` hoặc `pallet`.
- `settings` chỉ quản trị viên được đổi. Tối đa 200.000 dòng một lần (khôi phục file sao lưu).
- `rows` / `deleted` trả về các dòng đúng như đã lưu, để trang cập nhật ngay.

## Sao lưu tự động — `/api/backups` (chỉ quản trị viên)

Máy chủ tự sao lưu toàn bộ dữ liệu kho mỗi ngày (giờ Việt Nam) và giữ `BACKUP_KEEP` bản gần nhất (mặc định 365 ≈ 1 năm);
tổng dung lượng vượt `BACKUP_MAX_MB` (mặc định 250) thì bỏ bớt bản cũ nhất, luôn giữ ít nhất `BACKUP_MIN_KEEP` (30) bản.

| Lệnh | Trả về |
|---|---|
| `GET /api/backups` | `{ backups: [ { day, created_at, version, materials, tanks, tx, size_bytes, stored_bytes } ], keep, max_mb, min_keep }` — mới nhất trước; `size_bytes` / `stored_bytes`: trước / sau khi nén; `max_mb` = 0: không giới hạn dung lượng |
| `POST /api/backups` | 201 `{ backup }` — sao lưu ngay dữ liệu hiện tại, thay bản của hôm nay |
| `GET /api/backups/:day` | Nội dung bản sao lưu ngày `day` (`YYYY-MM-DD`): `{ app: "KovaNano-TMS", kind: "server-backup", day, createdAt, version, settings, materials, tanks, tx }` — dòng dữ liệu giống `GET /api/data`. Ngày sai dạng → 400; không có bản sao lưu → 404 |

Khôi phục: trang chuyển nội dung này thành file sao lưu của trang rồi ghi bằng `POST /api/data/apply` như khi khôi phục từ
file.

## Cập nhật tức thì — `GET /api/events`

Server-Sent Events (`text/event-stream`), cần header `Authorization` (trang dùng `fetch` để đọc luồng).

| Sự kiện | Dữ liệu | Khi nào |
|---|---|---|
| `hello` | `{ version, user }` | Vừa kết nối — `version` khác bản đang có thì trang tải lại toàn bộ |
| `change` | `{ version, by: { id, name }, rows: { materials, tanks, tx }, deleted: { … }, settings? }` | Có người ghi qua API |
| `resync` | `{ version }` | Thay đổi quá lớn (trên 400 dòng) hoặc sửa ngoài API (SQL Editor, quay dữ liệu) — trang tải lại toàn bộ |
| `bye` | `{ reason }` | Tài khoản bị khóa/xóa, mật khẩu bị đổi/đặt lại, đăng xuất mọi nơi |

Dòng `: ping` gửi mỗi 20 giây để giữ kết nối qua proxy.
