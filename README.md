# KovaNanoPro — Hệ thống kiểm tra nguyên liệu trong bồn

Trang web theo dõi nguyên liệu lỏng trong các bồn chứa khi sản xuất. Mọi số liệu lưu thẳng vào cơ sở dữ liệu PostgreSQL
(Supabase) qua máy chủ API; mọi máy đang mở trang thấy thay đổi ngay.

- **Mức bồn**: dung tích từng bồn, đang chứa bao nhiêu (kg, lít, mm, % dung tích), còn nạp được bao nhiêu; danh sách bồn lọc và sắp xếp theo từng cột như Excel.
- **Tổng quan**: chọn kỳ bằng lịch (từ ngày – đến ngày, lùi được nhiều năm) → khối **Tổng tồn kho trong kỳ** viết thành phép tính như báo cáo nhập – xuất – tồn: *Tồn đầu kỳ + Nạp vào − Xuất dùng ± Đo mức, điều chỉnh = Tồn cuối kỳ* (các số cộng lại khớp nhau và khớp dòng tổng của bảng; ghi rõ kỳ và số bồn được cộng), rồi bảng mọi bồn trong cơ sở dữ liệu (tồn đầu kỳ, nạp, xuất, điều chỉnh, đo mức ±, tồn cuối kỳ, mức cuối kỳ). File Excel ghi cùng phép tính ở phần đầu.
- **Màn hình giám sát**: mở ra là **Giám sát tổng** (mọi bồn), rồi lọc theo nhóm — Kiểm soát chất lỏng (mọi bồn trừ nhóm chất rắn), Kiểm soát chất rắn (bồn bột 214, 215, 501, 502, 600), Kiểm soát pasti (205 P3, 206 PC, 207 P6, 208 P5, 218 PD2, 219 PA) — và theo **Loại**: Lỏng, Bột, Tote, Phuy, Jumbo. Hình đúng loại bồn của xưởng (bồn 2/6/7/14/20/35/50/75 m³, cỡ tự nhập như 10 m³, tote, phuy, bao jumbo; mã gồm nhiều bồn thì mỗi bồn một thẻ), bồn to vẽ to, bồn nhỏ vẽ nhỏ theo thể tích, với mức chất lỏng trong ống thủy theo % dung tích thật, tồn kg, thể tích, nhãn trạng thái, ngưỡng cảnh báo; toàn màn hình cho TV xưởng. Bồn chưa chọn hình thì vẽ theo hình học bồn. Lựa chọn nằm trên địa chỉ trang (VD `#/monitor?group=liquid&kind=tote`).
- **Loại bồn** (Lỏng / Bột / Tote / Phuy / Jumbo): hiện trên thẻ bồn và trang chi tiết bồn, đổi ở nút **Sửa** của bồn. Chưa chọn thì tự theo hình bồn (tote → Tote, phuy → Phuy, jumbo → Jumbo) và nhóm (chất rắn → Bột), còn lại là Lỏng.
- **Một mã gồm nhiều bồn** (VD 117: 6m3 và 20m3 · 125: 20m3 và 14m3): trang của mã có nút **Thêm bồn** (bồn, tote hoặc phuy, bao nhiêu cũng được); mỗi bồn có nút **Sửa** (VD đổi 7m3 thành 10m3) và **Xóa** (có hỏi lại, xóa cùng giao dịch của bồn đó). Mỗi bồn là một bồn riêng ở mọi trang — phiếu nạp, xuất dùng, đo mức, điều chỉnh, tồn kho, %, còn nạp, ngưỡng cảnh báo, nút gạt, biểu đồ và lịch sử của bồn nào nằm ở bồn đó; bấm vào mã thì các bồn hiện cạnh nhau.
- **Bật / tắt dùng bồn** (mọi bồn, tote, phuy): nút gạt xanh ✓ / đỏ ✕ ở cột Trạng thái của bảng Bồn chứa, trên thẻ bồn ở Màn hình giám sát, ở trang chi tiết và form sửa bồn. Tắt thì bồn hiện **Không dùng** (hình mờ có dấu ✕ đỏ) và tạm ngưng cảnh báo; tồn kho, lịch sử giữ nguyên.
- **Ngưỡng cảnh báo** từng bồn (nút gạt ở cột Cảnh báo của bảng Bồn chứa, ở phiếu Đo mức hoặc form sửa bồn): nhập ngưỡng theo **kg** — ngay dưới ô tự hiện số kg đó bằng bao nhiêu % thể tích bồn; báo khi tồn dưới ngưỡng đó và khi bồn còn từ 5% thể tích trở xuống.
- **Quy cách nạp** từng mã: hàng về bằng phuy, tote hay bao jumbo, mỗi cái bao nhiêu kg (VD 101: 1 phuy = 200 kg; tote: 1 tote = 1.000 kg; bao jumbo: xưởng tự nhập số kg mỗi bao). Khai báo ở trang **Quy cách nạp** (menu Sổ kho: chọn bồn trước như Lịch sử nạp, có phần cách tính với số của bồn và bảng các mã đã khai báo) hoặc ngay trên phiếu Nạp; phiếu **Nạp** có ô **Số phuy** (Số tote, Số bao jumbo) cạnh ô số kg — chọn số phuy thì số kg tự điền, gõ kg thì số phuy tự hiện, cân thực tế lệch (780 kg của 4 phuy) vẫn ghi đủ cả hai — kèm dòng phần trống của bồn vừa bao nhiêu phuy / tote / bao. Phiếu cũ giữ đúng quy cách lúc nạp; Lịch sử nạp và file Excel có cột **Quy cách**. Công thức ở trang Hướng dẫn & công thức, mục 11.
- **Lần nạp còn trong bồn**: lượng còn lại của từng lần nạp (ước tính FIFO).
- **Lịch sử nạp** và **Tiêu thụ theo ngày**: chọn bồn trước (hàng nút 101, 102, …), đầu trang hiện bồn đó như trang chi tiết bồn; chọn từ ngày – đến ngày → các lần nạp của bồn (kèm tồn trước/sau, mức sau khi nạp), hoặc bồn đã dùng bao nhiêu mỗi ngày (sổ cân đối từng ngày). Cuối trang có bảng **lịch sử tất cả bồn** (mọi lần nạp / mọi phiếu xuất dùng của mọi bồn, cột Bồn, khoảng ngày riêng, dòng tổng, Xuất Excel), xem được cả khi chưa chọn bồn.
- **Bồn chứa**: dưới mã bồn ghi bồn loại nào (2m3, 14m3, Tote, Phuy…; mã gồm nhiều bồn thì mỗi dòng ghi bồn của dòng đó; chưa chọn thì ghi “chưa chọn loại bồn”), file Excel cũng vậy (VD “101 2m3”).
- **Nhật ký giao dịch** lọc theo bồn, loại và khoảng ngày; các bảng bấm tên cột để sắp xếp tăng dần, bấm lần nữa để giảm dần.
- **Hình dạng bồn** chọn bằng hình khi thêm / sửa bồn — tên như trong cơ sở dữ liệu (2m3, 6m3, 7m3, 14m3, 20m3, 35m3, 50m3, 75m3, Tote, Phuy, Jumbo), thể tích và chiều cao bồn tự điền theo loại (sửa được; Jumbo không có số sẵn: gõ sức chứa m³, không cần đường kính, chiều cao); cỡ khác thì gõ thẳng số m³ (VD 10 → **10m3**, hình bồn in đúng số đó). Bồn 2m3 điền cả đường kính 1,274 m (xưởng cho); loại khác đường kính do xưởng tự nhập: chưa có thì ô để trống, ghi “chưa có dữ liệu” — hệ thống không tự điền.
- **Điều chỉnh tồn**: chọn rõ *Tăng tồn* hoặc *Giảm tồn* rồi nhập lượng (kg / tấn / lít); nhật ký và Excel ghi “Điều chỉnh tăng” / “Điều chỉnh giảm”.
- **Giờ Việt Nam**: mọi ngày giờ trên trang (đồng hồ, bảng, phiếu, Excel) theo giờ Việt Nam (UTC+7), dù máy đặt múi giờ nào.
- **Đăng nhập dùng chung**: cả xưởng dùng một tài khoản (`KOVANL`), không cần tạo tài khoản cho nhân viên; máy chủ ghi nhật ký mọi lần thêm/sửa/xóa và quay được dữ liệu về một thời điểm trước.
- **Đo mức bồn** bằng bảng như Excel của xưởng: nhập chiều cao phần đo được (cm, từ miệng bồn xuống mặt chất lỏng) và tỉ trọng → phần còn lại = chiều cao bồn − h, khối lượng = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng, đơn vị tấn (cách tính xưởng chốt ngày 22/12/2026; phiếu cũ đã tính lại). Phiếu đo luôn tính theo đường kính, chiều cao đang lưu ở bồn: sửa hai số này (nút Sửa hoặc ngay trong phiếu) thì các phiếu Đo mức đã ghi của bồn tính lại theo số mới trong cùng lần lưu — trước khi lưu trang báo số phiếu sẽ tính lại (từ 23/12/2026; ngày đó mọi phiếu đo đã ghi được tính lại theo số xưởng vừa nhập đủ). Bảng có ô chiều cao bồn (điền sẵn số đã lưu, sửa được, lưu vào bồn; chưa có thì phải nhập); ô chiều cao đo được không giới hạn — đo tới hoặc sâu hơn đáy bồn là 0 tấn, không ra số âm; bồn chưa có đường kính thì nhập ngay trong phiếu, số vừa nhập lưu luôn vào bồn.
- **Bồn Jumbo** (hàng để nguyên trong bao jumbo): phiếu **Đo mức** là **đếm bao** — khối lượng = số bao nguyên × kg mỗi bao + kg bao đang dùng dở (VD 3 × 1.000 + 250 = 3.250 kg). Kg mỗi bao điền sẵn theo quy cách nạp bao jumbo; chưa có thì nhập ngay trên phiếu, phiếu hỏi lưu luôn vào quy cách nạp. Không cần đường kính, chiều cao.
- Cảnh báo dưới ngưỡng / gần hết / vượt mức nạp, cảnh báo chênh lệch khi đo mức; xuất Excel (.xlsx) mọi báo cáo theo **một mẫu báo cáo chuẩn** (logo và tên KovaNanoPro, phần đầu văn bản, tên báo cáo, bảng có STT với đúng các cột như trên web, dòng tổng, chỗ ký, in A4 ngang); **máy chủ tự sao lưu toàn bộ dữ liệu mỗi ngày** (giữ 1 năm — 365 bản), vẫn tải/khôi phục được bằng file .json; giao diện sáng theo nhận diện KOVA (mặc định) và giao diện tối; dùng được trên máy tính, máy tính bảng, điện thoại.

## Trang web

| | Địa chỉ |
|---|---|
| Giao diện (Vercel) | https://kova-nl.vercel.app |
| Máy chủ API (Render) | https://kova-nl-api.onrender.com — kiểm tra: `/api/health` |
| Cơ sở dữ liệu | PostgreSQL trên Supabase (chỉ máy chủ API kết nối) |

Máy chủ dùng gói miễn phí của Render: sau 15 phút không ai dùng thì "ngủ", lần mở trang tiếp theo chờ khoảng 1 phút.

## Cấu trúc

```
frontend/          giao diện: HTML/CSS/JavaScript thuần, không cần build (Vercel phục vụ thư mục này)
  js/config.js       địa chỉ máy chủ API
  js/api.js          đăng nhập, gọi API, kênh cập nhật tức thì (SSE)
  js/store.js        số liệu đang mở: đọc/ghi qua máy chủ, nhận thay đổi của máy khác
  js/calc.js         công thức: hình học bồn, các bồn của một mã, sổ kho, tiêu thụ, nhóm giám sát, ngưỡng cảnh báo
  js/paint-fx.js     hiệu ứng sơn bóng (WebGL) cho dải sơn ở thanh trên, chuyển từ React Bits "Metallic Paint"
  js/pages/          các trang (tổng quan, giám sát, bồn, nạp, tiêu thụ, quy cách nạp, nhật ký, hướng dẫn;
                     tài khoản & máy chủ, cài đặt & sao lưu không có trên menu: #/account, #/settings)
  assets/tanks/      hình các loại bồn (WebP nền trong) cho màn hình giám sát
  third-party/       giấy phép mã bên thứ ba (React Bits: MIT + Commons Clause)
  tests/             kiểm thử Node: công thức, đồng bộ dữ liệu
backend/           máy chủ API NestJS: đăng nhập, tài khoản, dữ liệu kho, cập nhật tức thì, sao lưu mỗi ngày, migration
  test/              kiểm thử trên PostgreSQL tạm
database/
  migrations/        file SQL cấu trúc cơ sở dữ liệu (máy chủ tự chạy khi khởi động)
  HUONG_DAN_SUPABASE.md
docs/              KIEN_TRUC.md (kiến trúc), TRIEN_KHAI.md (triển khai), API.md
render.yaml        dịch vụ API trên Render · vercel.json: trang web trên Vercel · .github/workflows/ci.yml: kiểm thử tự động
```

## Chạy trên máy

```bash
cd backend && cp .env.example .env   # đặt DATABASE_URL (PostgreSQL trên máy thêm ?sslmode=disable) và ADMIN_PASSWORD
npm ci && npm run dev                # API ở http://localhost:8000, tự chạy migration, tạo tài khoản quản trị KOVANL

cd frontend && npx serve -l 5500 .   # mở http://localhost:5500 (tự gọi API trên máy)
```

Đăng nhập `KOVANL` với mật khẩu đã đặt ở `ADMIN_PASSWORD` — cả xưởng dùng chung tài khoản này.

Khi dùng thật:

1. **Bồn chứa → bấm mã bồn → Sửa**: 38 mã bồn có sẵn (101–126, 205–208, 214, 215, 218, 219, 338, 501, 502, 600; 117 và 125 gồm 2 bồn nên bảng có 40 bồn), đã gán loại bồn theo
   xưởng, dung tích, chiều cao điền sẵn theo loại (bảng ở mục **Cách tính**; 113, 115, 122 chưa chọn loại: bấm hình ở mục **Hình dạng bồn**,
   hoặc gõ số m³); sửa lại theo bồn thật như bảng Đo mức (thể tích V m³, chiều cao m) và nhập **đường kính D** (m) — bồn nào xưởng chưa nhập thì để trống; mã nào có thêm bồn, tote, phuy thì bấm **Thêm bồn** ở trang của mã;
   đổi **Nhóm giám sát** nếu bồn không thuộc nhóm mặc định; bật
   cảnh báo (nút gạt ở cột **Cảnh báo** của bảng Bồn chứa) nếu cần báo sớm; bồn, tote, phuy nào không dùng thì gạt tắt ở
   cột **Trạng thái**; mã nào nhận hàng theo phuy, tote, bao jumbo thì khai báo ở trang **Quy cách nạp** (menu Sổ kho).
2. **Đo mức** từng bồn một lần để ghi tồn đầu kỳ.
3. Hằng ngày: ghi **Nạp** khi nhận hàng (theo kg, tấn, lít; đã khai báo quy cách thì chọn được luôn số phuy / tote / bao jumbo), **Xuất dùng** khi lấy cho sản xuất; **Điều chỉnh** khi cần sửa tồn sổ sách
   (chuyển bồn, hư hỏng, lấy mẫu…); **Đo mức** khi cần đối chiếu (nếu đo định kỳ thì nên cùng một giờ mỗi ngày). Bốn nút
   này nằm trên thanh trên cùng.

## Triển khai

Đẩy lên nhánh `main` là Vercel (giao diện) và Render (máy chủ API, chạy migration mới) tự cập nhật. Tạo máy chủ API lần
đầu: [Deploy to Render](https://render.com/deploy?repo=https://github.com/Nvda06042005/Kiem-tra-nguyen-lieu) (điền
`DATABASE_URL` và `ADMIN_PASSWORD`). Cài lần đầu, biến môi trường, giới hạn gói miễn phí và xử lý sự cố:
[docs/TRIEN_KHAI.md](docs/TRIEN_KHAI.md). Cơ sở dữ liệu, nhật ký, quay dữ liệu
về thời điểm trước, lấy lại quyền quản trị: [database/HUONG_DAN_SUPABASE.md](database/HUONG_DAN_SUPABASE.md).

## Cách tính

Kích thước tính bằng mm, thể tích bằng lít (1 L = 1.000.000 mm³), khối lượng bằng kg, tỉ trọng bằng kg/L (= g/cm³ = tấn/m³); R = D/2, h là chiều cao chất lỏng tính từ điểm thấp nhất của bồn.

| Bồn | Thể tích chất lỏng V(h) |
|---|---|
| Trụ đứng, đáy phẳng | π·R²·h |
| Đáy côn cao h<sub>c</sub>, cửa xả bán kính r₀ (h ≤ h<sub>c</sub>) | π·[r₀²·h + r₀·k·h² + k²·h³/3], k = (R − r₀)/h<sub>c</sub>; phần trên cộng π·R²·(h − h<sub>c</sub>) |
| Đáy elip/bán cầu sâu z (h ≤ z) | π·R²·h²·(3z − h)/(3z²); elip 2:1: z = D/4, bán cầu: z = D/2 |
| Trụ nằm ngang, thân dài L | L·[R²·arccos((R − h)/R) − (R − h)·√(2Rh − h²)] |
| Mỗi đầu bồn nằm ngang | C·(π/6)·h²·(3R − h); C = 0,5 (elip 2:1), 1 (bán cầu), 0,30939 (chỏm cầu ASME F&D, gần đúng), 2z/D (tự nhập độ sâu) |
| Hộp chữ nhật / IBC | L·W·h |
| Theo bảng hiệu chuẩn (chiều cao → lít) | Nội suy tuyến tính giữa hai dòng: V₁ + (V₂ − V₁)·(h − h₁)/(h₂ − h₁) |

Số mặc định của các loại bồn (số đo ngày 21/12/2026; chiều cao từ miệng bồn tới đáy; đường kính bồn 2m3 xưởng cho ngày 22/12/2026, loại
khác xưởng tự nhập cho từng bồn — ngày 23/12/2026 xưởng đã nhập đủ ở trang web). Số đang lưu ở từng bồn xem ở bảng Bồn chứa (cột Đường
kính, Chiều cao bồn) hoặc bảng “Kích thước bồn của xưởng” ở trang Hướng dẫn & công thức (gộp theo loại bồn):

| Loại bồn | 2m3 | 6m3 | 7m3 | 14m3 | 20m3 | 50m3 | 35m3, 75m3, Tote, Phuy |
|---|---|---|---|---|---|---|---|
| Thể tích (m³) | 2,1 | 6 | 7,2 | 14 | 20 | 50 | 35 · 75 · 1 · 0,2 |
| Chiều cao (m) | 1,85 | 2,1 | 2,5 | 4,94 | 4,4 | 5,8 | chưa có |
| Đường kính (m) | 1,274 | chưa có | chưa có | chưa có | chưa có | chưa có | chưa có |

Bảng Đo mức: phần còn lại = chiều cao bồn − h, khối lượng = 3,14 × r × r × phần còn lại × tỉ trọng. Bồn 2m3 (đường kính 1,274 m,
cao 1,85 m) đầy tới miệng chứa 2,357 m³ — hơn 2,1 m³ — nên đo trống dưới khoảng 20 cm thì ra trên 100%.

Jumbo (bao jumbo) không có số mặc định: sức chứa (m³) và kg mỗi bao do xưởng nhập; đo mức bằng đếm bao — khối lượng = số bao
nguyên × kg mỗi bao + kg bao đang dùng dở, % = khối lượng ÷ tỉ trọng ÷ sức chứa × 100 (tỉ trọng chưa có thì 1).

Form bồn chỉ nhập bồn trụ đứng (thể tích V, đường kính D, chiều cao); các công thức trụ nằm ngang, hộp, bảng
hiệu chuẩn vẫn dùng cho bồn đã nhập theo các dạng đó từ trước. Quy đổi ngược thể tích → chiều cao: chia đôi (bisection)
trên V(h), hoặc nội suy ngược trên bảng hiệu chuẩn. Khối lượng = V × tỉ trọng
(tỉ trọng của lần đo mức gần nhất của bồn; chưa đo thì 1 kg/L).

Sổ kho của mỗi bồn ghi theo sự kiện (nạp +, xuất −, điều chỉnh ±, đo mức = đặt tồn bằng số đo thực tế):

- Chênh lệch đo = số đo thực tế − tồn sổ sách (lần đo đầu tiên là tồn đầu kỳ).
- Tồn cuối kỳ = Tồn đầu kỳ + Nạp − Xuất đã ghi ± Điều chỉnh ± Đo mức (lần đo đầu tiên + các chênh lệch đo).
- **Đã dùng** (Tổng quan, Tiêu thụ theo ngày) = tổng các phiếu Xuất dùng đã ghi trong kỳ; chênh lệch khi đo mức hiện riêng ở
  cột **Đo mức ±** (lượng hao hụt chưa ghi nhận không cộng vào lượng đã dùng).
- **Còn nạp được** = dung tích × mức nạp tối đa (%) − thể tích hiện tại.
- **Cảnh báo** (bồn đã bật nút gạt): **Dưới ngưỡng** khi tồn ≤ số kg đã đặt (`% thể tích = kg ÷ (dung tích × tỉ trọng) × 100`); **Gần hết** khi bồn còn ≤ 5% dung tích.
  Bồn chưa bật thì không báo mức thấp.

Ngày sản xuất có thể bắt đầu từ một giờ khác 0:00 (trang Cài đặt `#/settings`, không có trên menu). Giải thích đầy đủ và trạng thái cảnh báo: trang **Hướng dẫn & công thức** trong ứng dụng.

## Dữ liệu

| Bảng | Nội dung |
|---|---|
| `kovanano_materials` | `id, code, name, density, lead_time_days, safety_days, note` — chỉ giữ dữ liệu cũ; giao diện không còn trang Nguyên liệu |
| `kovanano_tanks` | `id, code, name, material_id, location, shape (vcyl/hcyl/rect/table), geometry {D, H, L, W, bottom, coneH, coneD, dishZ, heads, headZ, table}, max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra` — `ref_height_mm` là chiều cao bồn (mm; 0 = theo loại bồn), `extra` (JSON) giữ loại bồn `models`, nhóm giám sát `group`, loại `kind`, ngưỡng cảnh báo `alert {on, kg, unit}`, bồn không dùng `active: false`, các bồn của mã gồm nhiều bồn `parts [{n, kind, off, capL, D, H, alert}, …]` |
| `kovanano_tx` | giao dịch `refill / usage / measure / adjust`: `tank_id, ts, qty_kg, qty_l, measured_kg, height_mm, volume_l, density, material_id, lot, supplier, doc_no, batch_no, product, reason, operator, note, extra` + `created_by`, `inserted_at` do máy chủ ghi; phiếu của mã gồm nhiều bồn có `extra.part` = số của bồn trong mã |
| `kovanano_settings` | thông số dùng chung: tên nhà máy, giờ bắt đầu ngày sản xuất, ngưỡng chênh lệch đo |
| `kovanano_users`, `kovanano_audit` | tài khoản; nhật ký mọi lần thêm/sửa/xóa |
| `kovanano_backups` | sao lưu tự động mỗi ngày (toàn bộ dữ liệu kho, nén gzip, giữ 365 bản ≈ 1 năm, tối đa 250 MB) |

Tồn kho không lưu sẵn mà luôn được tính lại từ giao dịch, nên sửa/xóa một giao dịch cũ thì mọi số liệu phía sau tự đúng.
Hệ thống không cho lưu giao dịch làm tồn âm hoặc vượt dung tích. Chi tiết: [docs/KIEN_TRUC.md](docs/KIEN_TRUC.md), [docs/API.md](docs/API.md).

## Kiểm thử

```bash
cd frontend && npm test   # công thức, ánh xạ dữ liệu, hai máy cùng ghi
cd backend && npm test    # migration, đăng nhập, quyền, ghi dữ liệu, cập nhật tức thì — trên PostgreSQL tạm
```

Kiểm tra công thức thể tích với giá trị đã biết (ví dụ trụ ngang D 2.000 × L 4.000 đầu elip 2:1 = 14.660,8 L; đáy côn D 1.500, thân 2.000, côn 800 = 4.005,5 L), tính đối xứng V(h) + V(D − h), quy đổi ngược, bảng hiệu chuẩn, thêm / sửa / xóa bồn trong một mã, sổ cân đối ngày, tổng hợp theo kỳ, FIFO, nhóm giám sát, ngưỡng cảnh báo, bật / tắt dùng bồn, đọc số kiểu Việt Nam. Máy chủ: migration trên cơ sở dữ liệu trống và từ chối file bị sửa, mật khẩu tạm bắt đổi, khóa tài khoản đăng xuất ngay, vai trò chỉ xem không ghi được, ghi nhiều bảng trong một transaction, sự kiện cập nhật tức thì. GitHub Actions chạy cả hai mỗi lần đẩy mã.

## Hướng phát triển

- Xem nhật ký thay đổi (ai sửa gì, lúc nào) và quay lại thời điểm trước ngay trong ứng dụng, thay vì trong SQL Editor.
- Đọc mức tự động từ cảm biến (radar/siêu âm/loadcell) qua cổng 4–20 mA/Modbus, gửi vào API.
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
- Thiết kế giao diện: theo nhận diện KOVA trên [kovapaint.com](https://kovapaint.com/) và [kovapaint.com.vn](https://www.kovapaint.com.vn/) — logo bầu dục đỏ, đỏ KOVA `#d62027`, chữ đen `#151213`, nút bo tròn; phông [Google Sans Flex](https://github.com/googlefonts/googlesans-flex) và Fira Code (SIL OFL 1.1, xem `frontend/assets/fonts/OFL.txt`); tham khảo [ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) (phong cách Minimalism / Swiss). Nền sơn (dải sơn ướt và giọt sơn, `frontend/assets/paint-*.svg`) do dự án tự vẽ bằng SVG:
  đậm ở màn hình đăng nhập và đáy thanh bên (dưới menu), mờ sau vùng số liệu để không lấn chữ và số. Dải sơn bóng dọc
  mép dưới thanh trên dùng hiệu ứng [Metallic Paint của React Bits](https://github.com/DavidHDev/react-bits) (MIT + Commons
  Clause, xem `frontend/third-party/react-bits/`), tham khảo cách dùng trong dự án DATN-2026. Logo KOVA là thương hiệu của KOVA, dùng trong công cụ nội bộ.
  Hình các loại bồn (`frontend/assets/tanks/`) lấy từ hình xưởng cung cấp: bỏ mức nước vẽ sẵn trong ống thủy để trang
  vẽ mức thật lên trên; hình bồn 7 m³ dựng từ hình bồn 6 m³ (đổi số trên thân bồn).
- [NestJS](https://docs.nestjs.com/); [node-postgres](https://node-postgres.com/); MDN — [Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- Supabase — [Connect to your database (Session pooler)](https://supabase.com/docs/guides/database/connecting-to-postgres), [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Vercel — cấu hình vercel.json](https://vercel.com/docs/project-configuration); Render — [Blueprint (render.yaml)](https://render.com/docs/blueprint-spec), [Deploy for Free](https://render.com/docs/free)
