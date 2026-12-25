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
  gần nhất, giao diện sáng/tối.

## Thư mục

| Thư mục / file | Nội dung |
|---|---|
| `frontend/` | Giao diện (HTML/CSS/JavaScript thuần, không cần build). Vercel phục vụ thư mục này (`vercel.json` → `outputDirectory`). |
| `frontend/js/config.js` | Địa chỉ máy chủ API (`PRODUCTION_API`); chạy trên `localhost` thì tự dùng `http://localhost:8000`. |
| `frontend/js/api.js` | Đăng nhập, gọi API (tự thử lại khi máy chủ đang khởi động), kênh cập nhật tức thì. |
| `frontend/js/store.js` | Số liệu đang mở trên trang: đọc từ máy chủ, ghi qua máy chủ, nhận thay đổi của máy khác. Tách mã gồm nhiều bồn thành từng bồn riêng cho mọi trang (`tanksSorted`, `txAll`), thêm / xóa một bồn trong mã (`addTank`, `deleteTank`; xem mục **Một mã gồm nhiều bồn**). |
| `frontend/js/calc.js` | Công thức thể tích bồn, tồn kho, tiêu thụ theo ngày và theo kỳ (`periodSummary`), nhóm giám sát (`tankGroup`), loại bồn (`tankKind`), bồn đang dùng hay không (`tankActive`), cỡ bồn (`modelInfo`, `modelForVolume`), chiều cao bồn (`tankHeight`), các bồn của một mã (`tankUnits`, `addUnit`, `withUnit`, `removeUnit`, `txSplitter`), ngưỡng cảnh báo (`alertOf`), quy cách nạp (`packNorm`, `packOf`, `txPack`, `packFit`, `packWord`), bồn Jumbo đếm bao (`bagTank`, `bagMass`, `txBags`), ngày giờ theo giờ Việt Nam (`vnParts`, `vnMs`, `localKey`) — chạy trên trình duyệt. |
| `frontend/js/paint-fx.js` | Hiệu ứng sơn bóng (WebGL2) cho dải sơn dọc mép dưới thanh trên; chuyển từ React Bits "Metallic Paint" (giấy phép trong `frontend/third-party/react-bits/`). Chỉ để trang trí: ánh sơn chạy khoảng 2,6 giây khi mở trang và một lúc khi rê chuột qua thanh trên, rồi chậm dần và đứng yên (không vẽ khung hình nào khi đứng yên). Không có WebGL2 thì không hiện; máy vẽ bằng CPU hoặc bật giảm chuyển động thì luôn đứng yên. |
| `frontend/js/charts.js` | Biểu đồ SVG và hình bồn: bồn đã chọn loại thì dùng hình trong `frontend/assets/tanks/` và vẽ mức chất lỏng (màu theo trạng thái, vạch chia 10%, ngưỡng) đè lên ống thủy của hình; bồn chưa chọn loại thì vẽ theo hình học. Bồn to vẽ to, bồn nhỏ vẽ nhỏ theo thể tích (`C.pictureRatio`: chiều cao hình từ 0,37 ở phuy tới 1 ở bồn 75 m³, chia bậc cho dễ phân biệt chứ không theo tỷ lệ thật), các hình đứng trên cùng một mặt sàn; Màn hình giám sát dùng đủ bậc, nơi xem từng bồn dùng 70% độ chênh. Vạch ngưỡng: mức nạp tối đa, "Báo dưới …" (khi bật cảnh báo theo kg / tấn) và "Gần hết 5%". Bồn không dùng: hình mờ, dấu ✕ đỏ đè giữa (`offMark`), không vẽ vạch ngưỡng. Mã gồm nhiều bồn: mỗi bồn một hình, một mức riêng. |
| `frontend/assets/tanks/` | Hình các loại bồn (WebP nền trong, cao 640 px): 2, 6, 7, 14, 20, 35, 50, 75 m³, tote, phuy, jumbo (bao jumbo — hình tự vẽ, có ảnh thật thì thay file `jumbo.webp`), và 7 hình để trống chữ số (`…-trong.webp`) cho cỡ tự nhập và cho lúc hình vẽ nhỏ, số có sẵn trong ảnh bị mờ (khi đó số m³ được in lại bằng chữ). Loại bồn lưu ở trường `models` trong cột `extra` của `kovanano_tanks`, không cần cột mới; tên hiện trên trang đúng như mã trong cơ sở dữ liệu (2m3, 6m3, 7m3, 14m3, 20m3, 35m3, 50m3, 75m3, Tote, Phuy, Jumbo — `TANK_MODELS` trong `calc.js`, kèm thể tích `m3`, chiều cao `h` và tên file hình; Jumbo có `m3` = 0: không có số sẵn, xưởng tự gõ sức chứa, `pic` chỉ là cỡ hình; bồn 2m3 thật là 2,1 m³, 7m3 là 7,2 m³, số in trên hình vẫn theo tên loại). Cỡ khác thì mã là số m³ (`10m3`, `2.5m3`): `charts.js` lấy hình trống của cỡ gần nhất rồi in số m³ lên thân bồn. Thể tích vẫn tính theo kích thước bồn; chọn hình ở form bồn chỉ điền sẵn V và chiều cao. Bồn có sẵn chưa ai nhập kích thước thì thể tích lấy theo loại (migration 012); đường kính chưa ai nhập thì `extra.noD = true` (migration 019 đánh dấu mọi bồn như vậy), D chỉ là số tạm để ra đúng dung tích, không hiển thị. |
| `frontend/assets/report-logo.png` | Logo KOVA + chữ KovaNanoPro (PNG 560×112, nền trong) đặt ở góc trên mọi file Excel báo cáo. |
| `frontend/js/pages/` | Từng trang: Tổng quan (chọn kỳ từ ngày – đến ngày; khối “Tổng tồn kho trong kỳ” = phép tính Tồn đầu kỳ + Nạp vào − Xuất dùng ± Đo mức, điều chỉnh = Tồn cuối kỳ, cùng chữ và số với phần đầu file Excel; bảng mọi bồn), Giám sát (mở ra là Giám sát tổng, lọc theo nhóm chất lỏng / chất rắn / pasti và theo loại lỏng / bột / tote / phuy / jumbo), Bồn (lọc từng cột như Excel; dưới mã bồn là dòng loại bồn — 2m3, 14m3, Tote, Phuy…, mã gồm nhiều bồn thì tên bồn của dòng đó; trang chi tiết của mã gồm nhiều bồn xếp mỗi hàng hai bồn, mỗi bồn một cột), Lịch sử nạp, Tiêu thụ và Quy cách nạp (chọn bồn trước bằng hàng nút, `#/refills?tank=…`, `#/consumption?tank=…`, `#/packs?tank=…`; cuối trang Lịch sử nạp và Tiêu thụ là bảng lịch sử tất cả bồn — mọi lần nạp / mọi phiếu xuất dùng, khoảng ngày, sắp xếp, Excel riêng, có cả khi chưa chọn bồn), Nhật ký (bấm tên cột để sắp xếp), Hướng dẫn (menu "Trợ giúp"; `#/guide?sec=g-pack` mở thẳng một mục), Tài khoản, Cài đặt. Trang Nguyên liệu và trang Tính bồn đã bỏ (xưởng không theo dõi tên nguyên liệu; bảng `kovanano_materials` chỉ giữ dữ liệu cũ; tính khối lượng dùng phiếu Đo mức). Tài khoản (`#/account`) và Cài đặt & sao lưu (`#/settings`) không có trên menu — máy chủ tự sao lưu; khi cần thì mở bằng địa chỉ. |
| `frontend/js/forms.js` | Các hộp thoại nhập liệu. "Đo mức" của bồn trụ đứng là bảng đo giống bảng Excel của xưởng (xem mục **Đo mức bồn**), của bồn Jumbo là đếm bao (mục **Đếm bao jumbo**), kèm nút gạt đặt ngưỡng cảnh báo. Một form bồn (`openTank`) cho cả thêm mã mới, thêm bồn vào mã đã có, sửa một bồn: mã bồn, nhóm giám sát, loại (lỏng / bột / tote / phuy / jumbo), “Hình dạng bồn” chọn bằng hình (2m3 … Phuy → tự điền thể tích V và chiều cao theo loại, sửa được; Jumbo và “Cỡ khác” → gõ số m³; Jumbo ẩn ô đường kính, chiều cao). Gõ V là số tròn khác cỡ đang chọn thì bồn đổi sang cỡ đó (7m3 → 10 = 10m3), số lẻ lệch không quá 15% thì giữ cỡ (`modelForVolume`). Đường kính và chiều cao để trống được: ô trống ghi “chưa có dữ liệu”. **Đường kính do xưởng tự nhập** (quyết định 21/12/2026): không tự tính từ V và chiều cao, không tự điền, không gợi ý số. Chưa có đường kính (`noD`) mà biết chiều cao thì mức trong bồn chia đều theo thể tích; trống cả hai thì chỉ có dung tích và %, chưa có chiều cao mức. Không còn ô chọn hình dạng: bồn mới luôn là trụ đứng; bồn đã có hình dạng khác (nằm ngang, hộp, bảng hiệu chuẩn) giữ nguyên qua ô ẩn `shape` và vẫn hiện đúng các ô kích thước của nó; kích thước dạng bảng như Đo mức (trụ đứng: V m³, đường kính m, chiều cao m), ngưỡng cảnh báo (chỉ nhập kg, hiện % thể tích ngay dưới ô). `deleteTank`: hỏi lại rồi xóa một bồn cùng giao dịch của bồn đó. Phiếu Điều chỉnh: chọn *Tăng tồn* / *Giảm tồn* (bắt buộc, gõ dấu − trước số cũng tự chọn Giảm), ô số lượng luôn dương; lưu `qty_kg` có dấu như trước. `openAlert` / `alertOff`: hộp thoại ngưỡng cảnh báo và tắt nhanh cho nút gạt ở cột “Cảnh báo” của bảng Bồn chứa. `setUse`: bật / tắt dùng một bồn ngay (nút gạt `KN.ui.useSwitch`, bấm ở trang nào cũng qua `data-action="tank-use"` trong `app.js`). `openPack`: hộp thoại **Quy cách nạp**, mở từ trang Quy cách nạp (`data-action="tank-pack"` trong `app.js`) hoặc từ phiếu Nạp; form bồn không có mục quy cách. Phiếu Nạp của mã đã khai báo có ô Số phuy / Số tote / Số bao jumbo cạnh ô số kg, xem mục **Quy cách nạp**. |
| `frontend/js/xlsx.js` | Ghi file .xlsx không cần thư viện (ZIP lưu không nén + Office Open XML). Mọi nút “Xuất Excel” gọi `KN.ui.exportXlsx(tên file, phần đầu, sheet)` → **báo cáo chuẩn**: logo + dòng nhận diện, phần đầu văn bản (đơn vị bên trái; Quốc hiệu – Tiêu ngữ – ngày lập bên phải), TÊN BÁO CÁO, các dòng “nhãn: giá trị”, “I. TÊN PHẦN”, bảng có cột STT (cùng các cột, bộ lọc và thứ tự như bảng trên web), dòng tổng, chỗ ký; A4 ngang vừa một trang chiều ngang, lặp dòng tiêu đề bảng khi in, chân trang “Báo cáo xuất từ KovaNanoPro · ngày giờ | Trang x/y”. Số giữ dạng số (định dạng #,##0.0; cột có dấu +/−; cột %), ngày giờ là ngày giờ Excel theo giờ Việt Nam. |
| `backend/` | Máy chủ API NestJS: `auth` (đăng nhập), `users` (tài khoản), `inventory` (dữ liệu kho), `events` (cập nhật tức thì), `backup` (sao lưu tự động mỗi ngày), `database` (kết nối + migration). |
| `database/migrations/` | Các file SQL thay đổi cấu trúc cơ sở dữ liệu, máy chủ tự chạy khi khởi động. Xem `database/HUONG_DAN_SUPABASE.md`. |
| `render.yaml` | Cấu hình dịch vụ API trên Render (Blueprint). |
| `vercel.json`, `.vercelignore` | Cấu hình trang web trên Vercel (thư mục `frontend/`, header bảo mật, CSP chỉ cho gọi API KovaNano). |
| `index.html` (gốc) | Chuyển hướng sang `frontend/` cho trang tĩnh cũ `kova-nl.onrender.com`. |
| `.github/workflows/ci.yml` | Kiểm thử tự động mỗi lần đẩy mã. |

## Luồng dữ liệu

1. **Mở trang** → chưa có token thì hiện màn hình đăng nhập. `POST /api/auth/login` trả token (giữ 30 ngày), lưu trên máy.
   Tài khoản đang dùng mật khẩu tạm phải đặt mật khẩu mới trước khi vào.
2. **Tải số liệu**: `GET /api/data` trả toàn bộ bồn, giao dịch, nguyên liệu (dữ liệu cũ) và thông số dùng chung, kèm `version`
   (số thứ tự của lần thay đổi gần nhất trong nhật ký).
3. **Theo dõi**: trang mở kênh `GET /api/events` (Server-Sent Events). Mỗi lần có máy ghi dữ liệu, máy chủ gửi sự kiện
   `change` kèm các dòng vừa đổi → mọi máy đang mở cập nhật ngay, không cần tải lại. Khi kênh gián đoạn, tab đang hiển thị
   kiểm tra `GET /api/data/version` mỗi 15 giây và tự tải bù nếu số liệu đã đổi.
4. **Ghi**: trang tính sẵn thay đổi (thêm/sửa/xóa) rồi gửi `POST /api/data/apply`. Máy chủ ghi tất cả trong **một transaction**
   (lỗi một dòng thì không ghi dòng nào), ghi rõ người thực hiện, trả lại các dòng đã lưu. Cả transaction gửi tới cơ sở dữ
   liệu trong một lượt (xem mục Tốc độ).
5. **Sửa ngoài API** (SQL Editor, quay dữ liệu về thời điểm trước): máy chủ kiểm tra nhật ký mỗi ~15 giây; thấy thay đổi
   thì báo các máy tải lại toàn bộ (`resync`). Nếu API lưu trong lúc đã có thay đổi ngoài API chưa báo, máy chủ gửi
   `resync` ngay sau lần lưu để các máy nhận đủ cả hai thay đổi.

Hai máy cùng sửa: các thay đổi được áp theo thứ tự máy chủ nhận; một giao dịch đã lưu thì gửi lại lần nữa bị từ chối (409)
và trang tự tải lại số liệu mới nhất.

## Đo mức bồn (bảng đo như Excel của xưởng)

Bồn trụ đứng đo bằng bảng giống bảng Excel của xưởng ("KHỐI LƯỢNG TRONG BỒN" trên trang). Cách tính xưởng chốt ngày 22/12/2026
("từ trên cao đo xuống đụng mặt chất lỏng là 180 cm mà bồn cao tổng là 2,1 m thì phần còn trống là 180 cm, còn lại bao nhiêu"):

```
Phần còn lại (cm) = Chiều cao bồn × 100 − h
Khối lượng (tấn)  = 3,14 × r × r × (Phần còn lại ÷ 100) × d
```

| Ô | Ý nghĩa | Đơn vị |
|---|---|---|
| V (B3) | Thể tích bồn — điền sẵn theo cấu hình bồn; không dùng để tính khối lượng, chỉ để ra % thể tích bồn | m³ |
| Đường kính (B4), r = đường kính ÷ 2 (B5) | Điền sẵn số đã lưu của bồn; bồn chưa có đường kính thì để trống, người đo tự nhập | m |
| Chiều cao bồn | Từ miệng bồn tới đáy — điền sẵn số đã lưu của bồn; chưa có thì để trống, phải nhập mới tính được | m |
| h (B6, ô xanh) | Chiều cao phần đo được: từ miệng bồn xuống mặt chất lỏng (phần trống), không giới hạn | cm |
| Phần còn lại | Chiều cao bồn × 100 − h; 0 khi h bằng hoặc lớn hơn chiều cao bồn | cm |
| d (B7, ô xanh) | Tỉ trọng — điền sẵn theo lần đo bảng gần nhất của bồn | g/cm³ (= tấn/m³ = kg/L) |
| Kết quả (B8, ô vàng) | Khối lượng trong bồn (m³ × g/cm³ là **tấn**) | tấn |

- Dùng đúng hằng số 3,14 (`SHEET_PI`, hàm `sheetMass` trong `calc.js`). Ví dụ: bồn cao 2,1 m, đường kính 1,274 m, h 180 cm, tỉ trọng 1
  → còn 30 cm → 3,14 × 0,637 × 0,637 × 0,30 × 1 = 0,38 tấn (382,2 kg); bồn 2,1 m³ (đường kính 1,274 m, cao 1,85 m) đo 100 cm → còn
  85 cm → 1,08 tấn.
- Giao dịch lưu `measured_kg` = tấn × 1000, `density` = d, `volume_l` = 3,14·r²·(phần còn lại ÷ 100) × 1000, `height_mm` = phần còn
  lại × 10 (mức tính từ đáy) và các ô của bảng trong cột `input` (`mode: 'sheet'`, `V`, `D`, `H`, `hCm`, `density`).
- **Chiều cao bồn** (cột `ref_height_mm`, bồn của mã gồm nhiều bồn: `extra.parts[].H`; chưa có thì theo loại bồn, `C.tankHeight`): ô
  riêng trong bảng đo, điền sẵn số đã lưu, sửa được như V và đường kính, bắt buộc (bồn chưa có chiều cao thì nhập vào, số mới lưu vào
  bồn). **Ô h không giới hạn** (yêu cầu ngày 22/12/2026: xưởng đo từ trên xuống tới mặt chất lỏng, có lúc sâu hơn chiều cao bồn): h bằng
  hoặc lớn hơn chiều cao bồn → tính tới đáy bồn, đúng 0 kg, phiếu ghi rõ và nhắc sửa ô Chiều cao bồn nếu bồn cao hơn — không bao giờ ra
  số âm. Mức hiện tại của bồn tính từ đáy lên: thể tích ÷ (3,14·r²) (`C.geometry`), nên ngay sau lần đo luôn bằng chiều cao bồn − h;
  chưa có đường kính thì chia đều theo thể tích.
- **Bỏ công thức Excel cũ và đáy côn** (22/12/2026, migration 026): công thức cũ `V × d − 3,14·r²·(h ÷ 100)·d` (thêm đáy côn cho bồn
  sâu hơn thân trụ chứa V, từ 3667f51) chỉ đúng khi V bằng 3,14·r²·chiều cao bồn; xưởng chốt tính theo phần còn lại. Bồn 2,1 m³ đường
  kính 1,274 m cao 1,85 m chứa tới 2,357 m³ khi đầy tới miệng (hơn V) nên mỗi số đo ra nhiều hơn công thức cũ 0,257 m³ × d, đo trống
  dưới 20,18 cm ra trên 100% (`geo.fullL`: phiếu đo được lưu tới mức đầy miệng bồn; phiếu nạp vẫn chặn ở dung tích V). Mọi phiếu đo
  bằng bảng ghi trước đó được tính lại theo cách mới (migration 026, xưởng chọn "Tính lại phiếu cũ"; chiều cao bồn theo `input.H` của
  phiếu, chưa có thì theo bồn); phiếu của bồn chưa có chiều cao giữ số cũ.
- Sửa V, đường kính hoặc chiều cao bồn trong bảng thì trang hỏi lưu luôn vào cấu hình bồn (mặc định có): giữ kiểu đáy, tính lại
  chiều cao thân để dung tích đúng bằng V (`fitVcyl`); chiều cao bồn ghi vào `ref_height_mm` (bồn của mã gồm nhiều bồn:
  `extra.parts[].H`). Kích thước bồn và kết quả đo được ghi trong **một** lần gửi (`store.addMeasure`).
- **Phiếu đo luôn tính theo số đang lưu ở bồn** (23/12/2026, xưởng nhập đủ đường kính, chiều cao rồi yêu cầu “cập nhật công thức lại”):
  `store.putTank` so đường kính, chiều cao bảng đo dùng cho từng bồn trước / sau khi lưu (`C.sheetDims`: D làm tròn 4 chữ số lẻ, H 3 chữ
  số lẻ như các ô của bảng); bồn nào đổi và đủ cả hai số thì các phiếu Đo mức bằng bảng của bồn đó được tính lại (`C.sheetRecalc` →
  `C.sheetRedo`: giữ hCm, tỉ trọng, V; ghi lại `measured_kg`, `volume_l`, `height_mm` và `input.D`, `input.H`) và gửi cùng lần lưu bồn
  (nút Sửa, hoặc phiếu Đo mức có lưu kích thước). Trước khi lưu, nút Sửa và ô “Lưu … vào cấu hình bồn” của phiếu báo số phiếu sẽ tính
  lại; sau khi lưu, thông báo ghi số phiếu đã tính lại (`store.lastRecalc()`). Migration 028 tính lại một lần mọi phiếu đã ghi theo
  `diameter_m`, `height_m` của view `kovanano_tank_stock` (số trong phiếu lệch không quá 0,5 mm thì giữ). Trang Hướng dẫn: bảng “Kích
  thước bồn của xưởng” lấy số đang lưu ở các bồn, gộp theo loại bồn.
- kg ↔ lít quy đổi theo tỉ trọng của lần đo gần nhất của bồn (chưa đo thì 1 kg/L); tỉ trọng của nguyên liệu cũ không còn dùng.
- Phiếu Đo mức có nút gạt **Đặt ngưỡng cảnh báo** (xem mục **Ngưỡng cảnh báo, nhóm giám sát, loại bồn, bật / tắt dùng bồn**); đổi ngưỡng được ghi cùng
  kết quả đo trong một lần gửi.
- Mã gồm nhiều bồn (VD 117, 125): đo riêng từng bồn, bảng giống mọi bồn khác; V điền sẵn theo loại của từng bồn, đường kính của mỗi bồn nhập ở lần đo đầu.
- Bồn nằm ngang, hình hộp hoặc theo bảng hiệu chuẩn không dùng được công thức trụ đứng nên vẫn nhập theo chiều cao, khoảng trống,
  thể tích hoặc khối lượng như trước.

### Đếm bao jumbo (bồn Jumbo)

Yêu cầu ngày 25/12/2026 (“thêm cách đo nguyên liệu là jumbo”; xưởng chọn cả ba: nạp theo bao jumbo, loại chứa mới Jumbo, đo mức bằng
đếm bao). Hàng để nguyên trong bao jumbo (bao lớn đựng bột) được theo dõi như một bồn: chọn hình **Jumbo** ở form bồn
(`extra.models = ['jumbo']`) hoặc ô Loại = Jumbo (`extra.kind = 'jumbo'`) — `C.bagTank`.

```
Khối lượng (kg) = Số bao nguyên × Kg mỗi bao + Kg bao đang dùng dở
```

- Phiếu Đo mức của bồn Jumbo thay bảng đo bằng ba ô: số bao nguyên (nút − / +, số nguyên từ 0), kg mỗi bao (bắt buộc khi có bao), kg
  bao đang dùng dở (không bắt buộc) — `C.bagMass`. VD 3 × 1.000 + 250 = 3.250 kg.
- **Không có số có sẵn**: Jumbo không có thể tích, chiều cao, đường kính mặc định (`TANK_MODELS.jumbo.m3 = 0`), bao jumbo không có kg
  mặc định (`PACK_TYPES.jumbo.kg = 0`) — xưởng tự nhập. Thể tích của bồn Jumbo (sức chứa chỗ để bao, ô V của form bồn) chỉ để tính % và
  chặn số đếm quá sức chứa; form bồn ẩn ô đường kính, chiều cao.
- Kg mỗi bao điền sẵn theo quy cách nạp bao jumbo của mã, chưa có thì theo lần đếm trước. Nhập số khác (mã chưa có quy cách hoặc đang
  là bao jumbo) thì phiếu hỏi lưu luôn vào quy cách nạp (mặc định có), ghi cùng kết quả đếm trong **một** lần gửi
  (`store.addMeasure(tx, {...bồn, pack})`); mã đang khai báo phuy / tote thì không đổi quy cách.
- Giao dịch lưu `measured_kg` = tổng kg, `density` = tỉ trọng hiện tại của bồn (chưa có thì 1), `volume_l` = kg ÷ tỉ trọng, `input` =
  `{ mode: 'bags', n, kg, rest }` (`C.txBags` đọc lại; Nhật ký và trang bồn ghi “Đếm bao: 3 bao × 1.000 kg + 250 kg bao dở”,
  `KN.ui.txBagsText`). Đếm nhiều hơn sức chứa của bồn thì máy báo và chỉ sang nút Sửa để tăng thể tích.
- Nạp, Xuất dùng, Điều chỉnh, cảnh báo, bật / tắt dùng như mọi bồn; Màn hình giám sát lọc được ô Loại = Jumbo. View
  `kovanano_tank_stock` ghi `size` = `Jumbo` (migration 029).

## Ngưỡng cảnh báo, nhóm giám sát, loại bồn, bật / tắt dùng bồn

Tất cả lưu trong cột `extra` (JSON) của `kovanano_tanks`, không cần cột mới:

- `alert: { on, kg, unit }` — bật bằng nút gạt ở cột Cảnh báo của bảng Bồn chứa, ở phiếu Đo mức hoặc khi thêm / sửa bồn.
  Chỉ nhập theo kg (`unit` luôn `'kg'`; ngưỡng cũ đặt theo tấn có `unit: 't'` vẫn đọc được và nay cũng hiện theo kg; có thể
  bỏ trống); ngay dưới ô hiện số kg đó bằng bao nhiêu % thể tích bồn (theo dung tích và tỉ trọng). Khi bật: **Dưới ngưỡng** khi tồn ≤ `kg`; **Gần hết** khi bồn còn ≤ 5% dung tích
  (`NEAR_EMPTY_PCT`). Chưa bật thì không báo mức thấp (vẫn báo Hết / Vượt mức nạp). Các cột cũ `low_pct`, `crit_pct` không
  còn dùng để báo.
- `group: 'liquid' | 'solid' | 'pasti'` — nhóm trên Màn hình giám sát. Chưa chọn thì theo mã bồn: 214, 215, 501, 502, 600 → chất rắn;
  205 (P3), 206 (PC), 207 (P6), 208 (P5), 218 (PD2), 219 (PA) → pasti; còn lại → chất lỏng. Nhóm **chất lỏng** hiện mọi bồn
  trừ nhóm chất rắn, nên gồm cả các bồn pasti. Migration 008 thêm bồn 214, 215; 011 thêm bồn
  501 (35 m³), 502 (50 m³), 600 (75 m³) và chuyển 214, 215 thành bồn 50 m³.
- `kind: 'liquid' | 'powder' | 'tote' | 'drum' | 'jumbo'` — loại Lỏng / Bột / Tote / Phuy / Jumbo, hiện trên thẻ bồn và trang chi tiết bồn,
  lọc được ở Màn hình giám sát. Chưa chọn (hoặc chọn đúng bằng loại tự tính) thì không lưu, tự theo hình bồn (`models` có
  tote → Tote, phuy → Phuy, jumbo → Jumbo), rồi theo nhóm (chất rắn → Bột), còn lại → Lỏng (`defaultKind`). Giá trị lạ bị bỏ khi lưu.
- `active: false` — bồn (kể cả tote, phuy) **không dùng**; chỉ lưu khi tắt, đang dùng thì không có trường này. Nút gạt xanh ✓ /
  đỏ ✕ ở cột Trạng thái của bảng Bồn chứa, thẻ bồn trên Màn hình giám sát, trang chi tiết và form bồn; bấm là lưu ngay
  (`store.setTankActive` chỉ đổi cờ này, không kiểm tra kích thước). Trạng thái `off` (“Không dùng”) đứng trước mọi trạng thái
  khác: không cảnh báo, không đếm vào bồn cần chú ý, không tính “Còn nạp” và % tổng dung tích ở Màn hình giám sát. Tồn
  kho, lịch sử và ngưỡng đã đặt giữ nguyên, tồn vẫn cộng vào tổng. Phiếu Nạp / Xuất dùng cho bồn đang tắt vẫn ghi được nhưng
  hỏi lại. Dấu ✓ / ✕ nằm trong núm gạt, kèm nhãn chữ, nên không phải phân biệt bằng màu; nhãn “Không dùng” là viền đỏ nền trống
  để không lẫn với nhãn báo động (nền tô đỏ).
- `pack: { type, kg }` — quy cách nạp (phuy / tote / bao jumbo, kg mỗi cái), xem mục **Quy cách nạp**.
- `parts`, `basePart`, `oldNames`, `partNo` — mã gồm nhiều bồn, xem mục dưới.
- Màn hình giám sát mở ra là **Giám sát tổng** (mọi bồn); nhóm và loại đang chọn ghi trên địa chỉ trang
  (`#/monitor?group=…&kind=…`) để màn hình treo tường mở lại đúng chỗ. Không còn tự chuyển nhóm.
- Thông số cũ "số ngày tính trung bình" và "số ngày cảnh báo sắp hết" không còn dùng (không còn dự báo hết hàng hay điểm
  cần nạp).

## Một mã gồm nhiều bồn (VD 117: 6m3 và 20m3 · 125: 20m3 và 14m3)

Trong cơ sở dữ liệu mỗi mã vẫn là **một dòng** `kovanano_tanks`, nhưng trên trang **mỗi bồn là một bồn riêng** ở mọi bảng, thẻ, ô
chọn, biểu đồ và file Excel (38 mã có sẵn → 40 bồn). Không cần cột mới; mã chỉ có một bồn thì lưu như bồn thường.

- **Thêm, sửa, xóa**: nút **Thêm bồn** ở trang của mã (`store.addTank`; gõ mã đã có vào form "Thêm bồn mới" cũng vậy), nút **Sửa**
  và **Xóa** ở từng bồn (`store.saveTank`, `store.deleteTank`). Xóa một bồn là xóa luôn phiếu của bồn đó, trong một lần gửi; bồn
  khác của mã và phiếu của chúng giữ nguyên. Mã còn một bồn thì lưu lại như bồn thường; xóa bồn cuối cùng là xóa mã.
- **Bồn**: `store.tanksSorted()` trả về từng bồn, `C.tankUnits(mã)` dựng mỗi bồn thành một đối tượng có đủ trường như bồn bình
  thường với id `t117~1`, `t117~2`…, `codeId`, `part` (số của bồn trong mã), `partName` ("6m3"; nhiều bồn cùng cỡ thì "Tote số 1",
  "Tote số 2"). Trang nào cần một bồn thì dùng `store.unit(id)`; `store.tanks()` là danh sách mã thô, chỉ dùng cho cấu hình và
  sao lưu.
- **Trong `extra`**: `models` là hình của từng bồn (`''` = chưa chọn), `parts` là phần riêng của từng bồn, cùng thứ tự —
  `[{ n, no, kind, off, capL, D, H, alert, geo }, …]`: `n` số của bồn, không đổi khi thêm / xóa bồn khác (thiếu thì là vị trí + 1);
  `no` số trong tên khi có nhiều bồn cùng cỡ; `kind` loại đã chọn tay; `off: true` là không dùng; `capL` (L), `D` và `H` (mm) là thể
  tích, đường kính, chiều cao bồn đã nhập (chưa nhập thì không có trường: thể tích, chiều cao theo loại bồn, đường kính là chưa có);
  `alert` ngưỡng cảnh báo; `geo` hình dạng đầy đủ của bồn không phải trụ đứng đáy phẳng. Mọi bồn đều tắt thì mã có
  `active: false`. Mã bồn, nhóm giám sát và quy cách nạp (`pack`) dùng chung cho cả mã.
- **Phiếu** (nạp, xuất dùng, đo mức, điều chỉnh): `tank_id` là id của mã, `extra.part` = `n` cho biết bồn nào
  (`store.normalizeTx`). Tồn kho, kiểm tra vượt dung tích / âm kho, tỉ trọng, ngưỡng đều tính theo sổ của riêng bồn đó. Phiếu
  không có `part` (ghi lúc mã còn một bồn) là của bồn `basePart`. Phiếu của bồn không còn trong mã thì bỏ qua, không tính cho
  bồn khác; `partNo` giữ số của bồn còn lại khi mã đã trở về một bồn. `C.txSplitter` chia phiếu lúc đọc, không sửa dòng nào trong
  cơ sở dữ liệu.
- **Phiếu cũ của 117, 125** ghi khi cả mã còn chung một sổ: phiếu có tên bồn (`extra.use`, hoặc `input.parts` của phiếu đo) về đúng
  bồn đó — phiếu đo cả hai bồn hiện thành hai dòng; phiếu không ghi bồn nào về bồn `basePart` (bồn có thể tích khớp kích thước
  chung đang lưu của mã, không rõ thì bồn đầu tiên) kèm chú thích "Phiếu cũ ghi chung cho cả mã". `basePart` và `oldNames` (tên
  bồn lúc đó → số của bồn) được chốt vào `extra` ở lần sửa đầu tiên, nên đổi cỡ bồn về sau phiếu cũ vẫn đúng bồn.
- **Hai máy cùng lúc**: máy chủ không so phiên bản từng dòng, nên trang tự chặn — phiếu hoặc form mở từ lúc mã còn một bồn mà máy
  khác vừa thêm / xóa bồn thì báo đóng rồi mở lại, không ghi nhầm sang bồn khác.
- View `kovanano_tank_stock` (xem tồn kho ngay trong Supabase) chia bồn, chia phiếu, tính tồn và % **giống hệt trang web**, mỗi bồn một
  dòng. Cách tính nằm ở hai nơi: đổi `C.TANK_MODELS` / `C.tankUnits` / `C.tankHeight` / `C.txSplitter` / `C.replay` thì viết migration mới cho view —
  `backend/test/stock-view.spec.ts` so từng số của view với `store.metrics` nên sẽ báo lỗi khi hai bên lệch nhau.

## Quy cách nạp (phuy, tote, bao jumbo)

Khai báo hàng về bằng phuy, tote hay bao jumbo, mỗi cái nặng bao nhiêu kg, để khi nhập kg trên phiếu Nạp chọn được luôn số phuy / tote / bao (VD 101:
1 phuy = 200 kg). Không tính theo pallet — bản đầu có, xưởng bỏ ngày 21/12/2026 (migration 015).

- **Lưu** ở `extra.pack = { type, kg }` của dòng `kovanano_tanks`: `type` là `'phuy'`, `'tote'` hoặc `'jumbo'` (bao jumbo, từ 25/12/2026); `kg` khối lượng một phuy /
  tote / bao (lớn hơn 0, tối đa 100.000 kg, làm tròn 3 chữ số lẻ). Chưa khai báo thì không có trường. `C.packNorm` bỏ giá trị sai và
  trường thừa khi lưu (`store.putTank`) và khi đọc, nên dữ liệu lạ trong cơ sở dữ liệu không làm hỏng trang. Số điền sẵn khi
  chọn loại (`C.PACK_TYPES`): phuy 200 kg, tote 1.000 kg; bao jumbo không có số điền sẵn — xưởng tự nhập. Chữ trong câu lấy từ
  `C.packWord` (phuy, tote, bao jumbo).
- **Dùng chung cho cả mã** như mã bồn và nhóm giám sát (`C.withUnit` đưa `pack` lên mức mã): 117 khai báo một lần cho cả hai bồn.
- **Khai báo**: trang **Quy cách nạp** (`frontend/js/pages/packs.js`, `#/packs?tank=…`, menu Sổ kho) — chọn bồn trước như Lịch sử
  nạp; thẻ quy cách của mã có nút *Khai báo quy cách nạp* / *Sửa quy cách* (hộp thoại `KN.forms.openPack`: Không / Phuy / Tote / Bao jumbo,
  kg mỗi cái), thẻ *Cách tính* với đúng số của bồn (tỉ trọng, còn trống, vừa bao nhiêu phuy), bảng các mã
  đã khai báo (bấm tên cột để sắp xếp). Cũng khai báo được ngay trên phiếu Nạp (hộp thoại mở chồng lên phiếu; lưu xong phiếu hiện
  ngay ô Số phuy / Số tote). Form thêm / sửa bồn **không** có mục quy cách: khi lưu, form gửi lại đúng `pack`
  đang lưu của mã (đọc lại lúc lưu, máy khác có thể vừa đổi) vì `C.withUnit` lấy `pack` từ bồn gửi lên; mã mới chưa có quy cách.
- **Phiếu Nạp**: nhập số lượng theo kg, tấn, lít như mọi phiếu; bồn đã khai báo có thêm ô *Số phuy* (*Số tote*, *Số bao jumbo*) bên cạnh với nút
  − / +, không bắt buộc. Hai ô đi cùng nhau (`openTx`, trạng thái `picked` / `typed` / `filled`):
  - chọn số phuy → số lượng tự điền = số phuy × kg mỗi phuy, viết theo đơn vị đang chọn (giữ đúng số kg, không lệch vì làm tròn
    khi đổi ra tấn, lít); đổi đơn vị thì viết lại, vẫn chừng đó phuy;
  - gõ số lượng → số phuy tự hiện khi đúng số nguyên lần (`C.packWhole`); cân thực tế lệch không quá nửa phuy (nhiều phuy: 5% tổng,
    `C.packNear`) thì giữ số phuy đã chọn, chọn số phuy sau khi gõ cũng giữ số cân; còn lại ô để trống, dòng dưới ghi "≈ 3,9 phuy";
  - đổi sang bồn khác cùng loại phuy / tote: giữ số phuy, tính lại số kg theo quy cách của bồn đó.
- **Lưu phiếu**: `qty_kg` là số kg thật, `unit` là đơn vị đã nhập; có số phuy thì thêm `input` = `{ mode: 'pack', n, type, kg }` — bản
  chép quy cách lúc nạp, nên sửa quy cách về sau không đổi phiếu cũ. `C.txPack` đọc lại; số kg khác `n × kg` thì chỉ hiện "4 phuy"
  thay cho "4 phuy × 200 kg" (`KN.ui.txPackText`). Phiếu cũ nhập theo đơn vị phuy / tote (`unit` = `phuy`, `tote`) hoặc pallet
  (`unit` = `pallet`, `input` có `per`) giữ nguyên trong cơ sở dữ liệu, vẫn đọc ra số phuy / tote. Tồn kho, view
  `kovanano_tank_stock` và mọi báo cáo tính theo `qty_kg`.
- Phiếu Nạp ghi thêm phần trống của bồn vừa bao nhiêu phuy / tote (`C.packFit`: "Theo quy cách nạp, phần trống vừa 6 phuy
  (1.200 kg)"). Trang chi tiết bồn có dòng *Quy cách nạp*; Lịch sử nạp có cột *Quy cách* (dòng tổng ghi "4 phuy" khi các
  phiếu cùng một loại), file Excel cũng vậy; Nhật ký ghi quy cách ở phần chi tiết phiếu.
- **Supabase**: migration 013 tạo view `kovanano_refill_specs` (mỗi mã một dòng, cùng luật hợp lệ với `C.packNorm`; chưa khai báo
  thì các cột quy cách để trống) và điền sẵn 101; 014 thêm cột `formula`; 015 bỏ pallet: xóa `per` khỏi `pack` của các mã, bỏ
  cột `per_pallet`, `pallet_kg` của view (VD `spec` = `1 phuy = 200 kg`, `formula` = `Khối lượng nạp = số phuy × 200 kg`); 016 sửa
  chú thích cột `unit`, `input` của giao dịch theo cách ghi phiếu ở trên; 029 nhận bao jumbo (`pack_type` = `jumbo`, VD `spec` =
  `1 bao jumbo = 1.000 kg`, `formula` = `Khối lượng nạp = số bao jumbo × 1.000 kg`).
  `backend/test/migrations.spec.ts` so view với `C.packOf`; đổi luật ở `calc.js` thì viết migration mới cho view.
- **Công thức** (trang Hướng dẫn & công thức, mục 11): khối lượng nạp = số phuy / tote / bao jumbo × kg mỗi cái, ngược lại số phuy = khối lượng ÷ kg mỗi cái; thể tích = khối lượng ÷
  tỉ trọng; phần trống vừa ⌊còn trống ÷ kg mỗi cái⌋ phuy / tote (`C.packFit`).

## Ngày giờ theo giờ Việt Nam

- Mọi ngày giờ hiển thị (đồng hồ thanh trên, bảng, phiếu, file Excel) và mọi "ngày" của sổ kho tính theo giờ Việt Nam
  (UTC+7, không đổi giờ theo mùa), không theo múi giờ của máy đang mở trang: `calc.js` cộng 7 giờ rồi đọc các trường UTC
  (`vnParts`), đổi ngược bằng `vnMs`; khoá ngày `YYYY-MM-DD` (`localKey`, `makeKeyFn`) cũng theo giờ Việt Nam.
- Cơ sở dữ liệu vẫn lưu thời điểm `timestamptz` (UTC). Ô "Thời gian" của phiếu điền sẵn giờ Việt Nam lúc mở phiếu và đọc lại
  theo giờ Việt Nam (`KN.ui.toInputDT` / `fromInputDT`); ô Excel ghi giờ Việt Nam.

## Sao lưu tự động

- Máy chủ (`backend/src/backup/`) kiểm tra 30 giây sau khi khởi động và mỗi giờ: hôm nay (giờ Việt Nam) chưa có bản sao lưu
  thì chụp toàn bộ dữ liệu kho (như `GET /api/data`), nén gzip, lưu vào bảng `kovanano_backups` — mỗi ngày một bản, giữ 365
  bản gần nhất (`BACKUP_KEEP`, khoảng 1 năm). Không ai phải bấm sao lưu; giao diện không còn nhắc tải file sao lưu.
- Giới hạn dung lượng: tổng các bản sao lưu (đã nén) vượt `BACKUP_MAX_MB` (mặc định 250 MB) thì bỏ bớt bản cũ nhất, luôn giữ
  ít nhất `BACKUP_MIN_KEEP` (30) bản gần nhất — để cơ sở dữ liệu không vượt giới hạn 500 MB của gói Supabase miễn phí.
  Trang `#/settings` hiện số bản, ngày cũ nhất và dung lượng đang dùng; gần chạm giới hạn thì nhắc tải file các bản cũ về máy.
- Render gói miễn phí cho máy chủ ngủ khi không ai dùng, nên bản của một ngày được chụp lúc máy chủ chạy lần đầu trong ngày
  (tức dữ liệu cuối ngày làm việc trước). Ngày không ai mở trang thì dữ liệu cũng không đổi.
- Ghi bản sao lưu không ghi nhật ký kho: các máy đang mở trang không phải tải lại, `kovanano_rollback_to` không đụng tới.
- Quản trị viên xem, tải file, khôi phục, "Sao lưu ngay" ở trang Cài đặt & sao lưu (`#/settings`, không có trên menu) —
  API `/api/backups` (xem `docs/API.md`). `/api/health` có `backup_day`: ngày của bản sao lưu đã có.

## Tài khoản và quyền

Cả xưởng dùng chung tài khoản quản trị `KOVANL`; giao diện không có trang tạo tài khoản cho nhân viên. Phiếu
nạp / xuất / đo / điều chỉnh không có ô số lô, nhà cung cấp, số chứng từ, người thực hiện, số mẻ / lệnh sản xuất, sản phẩm,
lý do điều chỉnh, ghi chú (xưởng không dùng); phiếu xuất dùng chỉ ghi khối lượng, phiếu điều chỉnh chỉ ghi lượng tăng / giảm.
Giao dịch cũ đã có các thông tin này vẫn giữ trong cơ sở dữ liệu (số lô, nhà cung cấp, chứng từ, số mẻ, sản phẩm, lý do,
ghi chú vẫn hiện ở cột "Chi tiết" của nhật ký). Máy chủ vẫn hỗ trợ nhiều tài khoản với ba vai trò dưới đây (API
`/api/users`, chỉ quản trị viên gọi được) để dùng sau nếu cần.

| Vai trò | Được làm |
|---|---|
| `admin` — Quản trị viên | Mọi việc: tạo/khóa/xóa tài khoản, đặt lại mật khẩu, đổi thông số dùng chung, xem/tải/khôi phục bản sao lưu tự động, khôi phục file sao lưu. |
| `operator` — Vận hành | Ghi nạp / xuất dùng / đo mức / điều chỉnh, sửa bồn. |
| `viewer` — Chỉ xem | Xem số liệu, xuất Excel, tải file sao lưu. |

- Mật khẩu chỉ lưu bản băm bcrypt. Tài khoản đang dùng mật khẩu tạm (tạo qua API hoặc đặt lại bằng SQL) phải đặt mật khẩu riêng ở lần đăng nhập đầu.
- Sai mật khẩu 5 lần liên tiếp → tên đăng nhập đó bị chặn 15 phút (khởi động lại máy chủ thì hết chặn).
- Đổi mật khẩu, bị đặt lại mật khẩu, bị khóa, bị xóa, "Đăng xuất trên mọi thiết bị" → mọi phiên cũ mất hiệu lực ngay;
  trang đang mở của người đó tự về màn hình đăng nhập kèm lý do. Máy chủ nhớ kết quả kiểm tra phiên 30 giây (đỡ một lượt hỏi
  cơ sở dữ liệu ở mỗi yêu cầu); thay đổi qua API xóa bản nhớ ngay, còn sửa thẳng bảng `kovanano_users` bằng SQL thì có hiệu
  lực sau tối đa 30 giây.
- Máy chủ kiểm tra quyền ở từng yêu cầu; việc ẩn nút trên giao diện chỉ để dễ dùng.
- Tài khoản quản trị đầu tiên do máy chủ tạo khi chưa có quản trị viên nào đang hoạt động: tên `ADMIN_USERNAME` (`KOVANL`),
  mật khẩu `ADMIN_PASSWORD` đặt trên Render, dùng luôn (không bắt đổi).

## Cơ sở dữ liệu

| Bảng / hàm | Nội dung |
|---|---|
| `kovanano_users` | Tài khoản (tên đăng nhập, họ tên, vai trò, bản băm mật khẩu). |
| `kovanano_materials` | Danh mục nguyên liệu cũ (khối lượng riêng, thời gian chờ hàng, số ngày dự phòng) — chỉ giữ dữ liệu, giao diện không dùng. |
| `kovanano_tanks` | Bồn chứa (hình dạng, kích thước, bảng hiệu chuẩn; `extra`: loại bồn, nhóm giám sát, ngưỡng cảnh báo, bồn không dùng, các bồn của mã gồm nhiều bồn). |
| `kovanano_tx` | Sổ giao dịch: nạp, xuất dùng, đo mức, điều chỉnh (người tạo ghi ở `created_by`). |
| `kovanano_settings` | Thông số tính toán dùng chung (một dòng). |
| `kovanano_audit` | Nhật ký mọi lần thêm/sửa/xóa: bản trước, bản sau, người thực hiện, thời điểm. |
| `kovanano_backups` | Sao lưu tự động mỗi ngày (JSON nén gzip, giữ 365 bản ≈ 1 năm, tối đa 250 MB). Không gắn trigger nhật ký. |
| `kovanano_tank_stock` | View tồn kho hiện tại của từng bồn, số như trên trang web (để xem nhanh trong Supabase; trang web không đọc view này). |
| `kovanano_rollback_to(thời điểm)` | Quay dữ liệu kho về đúng một thời điểm trước (lần quay cũng được ghi nhật ký). |
| `kovanano_schema_migrations` | Các file migration đã chạy (tên + mã kiểm tra nội dung). |

RLS bật trên mọi bảng và không có chính sách nào; vai trò `anon` / `authenticated` của Supabase không có quyền gì,
nên khóa công khai của Supabase không đọc/ghi được dữ liệu. Chỉ máy chủ API (kết nối bằng `DATABASE_URL`) truy cập.

## Tốc độ

- **Máy chủ API và cơ sở dữ liệu ở xa nhau**: Render chạy ở Singapore, còn dự án Supabase hiện ở London (`eu-west-2`).
  Mỗi lượt đi về giữa hai nơi mất khoảng 170 ms, nên máy chủ gom việc để mỗi yêu cầu chỉ tốn **một lượt**:
  - `GET /api/data` đọc 5 bảng trong một giao dịch chỉ đọc, gửi một lần. Trước đây mất 8 lượt.
  - `POST /api/data/apply` gửi cả kế hoạch ghi (BEGIN, người thực hiện, xóa/thêm/sửa, số thứ tự, COMMIT) trong một chuỗi
    lệnh. Trước đây mất 6 lượt trở lên.
    - Giá trị được chèn bằng `sqlText` trong `database.service.ts`. Hàm này làm giống hệt `escapeLiteral` của node-postgres,
      và có bài kiểm thử so sánh hai hàm.
    - Cách này chỉ dùng khi dữ liệu gửi lên không quá 256 KB, tức các lần lưu thường ngày. Dữ liệu lớn hơn (khôi phục file
      sao lưu, nhập nhiều dòng) vẫn gửi từng câu kèm tham số.
  - Kết quả kiểm tra phiên được nhớ 30 giây.
  - Kết nối tới Supabase được giữ 10 phút khi rảnh, vì mở kết nối mới tốn thêm vài lượt cho TCP, TLS và xác thực.
- **Muốn nhanh hơn nữa**: đặt cơ sở dữ liệu cùng vùng với Render, tức tạo dự án Supabase ở Southeast Asia (Singapore).
  Supabase không đổi được vùng của dự án đã tạo. Muốn chuyển thì làm theo các bước:
  1. Tải file sao lưu (trang `#/settings`: "Tải file sao lưu" hoặc "Tải file" của bản sao lưu tự động).
  2. Tạo dự án mới ở Singapore.
  3. Đổi `DATABASE_URL` trên Render. Máy chủ tự tạo bảng và tài khoản `KOVANL`.
  4. Đăng nhập và khôi phục file sao lưu.

  Nhật ký thay đổi cũ không chuyển theo.
- **Giao diện**:
  - Dải sơn bóng chỉ chạy vài giây rồi đứng yên.
  - Thanh trên không dùng hiệu ứng làm mờ nền (`backdrop-filter`), vì hiệu ứng này phải vẽ lại ở mỗi khung hình khi cuộn.
  - Trang luôn chừa chỗ thanh cuộn (`scrollbar-gutter: stable`), để chuyển trang không làm đổi bề ngang và không phải dựng
    lại dải sơn.
  - Không có hiệu ứng lặp vô hạn. Chấm "Trực tuyến" ở trang Giám sát chỉ nhấp nháy hai lần khi có số liệu mới.

## Vì sao như vậy

- **API riêng thay vì gọi Supabase từ trình duyệt**: quyền và kiểm tra dữ liệu nằm một chỗ (máy chủ), tài khoản do máy chủ
  tự quản lý (không cần email), đổi nhà cung cấp cơ sở dữ liệu không phải sửa giao diện.
- **Giao diện không build**: sửa file là chạy; Vercel chỉ phục vụ file tĩnh.
- **Migration tự chạy khi khởi động**: triển khai lên Render là cơ sở dữ liệu được cập nhật theo, không phải chạy SQL bằng tay.
- **Không kết nối được cơ sở dữ liệu thì máy chủ vẫn chạy**: `/api/health` (`database_problem`) và lời báo khi đăng nhập
  nói rõ lý do bằng tiếng Việt (sai mật khẩu, nhầm chuỗi Direct, Supabase tạm dừng…); lỗi mạng thì tự thử lại (30 giây,
  tăng dần tới 5 phút). Migration lỗi lúc khởi động thì dừng hẳn để Render giữ bản đang chạy.
