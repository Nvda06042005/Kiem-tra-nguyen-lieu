# KovaNano — Hệ thống kiểm tra nguyên liệu trong bồn

Trang web theo dõi nguyên liệu lỏng trong các bồn chứa khi sản xuất, dữ liệu dùng chung trên PostgreSQL (Supabase):

- **Mức bồn**: dung tích từng bồn, đang chứa bao nhiêu (kg, lít, mm, % dung tích), còn nạp được bao nhiêu.
- **Màn hình giám sát** kiểu phòng điều khiển (HMI/SCADA): bồn kim loại có ống thủy báo mức, đèn số % · m³ · kg, cờ trạng thái, tab theo khu vực, tự chuyển khu, toàn màn hình cho TV xưởng.
- **Bồn đang chứa gì**: nguyên liệu, khối lượng riêng, các lô còn trong bồn (ước tính FIFO).
- **Lịch sử nạp**: mọi lần nạp, kèm số lô, nhà cung cấp, chứng từ, tồn trước/sau.
- **Tiêu thụ theo ngày**: sổ cân đối mỗi ngày, theo bồn, ma trận ngày × bồn; trung bình/ngày, còn đủ dùng bao nhiêu ngày, điểm cần nạp.
- **Tính bồn**: quy đổi chiều cao ↔ thể tích ↔ khối lượng cho bồn trụ đứng (đáy phẳng/côn/elip/bán cầu), trụ nằm ngang (đầu phẳng/elip 2:1/bán cầu/chỏm cầu), hộp chữ nhật, hoặc theo barem; lập barem và xuất Excel.
- **Dữ liệu dùng chung**: sau khi đăng nhập, lần nạp/xuất/đo trên một máy hiện ngay trên các máy khác qua Supabase Realtime. Máy chủ ghi lịch sử thay đổi để có thể khôi phục dữ liệu về một thời điểm trước.
- Cảnh báo mức thấp/rất thấp/cần nạp sớm/vượt mức nạp, cảnh báo chênh lệch khi đo kiểm; xuất Excel (.xlsx) mọi báo cáo; sao lưu/khôi phục bằng file .json; giao diện tối (mặc định) và sáng; dùng được trên máy tính, máy tính bảng, điện thoại.

Không cần cài ứng dụng: hình bồn vẽ bằng SVG ngay trong trình duyệt nên không cần Python hay React Native; mở bằng điện thoại vẫn dùng đầy đủ.

## Chạy thử

Mở trang đã triển khai, hoặc chạy trên máy: `python -m http.server 8765 --bind 127.0.0.1` rồi vào `http://127.0.0.1:8765`. (Mở thẳng file `index.html` cũng chạy được ở chế độ trên máy.)

Vào **Dữ liệu chung** để đăng nhập bằng tài khoản KovaNano. Trước khi kết nối kho chung, ứng dụng hiển thị bản dữ liệu riêng của trình duyệt. Mỗi dòng ghi trong kho chung chỉ hiện trên các thiết bị đã kết nối cùng kho.

Khi dùng thật:

1. **Nguyên liệu**: sửa/thêm nguyên liệu với khối lượng riêng (kg/L), thời gian chờ hàng, số ngày dự phòng.
2. **Bồn chứa → Sửa cấu hình**: nhập hình dạng và kích thước *bên trong* (mm) hoặc dán barem kiểm định; đặt mức nạp tối đa, ngưỡng thấp/rất thấp, thể tích chết; **Vị trí** dạng `Khu A – …` để màn hình giám sát chia tab theo khu.
3. **Cài đặt → Xóa giao dịch mẫu** (giữ cấu hình bồn), hoặc **Xóa toàn bộ dữ liệu** để bắt đầu với 26 bồn trống.
4. **Đo kiểm** từng bồn một lần để ghi tồn đầu kỳ.
5. Hằng ngày: ghi **Nạp** khi nhận hàng, **Xuất dùng** khi lấy cho sản xuất, **Đo mức** định kỳ (nên cùng một giờ mỗi ngày).

## Dữ liệu dùng chung (PostgreSQL trên Supabase)

### Cài đặt lần đầu (một lần cho cả nhà máy)

1. **Tạo bảng** bằng file `supabase/migrations/20261216000000_relational_schema.sql`. Trang **Dữ liệu chung → Cài đặt cơ sở dữ liệu** có nút sao chép file và mở SQL Editor. Dữ liệu trong kho JSON `kovanano_workspace` được chuyển sang các bảng mới khi chạy trên một kho mới.
2. **Cấp quyền**: tạo tài khoản trong **Supabase → Authentication → Users** (chọn *Auto confirm user*), rồi thêm tài khoản vào danh sách thành viên bằng SQL Editor:

   ```sql
   insert into public.kovanano_members (user_id)
   select id from auth.users where email = 'ten@congty.vn'
   on conflict do nothing;
   ```

   Thu hồi quyền: `delete from public.kovanano_members where user_id = (select id from auth.users where email = 'ten@congty.vn');`
3. **Đăng nhập** trong trang **Dữ liệu chung**. Khi kho còn trống, thẻ **Khởi tạo kho dữ liệu chung** cho phép chuyển dữ liệu cũ trên trình duyệt, tạo 26 bồn trống, nạp mẫu hoặc khôi phục từ bản sao lưu.

### Ai xem và sửa được?

- **Tài khoản được cấp quyền** có thể xem và ghi dữ liệu. PostgreSQL kiểm tra UID của tài khoản với danh sách thành viên `kovanano_members`; tài khoản không có trong danh sách thì đăng nhập được nhưng không đọc hay ghi được dữ liệu.
- Trang web không có nút đăng ký: người quản lý dự án Supabase tạo tài khoản và cấp quyền như bước 2 ở trên.
- Máy chủ vẫn kiểm tra dữ liệu: không cho số lượng âm, trùng mã bồn/nguyên liệu, ngưỡng cảnh báo vô lý; thời điểm ghi giao dịch do máy chủ đặt.
- **Nhật ký** `kovanano_audit` ghi mọi lần thêm/sửa/xóa (nội dung trước và sau). Trang web không đọc hay xóa được bảng này; xem trong SQL Editor:

  ```sql
  select at at time zone 'Asia/Ho_Chi_Minh' as luc, table_name, op, row_id,
         coalesce(new_row, old_row) ->> 'operator' as nguoi_ghi
  from public.kovanano_audit order by id desc limit 50;
  ```

- **Lỡ xóa nhầm, bấm nhầm “Xóa toàn bộ dữ liệu”, nạp đè dữ liệu mẫu hay khôi phục nhầm file**: đưa toàn bộ dữ liệu về đúng như một thời điểm trước, ví dụ 30 phút trước hoặc 8 giờ sáng (giờ Việt Nam):

  ```sql
  select public.kovanano_rollback_to(now() - interval '30 minutes');
  select public.kovanano_rollback_to('2026-12-16 08:00+07');
  ```

  Mọi thay đổi sau thời điểm đó bị bỏ, kể cả giao dịch đúng được ghi trong khoảng ấy — nên chọn thời điểm ngay trước lúc bấm nhầm. Lần quay lại cũng được ghi nhật ký: lỡ chọn sai giờ thì chạy lại lệnh với thời điểm ngay trước lần quay đó. Các máy đang mở trang tự cập nhật qua Realtime; máy nào chưa thấy thay đổi thì tải lại trang.

### Ghi chú vận hành

- Một thao tác chỉ hiện là đã lưu khi PostgreSQL ghi thành công; lỗi (mất mạng, dữ liệu không hợp lệ) thì số liệu không đổi và có thông báo. Máy khác nhận thay đổi ngay qua Realtime; nếu chấm trạng thái trên thanh trên không còn xanh, bấm **Tải lại** ở trang **Dữ liệu chung**.
- View `kovanano_tank_stock` cho tồn hiện tại từng bồn, tiện truy vấn bằng SQL.
- `js/cloud.js` chứa URL dự án và khóa `sb_publishable_…`: đây là khóa công khai, quyền đọc/ghi do chính sách RLS trong file SQL quyết định. **Không bao giờ** đưa khóa `service_role`/`sb_secret_…` hay mật khẩu cơ sở dữ liệu vào mã nguồn.
- Đổi sang dự án Supabase khác: sửa `CONFIG.url`, `CONFIG.key` trong `js/cloud.js` **và** địa chỉ trong `connect-src` của `vercel.json`.

### Khi chưa kết nối được dữ liệu chung

- **Chưa đăng nhập**: trang dùng dữ liệu trên máy này, dải đầu trang có nút **Đăng nhập** dẫn tới trang **Dữ liệu chung**. Phiên đăng nhập được giữ trên trình duyệt, lần sau mở trang là vào thẳng kho chung.
- **Tài khoản chưa được cấp quyền**: trang báo rõ; thêm tài khoản vào `kovanano_members` (bước 2 ở trên) rồi bấm **Kết nối lại dữ liệu chung**.
- **Supabase chưa có bảng** (chưa chạy file SQL): sau khi đăng nhập, trang dùng tạm dữ liệu trên máy này và hiện thông báo kèm nút **Cài đặt ngay**.
- **Mất mạng hoặc máy chủ không trả lời**: trang báo lỗi, có nút **Thử lại** và **Dùng tạm dữ liệu trên máy này**; có mạng lại thì tự kết nối lại.
- Dữ liệu tạm nằm trong **IndexedDB của trình duyệt trên máy đang dùng** (dự phòng: localStorage), không chia sẻ cho máy khác; xóa dữ liệu duyệt web sẽ mất bản đó. Vào **Cài đặt → Sao lưu** để tải file `.json`; **Khôi phục** từ file sẽ thay toàn bộ dữ liệu hiện có (với dữ liệu chung: thay cho mọi máy).
- Nếu trình duyệt còn dữ liệu của phiên bản cũ (localStorage `kovaNano_tanks`, `kovaNano_history`), khi đang dùng dữ liệu trên máy trang Tổng quan hiện nút **Nhập dữ liệu cũ**: mỗi bồn trùng mã được tạo một lần đo tồn đầu kỳ và các lần xuất dùng theo lịch sử cũ, giữ đúng số kg mà bản cũ hiển thị. Khi khởi tạo kho chung, thẻ khởi tạo có thêm lựa chọn **Chuyển dữ liệu website cũ trên máy này**: tạo 26 bồn rồi ghi tồn hiện tại và lịch sử sử dụng đó lên kho chung.

## Triển khai

Trang tĩnh, không cần build: phục vụ nguyên thư mục gốc.

- **Vercel**: nối kho GitHub, Framework Preset **Other**, để trống Build Command, Output Directory là thư mục gốc. `vercel.json` thêm Content-Security-Policy (chỉ cho kết nối tới dự án Supabase), các header bảo mật và cache lâu cho phông chữ.
- **Render** (Static Site): Build Command để trống, Publish Directory `.`; mỗi lần đẩy lên nhánh `main` thì tự triển khai lại. Render không đọc `vercel.json` nên không có các header bảo mật ở trên.

## Cách tính

Kích thước tính bằng mm, thể tích bằng lít (1 L = 1.000.000 mm³), khối lượng bằng kg, khối lượng riêng (KLR) bằng kg/L; R = D/2, h là chiều cao chất lỏng tính từ điểm thấp nhất của bồn.

| Bồn | Thể tích chất lỏng V(h) |
|---|---|
| Trụ đứng, đáy phẳng | π·R²·h |
| Đáy côn cao h<sub>c</sub>, cửa xả bán kính r₀ (h ≤ h<sub>c</sub>) | π·[r₀²·h + r₀·k·h² + k²·h³/3], k = (R − r₀)/h<sub>c</sub>; phần trên cộng π·R²·(h − h<sub>c</sub>) |
| Đáy elip/bán cầu sâu z (h ≤ z) | π·R²·h²·(3z − h)/(3z²); elip 2:1: z = D/4, bán cầu: z = D/2 |
| Trụ nằm ngang, thân dài L | L·[R²·arccos((R − h)/R) − (R − h)·√(2Rh − h²)] |
| Mỗi đầu bồn nằm ngang | C·(π/6)·h²·(3R − h); C = 0,5 (elip 2:1), 1 (bán cầu), 0,30939 (chỏm cầu ASME F&D, gần đúng), 2z/D (tự nhập độ sâu) |
| Hộp chữ nhật / IBC | L·W·h |
| Theo barem | Nội suy tuyến tính giữa hai dòng: V₁ + (V₂ − V₁)·(h − h₁)/(h₂ − h₁) |

Quy đổi ngược thể tích → chiều cao: chia đôi (bisection) trên V(h), hoặc nội suy ngược trên barem. Khối lượng = V × KLR.

Sổ kho của mỗi bồn ghi theo sự kiện (nạp +, xuất −, điều chỉnh ±, đo kiểm = đặt tồn bằng số đo thực tế):

- Chênh lệch đo = số đo thực tế − tồn sổ sách (lần đo đầu tiên là tồn đầu kỳ).
- Tồn cuối ngày = Tồn đầu + Khởi tạo + Nạp − Xuất đã ghi ± Điều chỉnh + Chênh lệch đo.
- **Tiêu thụ thực tế** = Xuất đã ghi − Chênh lệch đo.
- **TB tiêu thụ/ngày** = tổng tiêu thụ thực tế của N ngày đã kết thúc gần nhất ÷ N (mặc định 14, chỉnh trong Cài đặt).
- **Đủ dùng (ngày)** = (tồn − thể tích chết × KLR) ÷ TB tiêu thụ/ngày.
- **Điểm cần nạp** = TB tiêu thụ/ngày × (chờ hàng + dự phòng) + tồn chết.
- **Còn nạp được** = dung tích × mức nạp tối đa (%) − thể tích hiện tại.

Ngày sản xuất có thể bắt đầu từ một giờ khác 0:00 (Cài đặt). Giải thích đầy đủ và trạng thái cảnh báo: trang **Hướng dẫn & công thức** trong ứng dụng.

## Cấu trúc mã nguồn

Trang tĩnh, JavaScript thuần, không cần build. Thư viện ngoài duy nhất là supabase-js (đã kèm sẵn trong `js/vendor/`); xuất Excel bằng bộ ghi XLSX tự viết; phông Fira Sans/Fira Code tự lưu trữ (SIL OFL 1.1, `assets/fonts/OFL.txt`).

```
index.html            khung trang, thứ tự nạp script
vercel.json           cấu hình Vercel: CSP, header bảo mật, cache phông chữ
css/fonts.css         khai báo phông Fira Sans (giao diện) và Fira Code (số, đèn LED)
css/app.css           giao diện tối/sáng kiểu phòng điều khiển, responsive, in ấn
assets/fonts/         tệp phông .woff2 + giấy phép
js/boot.js            chạy trước khi vẽ trang: áp dụng giao diện tối/sáng
js/calc.js            tính toán thuần: hình học bồn, barem, sổ kho, tiêu thụ, dự báo (dùng được trong Node)
js/xlsx.js            ghi file Excel .xlsx (ZIP + XML)
js/demo.js            sinh dữ liệu mẫu có thể lặp lại
js/ui.js              định dạng số/ngày kiểu Việt Nam, template HTML an toàn, biểu tượng, hộp thoại, thông báo
js/dbmap.js           ánh xạ dữ liệu ↔ dòng các bảng PostgreSQL, lập kế hoạch ghi phần thay đổi
js/store.js           lưu trữ trên máy (IndexedDB/localStorage) và kho chung (ghi lên máy chủ trước, nhận Realtime)
js/vendor/supabase.js supabase-js (UMD) + giấy phép
js/cloud.js           kết nối Supabase: đăng nhập tài khoản thành viên, đọc/ghi bảng, Realtime, thông báo lỗi tiếng Việt
js/charts.js          biểu đồ SVG (cột theo ngày, đường tồn kho), hình bồn kiểu HMI, ô giám sát bồn
js/forms.js           hộp thoại nạp/xuất/đo/điều chỉnh, cấu hình bồn, nguyên liệu, barem
js/pages/*.js         các trang: tổng quan, giám sát, bồn, lịch sử nạp, tiêu thụ, nhật ký, nguyên liệu,
                      tính bồn, hướng dẫn, dữ liệu chung (pages/cloud.js), cài đặt
js/app.js             thanh bên, thanh trên, điều hướng theo #/đường-dẫn, trạng thái kết nối
supabase/migrations/  SQL tạo bảng, quyền truy cập (RLS), nhật ký + quay lại thời điểm trước, view tồn kho, Realtime
tests/                kiểm thử Node: công thức, dữ liệu mẫu, đồng bộ kho chung
```

### Dữ liệu

- `settings`: tên nhà máy, người thao tác mặc định, số ngày tính trung bình, giờ bắt đầu ngày sản xuất, ngưỡng chênh lệch đo, số ngày cảnh báo sắp hết, giao diện.
- `materials`: `{ id, code, name, density, leadTimeDays, safetyDays, note }`.
- `tanks`: `{ id, code, name, materialId, location, shape: vcyl|hcyl|rect|table, D, H, L, W, bottom, coneH, coneD, dishZ, heads, headZ, table, maxFillPct, lowPct, critPct, deadVolumeL, refHeightMm }`.
- `tx` (giao dịch): `{ id, tankId, type: refill|usage|measure|adjust, ts, qtyKg, qtyL, measuredKg, heightMm, volumeL, density, materialId, materialName, lot, supplier, docNo, batchNo, product, reason, operator, note }`.

Trên PostgreSQL mỗi loại là một bảng: `kovanano_materials`, `kovanano_tanks`, `kovanano_tx` (thêm `inserted_at` do máy chủ ghi), `kovanano_settings` (thông số dùng chung), cộng nhật ký `kovanano_audit`. Thông số riêng từng máy (người thao tác mặc định, giao diện) chỉ lưu trên máy đó.

Tồn kho không lưu sẵn mà luôn được tính lại từ giao dịch, nên sửa/xóa một giao dịch cũ thì mọi số liệu phía sau tự đúng. Hệ thống không cho lưu giao dịch làm tồn âm hoặc vượt dung tích.

## Kiểm thử

```
node --test tests/*.test.js
```

Kiểm tra công thức thể tích với giá trị đã biết (ví dụ trụ ngang D 2.000 × L 4.000 đầu elip 2:1 = 14.660,8 L; đáy côn D 1.500, thân 2.000, côn 800 = 4.005,5 L), tính đối xứng V(h) + V(D − h), quy đổi ngược, barem, sổ cân đối ngày, trung bình tiêu thụ, FIFO, trạng thái cảnh báo, đọc số kiểu Việt Nam, và tính đúng đắn của dữ liệu mẫu. Phần kho chung kiểm tra ánh xạ dòng SQL đi và về, kế hoạch ghi chỉ gồm phần thay đổi, hai máy dùng chung nhận thay đổi của nhau, và lỗi khi ghi lên máy chủ thì số liệu không đổi.

## Hướng phát triển

- Xem nhật ký thay đổi (ai sửa gì, lúc nào) và quay lại thời điểm trước ngay trong ứng dụng, thay vì trong SQL Editor.
- Phân quyền theo vai trò (chỉ xem, ghi phiếu, quản trị) để giới hạn người được làm các thao tác lớn: xóa toàn bộ, nạp lại dữ liệu mẫu, khôi phục từ file.
- Đọc mức tự động từ cảm biến (radar/siêu âm/loadcell) qua cổng 4–20 mA/Modbus, ghi thẳng vào `kovanano_tx`.
- Hiệu chỉnh khối lượng riêng theo nhiệt độ.

## Nguồn tham khảo

- Neutrium — [Volume and wetted area of partially filled horizontal vessels](https://neutrium.net/articles/equipment/volume-and-wetted-area-of-partially-filled-horizontal-vessels/), [… vertical vessels](https://neutrium.net/equipment/volume-and-wetted-area-of-partially-filled-vessels/)
- NIST — [NBS Circular 416: tables for partially filled horizontal cylindrical tanks](https://nvlpubs.nist.gov/nistpubs/Legacy/circ/nbscircular416.pdf)
- P. Lutus — [Storage Container Mathematics](https://arachnoid.com/storage_container_mathematics/resources/storage_container_mathematics.pdf)
- [Omni Calculator — Tank volume](https://www.omnicalculator.com/construction/tank-volume)
- APG — [What is a tank strapping chart](https://apgsensors.com/what-is-a-tank-strapping-chart/); API — [Petroleum Measurement catalog (MPMS Ch. 2)](https://API.org/-/media/Files/Publications/2024-Catalog/2024-Petroleum-Measurement.pdf)
- BoA — [Phạm vi công nhận: ĐLVN 130:2004, ĐLVN 29-1:2004](https://www.boa.gov.vn/sites/default/files/072l0922dt-hc.pdf)
- HSA — [Wetstock reconciliation](https://hsa.ie/eng/your_industry/flammable_liquids_and_fuels_retail_stores_-_new/information_and_guidance/wetstock_reconcilliation.pdf); Transport Engineer — [Introduction to fuel stock reconciliation](https://www.transportengineer.org.uk/content/features/cameron-forecourts-introduction-to-fuel-stock-reconciliation)
- [Reorder point — Wikipedia](https://en.wikipedia.org/wiki/Reorder_point); Unleashed — [The reorder point formula](https://www.unleashedsoftware.com/blog/the-reorder-point-formula-everything-you-need-to-know/)
- MyTankInfo — [Modules](https://www.mytankinfo.com/modules)
- Industrial Monitor Direct — [Liquid stock traceability: commingling is not FIFO](https://industrialmonitordirect.com/blogs/knowledgebase/liquid-stock-traceability-commingling-is-not-fifo); Quality Assurance Magazine — [Strategies for bulk material traceability and recall](https://www.qualityassurancemag.com/article/-aib-cover-story--strategies-for-bulk-material-traceability-and-recall)
- Thiết kế giao diện: [ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) (phong cách Data-Dense Dashboard / Real-Time Monitoring, phông Fira Sans + Fira Code)
- Supabase — [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Realtime: Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)
- [Vercel — cấu hình vercel.json](https://vercel.com/docs/project-configuration); [Render — Static Sites](https://render.com/docs/static-sites)
