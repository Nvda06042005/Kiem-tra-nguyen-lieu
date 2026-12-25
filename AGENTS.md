# Ghi chú cho người sửa mã / tác tử AI

- **Cấu trúc**: `frontend/` (HTML/CSS/JavaScript thuần, không build) · `backend/` (NestJS) · `database/migrations/` (SQL) ·
  `docs/` (kiến trúc, triển khai, API). Đọc `docs/KIEN_TRUC.md` trước khi sửa lớn.
- **Dữ liệu chỉ lưu qua máy chủ API vào PostgreSQL** (quyết định 16/12/2026). Không thêm lưu dữ liệu kho trên trình duyệt
  (IndexedDB/localStorage), không thêm dữ liệu mẫu, không gọi Supabase thẳng từ trình duyệt.
- Chữ trên giao diện, thông báo lỗi của API và tài liệu viết **tiếng Việt có dấu**.
- **Cơ sở dữ liệu**: chỉ thêm file migration mới (`cd backend && npm run build && npm run migrate -- new ten_thay_doi`),
  không sửa/xóa file đã chạy. Bảng mới bật RLS, không tạo chính sách; dữ liệu kho thì gắn trigger nhật ký.
- **Đường kính bồn** do xưởng tự nhập (quyết định 21/12/2026): chưa nhập thì để trống, ghi “chưa có dữ liệu” (`extra.noD`); không tự tính,
  tự điền hay gợi ý số. Riêng bồn 2,1 m³ (loại 2m3) xưởng đã cho đường kính 1,274 m, cao 1,85 m (22/12/2026, migration 021): mọi bồn loại
  này dùng số đó (`TANK_MODELS['2m3'].d`, chọn hình 2m3 thì điền sẵn). Bảng Đo mức (22/12/2026, migration 025): chiều cao bồn có ô riêng,
  sửa được ngay trong bảng (lưu vào bồn); ô số đo h **không giới hạn** — tới hoặc sâu hơn đáy bồn thì 0 kg; đừng thêm lại giới hạn.
  **Cách tính bảng Đo mức xưởng chốt** (22/12/2026, migration 026 tính lại phiếu cũ): phần còn lại = chiều cao bồn − h (h đo từ miệng
  bồn xuống mặt chất lỏng); khối lượng = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng (`sheetMass`). Không quay lại công thức Excel
  cũ V × tỉ trọng − 3,14 × r × r × h × tỉ trọng hay đáy côn; V chỉ để tính %. Phiếu đo **luôn tính theo đường kính, chiều cao đang lưu
  ở bồn** (23/12/2026, migration 028 tính lại một lần): sửa đường kính / chiều cao bồn thì phiếu Đo mức đã ghi của bồn đó tính lại trong
  cùng lần lưu (`sheetRecalc` trong `store.putTank`); số đo h và tỉ trọng của phiếu giữ nguyên.
- **Bao jumbo** (25/12/2026, migration 029): loại bồn Jumbo (`TANK_MODELS.jumbo`) và quy cách bao jumbo (`PACK_TYPES.jumbo`)
  **không có số có sẵn** — sức chứa và kg mỗi bao do xưởng tự nhập, đừng thêm số mặc định. Bồn Jumbo (`C.bagTank`) đo mức bằng đếm bao:
  số bao nguyên × kg mỗi bao + kg bao dở (`C.bagMass`, `input.mode = 'bags'`), không dùng bảng Đo mức.
- **Quyền** kiểm tra ở máy chủ (`@Roles` trong controller); ẩn nút trên giao diện chỉ để dễ dùng.
- Đổi địa chỉ API: sửa cùng lúc `PRODUCTION_API` trong `frontend/js/config.js` và `connect-src` trong `vercel.json`.
- **Bí mật** (`DATABASE_URL`, mật khẩu cơ sở dữ liệu, `AUTH_SECRET_KEY`, `ADMIN_PASSWORD`, khóa `service_role`) không bao giờ
  vào mã nguồn hay commit; chỉ đặt trên Render hoặc `backend/.env` (đã bị `.gitignore` bỏ qua).
- Không chạy `kovanano_rollback_to`, lệnh xóa hay sửa dữ liệu trên cơ sở dữ liệu thật khi chưa được yêu cầu rõ ràng.
- Trước khi đẩy lên `main`: `cd backend && npm run build && npm test` và `cd frontend && npm test` (CI chạy lại cả hai).
