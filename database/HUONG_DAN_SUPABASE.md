# Cơ sở dữ liệu PostgreSQL (Supabase) và migration

Chỉ máy chủ API (`backend/`) kết nối cơ sở dữ liệu, bằng biến `DATABASE_URL` (chuỗi **Session pooler** của Supabase —
cách lấy ở `docs/TRIEN_KHAI.md`). Trang web không có khóa hay quyền gì với cơ sở dữ liệu.

## Migration

Mỗi thay đổi cấu trúc là một file SQL trong `database/migrations/`, đặt tên `NNN_ten_thay_doi.sql` (số tăng dần).
Máy chủ API **tự chạy các file chưa chạy mỗi lần khởi động** (khi Render triển khai bản mới), theo thứ tự số:

- Tất cả file chưa chạy được chạy trong **một transaction**: lỗi một file thì không file nào được áp dụng, máy chủ báo lỗi
  trong log và không mở dịch vụ với cấu trúc dở dang.
- Bảng `kovanano_schema_migrations` lưu tên và mã kiểm tra (SHA-256) của từng file đã chạy. **Không sửa hay xóa file đã chạy**:
  nội dung khác đi thì máy chủ từ chối khởi động. Cần đổi gì thì viết file mới.
- File mới phải có số lớn hơn mọi file đã chạy (chèn số nhỏ hơn vào giữa sẽ bị từ chối).
- Nhiều máy chủ khởi động cùng lúc thì xếp hàng trên một khóa (advisory lock), không chạy trùng.

```bash
cd backend
npm run build
npm run migrate -- new them_cot_ghi_chu   # tạo database/migrations/006_them_cot_ghi_chu.sql
npm run migrate -- check                   # kiểm tra tên/thứ tự file (không cần cơ sở dữ liệu)
npm run migrate -- status                  # xem file nào đã chạy trên DATABASE_URL (chỉ đọc)
npm run migrate -- up                      # chạy ngay các file còn thiếu (máy chủ cũng tự chạy khi khởi động)
```

Viết SQL chạy được cả trên PostgreSQL thường (kiểm thử dùng PostgreSQL tạm) lẫn Supabase; phần riêng của Supabase
(`auth`, `anon`, `authenticated`, `supabase_realtime`) phải kiểm tra tồn tại trước khi động tới. Bảng mới: bật RLS,
không tạo chính sách (chỉ máy chủ API truy cập), và thêm trigger nhật ký nếu là dữ liệu kho.

| File | Nội dung |
|---|---|
| `001_core_tables.sql` | Nguyên liệu, bồn, giao dịch, thông số dùng chung; trigger ghi người sửa / thời điểm. |
| `002_audit_log.sql` | Nhật ký `kovanano_audit`, hàm `kovanano_rollback_to`, view `kovanano_tank_stock` (bản đầu, 010 thay). |
| `003_user_accounts.sql` | Tài khoản `kovanano_users` (vai trò admin / operator / viewer). |
| `004_api_only_access.sql` | Gỡ phần của bản cũ dùng Supabase trực tiếp (kho JSON, Supabase Auth, Realtime, quyền anon/authenticated). |
| `005_fresh_start.sql` | Xóa dữ liệu các bản trước (còn trong nhật ký), tạo sẵn 26 bồn 101–126 (112, 124, 126 mã FM). |
| `006_tank_models.sql` | Gán loại bồn (hình trên màn hình giám sát) cho các bồn có sẵn, lưu ở `extra.models` (117 và 125 gồm 2 bồn; 113, 115, 122 để trống); tạo thêm 6 bồn 205–208 (14 m³), 218, 219 (7 m³). Bồn đã chọn loại hoặc đã có mã đó thì giữ nguyên. |
| `007_daily_backups.sql` | Bảng `kovanano_backups`: máy chủ tự sao lưu toàn bộ dữ liệu kho mỗi ngày (JSON nén gzip, giữ 365 bản ≈ 1 năm, tối đa 250 MB). Bật RLS, không có chính sách, không gắn trigger nhật ký (không phải dữ liệu kho). |
| `008_solid_tanks_214_215.sql` | Thêm bồn 214, 215 (nhóm Kiểm soát chất rắn) với kích thước mặc định; bồn cùng mã đã có thì không thêm lại. |
| `009_admin_display_name_cr.sql` | Đổi tên hiển thị của tài khoản quản trị dùng chung từ “Quản trị viên” thành “CR” (tài khoản đã tự đặt tên khác giữ nguyên; đổi lại ở trang `#/account` → Tên hiển thị). |
| `010_tank_stock_per_tank.sql` | View `kovanano_tank_stock` tính lại theo **từng bồn** (mã gồm nhiều bồn như 117, 125 hoặc mã đã thêm bồn: mỗi bồn một dòng), số liệu như trên trang web; sửa chú thích của bảng sao lưu. Không đổi dòng dữ liệu nào. |
| `011_powder_tanks_501_502_600.sql` | Bồn bột: thêm bồn 501 (35 m³), 502 (50 m³), 600 (75 m³); bồn 214, 215 thành bồn 50 m³; cả năm thuộc nhóm Kiểm soát chất rắn, loại Bột. Đường kính, thể tích đo thật đã nhập thì giữ; mã đã gồm nhiều bồn thì không đổi; không động tới giao dịch. Tự kiểm tra ở cuối: sai thì hủy cả lô. |
| `012_volume_by_tank_type.sql` | Bồn chưa ai nhập kích thước (đang chung số tạm 1,696 m³) lấy dung tích theo loại: 2m3 = 2 m³, 6m3 = 6 m³, 7m3 = 7 m³, 14m3 = 14 m³, tote = 1 m³, phuy = 0,2 m³. Bồn đã nhập số, bồn chưa chọn loại (113, 115, 122), mã 2 bồn và bồn đang có tồn nhiều hơn cỡ bồn giữ nguyên; không động tới giao dịch. Tự kiểm tra ở cuối như 011. |
| `013_refill_pack_spec.sql` | **Quy cách nạp**: view `kovanano_refill_specs` (quy cách nạp của từng mã bồn: phuy hay tote, kg mỗi cái, số cái trên một pallet); điền sẵn bồn 101 = 1 pallet = 4 phuy × 200 kg = 800 kg (101 đã có quy cách hợp lệ thì giữ); chú thích cột `extra` của bồn, `unit` và `input` của giao dịch. Không đổi giao dịch nào. Tự kiểm tra ở cuối. |
| `014_refill_spec_formula.sql` | View `kovanano_refill_specs` thêm cột `formula`: cách tính khối lượng nạp của từng mã (VD `Khối lượng nạp = số pallet × 800 kg hoặc số phuy × 200 kg`); chú thích view ghi công thức và chỗ khai báo trên trang web (trang **Quy cách nạp** trong menu Sổ kho). Các cột cũ giữ nguyên, không đổi dòng dữ liệu nào. Tự kiểm tra ở cuối. |
| `015_refill_spec_without_pallet.sql` | Quy cách nạp **bỏ pallet**, chỉ còn phuy hay tote và số kg mỗi cái: xóa `per` (số phuy một pallet) khỏi quy cách của các mã đã khai báo (VD 101: 1 phuy = 200 kg); view `kovanano_refill_specs` bỏ cột `per_pallet`, `pallet_kg`; sửa chú thích cột `extra`, `unit`, `input`. Không đổi giao dịch nào: phiếu đã ghi theo pallet giữ nguyên, trang web đọc ra số phuy. Tự kiểm tra ở cuối. |
| `016_refill_slip_drum_count.sql` | Phiếu Nạp nhập kg và **chọn luôn số phuy / tote**: sửa chú thích cột `unit`, `input` của giao dịch theo cách ghi mới (`qty_kg` là số kg thật, số phuy ở `input`). Không đổi dòng dữ liệu nào. |
| `017_clear_all_slips.sql` | Yêu cầu ngày 21/12/2026: **xóa hết phiếu** (Đo mức, Nạp, Xuất, Điều chỉnh) đã lưu tới 16:41 hôm đó để mọi bồn về 0. Danh sách bồn, thể tích, đường kính, quy cách nạp, ngưỡng cảnh báo và phiếu nhập sau đó giữ nguyên. Phiếu đã xóa còn trong nhật ký (xem **Lấy lại phiếu đã xóa** bên dưới); thiếu bản sao thì hủy cả lô. |
| `018_tank_heights.sql` | **Chiều cao bồn** theo số đo của xưởng ngày 21/12/2026 (từ miệng bồn tới đáy): 2,1 m³ = 1,85 m · 6 m³ = 2,1 m · 7,2 m³ = 2,5 m · 14 m³ = 4,94 m · 20 m³ = 4,4 m · 50 m³ = 5,8 m, ghi vào cột `ref_height_mm` (mm; mã gồm nhiều bồn: `extra.parts[].H`). Bồn 2m3 còn để đúng 2 m³ thành 2,1 m³, 7m3 còn để đúng 7 m³ thành 7,2 m³; thể tích khác và đường kính đã nhập thì giữ. View `kovanano_tank_stock` thêm cột `height_m`. 35m3, 75m3, tote, phuy chưa có số đo. Không động tới phiếu. Tự kiểm tra ở cuối. |
| `019_diameters_not_entered.sql` | **Đường kính do xưởng tự nhập** (yêu cầu ngày 21/12/2026): bồn nào còn mang số tạm 1,2 m từ lúc tạo mà nhật ký không có lần nào người dùng nhập thì ghi đúng là **chưa có đường kính** (`extra.noD = true`; mã gồm nhiều bồn: bỏ `D` ở `extra.parts[]`). Đường kính đã nhập trên trang web giữ nguyên; thể tích, chiều cao, phiếu không đổi. View `kovanano_tank_stock` thêm cột `diameter_m` (trống = chưa có). Tự kiểm tra ở cuối. |
| `020_tank_104_like_2m3.sql` | Yêu cầu ngày 22/12/2026: **bồn 104 giống các bồn 2m3 (2,1 m³) khác** — chép hình dạng, kích thước, chiều cao, loại bồn và có / chưa có đường kính của nhóm bồn 2m3 đông nhất sang bồn 104 (bỏ đường kính 1,274 m nhập từ trước). Mã, nhóm, loại, ngưỡng cảnh báo, bật / tắt, quy cách nạp và phiếu giữ nguyên (tự kiểm tra tồn kg, số phiếu). |
| `021_tank_2m3_diameter_1274.sql` | Yêu cầu ngày 22/12/2026: **mọi bồn 2,1 m³ có đường kính 1,274 m, cao 1,85 m** (số xưởng cho, không riêng bồn 104): `geometry.D` = 1274, thân trụ tính lại để thể tích vẫn 2,1 m³, bỏ `extra.noD`; bồn 2,1 m³ trong mã gồm nhiều bồn ghi ở `extra.parts`. Phần dưới bồn là đáy côn, trang web tự tính từ ba số này. Thể tích, ngưỡng cảnh báo, bật / tắt, quy cách nạp, tồn kg và phiếu giữ nguyên (tự kiểm tra). |
| `022_tank_stock_column_notes.sql` | Ngày 22/12/2026, kiểm tra lại cách tính **phần trăm và số ký còn**: view `kovanano_tank_stock` tính đúng như trang web. Migration này chỉ thêm **ghi chú cách tính** cho các cột `volume_m3`, `balance_kg` (lần đo gần nhất + nạp − xuất ± điều chỉnh sau đó), `balance_l` (= kg ÷ tỉ trọng), `fill_pct` (= thể tích đang chứa ÷ thể tích bồn × 100), `density`, `last_measure_kg`. Không đổi dòng dữ liệu nào. |
| `023_recalc_cone_measures.sql` | Ngày 22/12/2026 xưởng chọn **Tính lại số đo cũ**: phiếu Đo mức (bảng đo) của **bồn 2,1 m³** ghi trước khi có công thức đáy côn (3667f51), đo sâu hơn 154,73 cm (vào đáy côn), được tính lại theo công thức mới — cùng thể tích V, đường kính D, h, tỉ trọng ghi trong phiếu và chiều cao bồn 1,85 m. VD bồn 107 đo 160 cm: 61,417 kg → 72,426 kg, mức 250 mm. Đổi 3 cột `measured_kg`, `volume_l`, `height_mm` của đúng các phiếu đó (có trong `kovanano_audit`, lấy lại được); phiếu đo trong thân trụ, đo tới đáy bồn, phiếu khác và bồn khác giữ nguyên (tự kiểm tra, sai thì hủy cả lô). |
| `024_tank_338_20m3.sql` | Yêu cầu ngày 22/12/2026: **bồn 338 là loại 20m3**. Chưa có bồn 338 thì thêm mới ("Bồn 338", nhóm Lỏng); đã có (thêm ở nút **Thêm bồn**) thì đổi thành 20m3, đúng như bấm Sửa → chọn hình 20m3 → Lưu trên trang web: `extra.models` = `["20m3"]`, bồn trụ đứng 20 m³, chiều cao bồn `ref_height_mm` = 4400 (4,4 m); đường kính xưởng đã nhập thì giữ, chưa nhập thì để trống (`extra.noD`, “chưa có dữ liệu”); thân trụ `geometry.H` tính lại cho đủ 20 m³, giữ kiểu đáy. Giữ nguyên tên, ngưỡng cảnh báo, bật / tắt dùng bồn, nhóm giám sát, quy cách nạp và mọi phiếu (tồn kg không đổi, % tính lại theo 20.000 L). Mã 338 gồm nhiều bồn thì không đổi. Tự kiểm tra trên view `kovanano_tank_stock`, sai thì hủy cả lô. |
| `025_measure_sheet_tank_height.sql` | Yêu cầu ngày 22/12/2026: bảng **Đo mức** có ô **Chiều cao bồn** (m) — điền sẵn số đã lưu, sửa được ngay trong bảng, số mới lưu vào bồn (`ref_height_mm`; mã gồm nhiều bồn: `extra.parts[].H`) cùng kết quả đo, phiếu ghi thêm `input.H`; ô **chiều cao phần đo được** không còn giới hạn ở chiều cao bồn (xưởng đo từ trên cao xuống, có lúc hơn 185 cm): đo tới hoặc sâu hơn đáy bồn thì `measured_kg` = 0, không ra số âm. Migration này chỉ sửa chú thích hai cột `kovanano_tx.input` và `kovanano_tanks.ref_height_mm`; không đổi dòng dữ liệu nào (tự kiểm tra, sai thì hủy cả lô). |
| `026_measures_by_remaining_height.sql` | Ngày 22/12/2026 xưởng chốt **cách tính bảng Đo mức**: phần còn lại = chiều cao bồn − số đo h (h đo từ miệng bồn xuống mặt chất lỏng), khối lượng = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng — VD bồn cao 2,1 m đo 180 cm → còn 30 cm. Thay công thức Excel cũ V × tỉ trọng − 3,14 × r × r × h × tỉ trọng (và đáy côn). Xưởng chọn **Tính lại phiếu cũ**: mọi phiếu đo bằng bảng (`input.mode = sheet`) được tính lại `measured_kg`, `volume_l`, `height_mm` (= phần còn lại × 10) theo đường kính, số đo, tỉ trọng ghi trong phiếu và chiều cao bồn (`input.H`, chưa có thì chiều cao hiện tại của bồn); phiếu của bồn chưa có chiều cao, phiếu kiểu khác, phiếu nạp / xuất / điều chỉnh giữ nguyên; mỗi dòng sửa có trong `kovanano_audit`. VD bồn 2,1 m³, tỉ trọng 1: đo 100 cm 825,885 → 1.082,997 kg. Sửa chú thích các cột `kovanano_tx.input`, `measured_kg`, `volume_l`, `height_mm` và `kovanano_tank_stock.fill_pct` (có thể hơn 100: bồn 2,1 m³ đầy tới miệng chứa 2,357 m³), `last_measure_kg`. Tự kiểm tra: phiếu khác không đổi. |
| `027_tank_type_column_note.sql` | Yêu cầu ngày 23/12/2026: bảng **Bồn chứa** trên trang web ghi **loại bồn** ở dòng nhỏ dưới mã bồn cho mọi bồn (2m3, 6m3, 14m3, Tote, Phuy…; bồn pasti ghi thêm tên gọi, VD “P5 · 14m3”; chưa chọn loại thì ghi “chưa chọn loại bồn”), giống các mã gồm nhiều bồn (VD 125 có dòng 14m3); trang **Lịch sử nạp** và **Tiêu thụ** có bảng lịch sử tất cả bồn ở cuối trang. Migration này chỉ thêm **chú thích** cho cột `size` của view `kovanano_tank_stock` (loại bồn; trống = chưa chọn) và bổ sung chú thích của view; không đổi dòng dữ liệu nào (tự kiểm tra, sai thì hủy cả lô). |
| `028_recalc_measures_tank_numbers.sql` | Ngày 23/12/2026 xưởng đã nhập đủ đường kính, chiều cao các bồn ở trang web và yêu cầu “cập nhật công thức lại”: mọi phiếu **Đo mức** bằng bảng được **tính lại theo đường kính, chiều cao đang lưu ở bồn** (cột `diameter_m`, `height_m` của view `kovanano_tank_stock` — đúng số trang web dùng), cách tính như 026: phần còn lại = chiều cao bồn − h, khối lượng = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng. Giữ số đo h, tỉ trọng, V của phiếu; ghi lại `measured_kg`, `volume_l`, `height_mm` và `input.D`, `input.H` (số trong phiếu lệch số của bồn không quá 0,5 mm thì giữ). Không đổi: phiếu đã đúng số, phiếu của bồn chưa đủ hai số, phiếu nhập kiểu khác, phiếu nạp / xuất / điều chỉnh. Sửa chú thích cột `input`, `measured_kg` của `kovanano_tx`. Tự kiểm tra (sai thì hủy cả lô), báo danh sách phiếu đã tính lại trong nhật ký Render; mỗi dòng sửa có trong `kovanano_audit` (lấy lại được). Từ bản này trang web tự tính lại phiếu đo cũ của bồn mỗi khi sửa đường kính / chiều cao bồn, ghi cùng lần lưu bồn. |
| `029_jumbo_bags.sql` | Yêu cầu ngày 25/12/2026 (“thêm cách đo nguyên liệu là jumbo”; xưởng chọn cả ba): **bao jumbo**. Trang web thêm loại bồn **Jumbo** — hàng để nguyên trong bao jumbo, theo dõi như một bồn (hình Jumbo ở form bồn: `extra.models` = `["jumbo"]`, hoặc ô Loại = Jumbo: `extra.kind` = `jumbo`); không có thể tích, chiều cao, đường kính có sẵn — xưởng tự gõ sức chứa (m³). Phiếu **Đo mức** của bồn Jumbo là **đếm bao**: khối lượng = số bao nguyên × kg mỗi bao + kg bao đang dùng dở (VD 3 × 1.000 + 250 = 3.250 kg; `input` = `{mode: 'bags', n, kg, rest}`). Quy cách nạp **bao jumbo** (`extra.pack` = `{type: 'jumbo', kg}`, kg do xưởng nhập, không có số điền sẵn): phiếu Nạp chọn được số bao. Migration này tạo lại hai view, giữ nguyên các cột và quyền: `kovanano_refill_specs` nhận `pack_type` = `jumbo` (VD `spec` = `1 bao jumbo = 1.000 kg`, `formula` = `Khối lượng nạp = số bao jumbo × 1.000 kg`), `kovanano_tank_stock` ghi `size` = `Jumbo` cho bồn loại jumbo (đường kính, chiều cao để trống); sửa chú thích hai view, cột `size`, cột `extra` của `kovanano_tanks`, cột `unit`, `input` của `kovanano_tx`. Không đổi dòng dữ liệu nào; tự kiểm tra bằng một bồn thử rồi hủy bồn đó (sai thì hủy cả lô). |

## Việc làm trong SQL Editor của Supabase

Supabase Dashboard → dự án KovaNano → **SQL Editor** → **New query**. Các lệnh dưới đây chỉ dành cho quản trị viên.

### Xem nhanh

```sql
select * from public.kovanano_tank_stock;                             -- tồn kho từng bồn, số như trên trang web
select code, spec, formula from public.kovanano_refill_specs where spec is not null;  -- quy cách nạp đã khai báo, cách tính
select username, full_name, role, is_active, last_login_at
  from public.kovanano_users order by role, username;                 -- tài khoản
select at, table_name, op, row_id, actor
  from public.kovanano_audit order by id desc limit 50;               -- 50 thay đổi gần nhất
select name, applied_at from public.kovanano_schema_migrations order by version;  -- đã cập nhật đủ khi có mọi file ở bảng trên
select day, created_at, materials, tanks, tx, pg_size_pretty(octet_length(data)::bigint) as size
  from public.kovanano_backups order by day desc;                     -- các bản sao lưu tự động
```

`kovanano_tank_stock` cũng mở được như một bảng trong **Table Editor**. Mỗi dòng là một bồn: `name` tên bồn (VD `117 (6m3)`), `in_use`
đang dùng hay đã tắt, `volume_m3` thể tích, `diameter_m` đường kính xưởng đã nhập, `height_m` chiều cao bồn (trống = chưa có số), `balance_kg` / `balance_l` tồn kho, `fill_pct` % thể tích, `density` tỉ trọng của lần đo gần
nhất, `last_measure_vn` / `last_refill_vn` lần đo, lần nạp gần nhất (giờ Việt Nam), `slips` số phiếu. View chỉ để xem, không sửa được.

`kovanano_refill_specs` cũng vậy, mỗi dòng một mã bồn: `pack_type` phuy hoặc tote, `kg_each` kg mỗi phuy / tote, `spec` viết
gọn (VD `1 phuy = 200 kg`), `formula` cách tính khối lượng nạp (VD `Khối lượng nạp = số phuy × 200 kg`); mã chưa khai báo thì các
cột này trống. Khai báo, sửa hay bỏ quy cách trên trang web (trang **Quy cách nạp** trong menu Sổ kho, hoặc ngay trên
phiếu **Nạp**).
Phiếu nạp có chọn số phuy / tote thì số đó nằm ở cột `input` (`n`), kèm kg mỗi cái lúc nạp (`kg`); `qty_kg` là số kg thật, `unit` là
đơn vị đã nhập (phiếu cũ có thể là `phuy`, `tote`, `pallet`). Xem các lần nạp kèm số phuy:

```sql
select ts at time zone 'Asia/Ho_Chi_Minh' as luc, tank_id, qty_kg,
       (input ->> 'n')::numeric * case when unit = 'pallet' then (input ->> 'per')::numeric else 1 end as so_phuy, input ->> 'type' as loai
  from public.kovanano_tx where type = 'refill' and input ->> 'mode' = 'pack' order by ts desc limit 50;
```

### Quay dữ liệu về thời điểm trước

Lỡ xóa nhầm hoặc khôi phục nhầm file sao lưu: đưa nguyên liệu, bồn, giao dịch và thông số dùng chung về đúng như ở thời điểm chọn.

```sql
select public.kovanano_rollback_to(now() - interval '30 minutes');
select public.kovanano_rollback_to('2026-12-16 08:00+07');            -- giờ Việt Nam
```

- Mọi thay đổi **sau** thời điểm đó bị bỏ (kể cả thay đổi đúng). Tài khoản người dùng không bị ảnh hưởng.
- Lần quay cũng được ghi nhật ký: chọn nhầm thời điểm thì quay tiếp về lúc ngay trước lần quay đó.
- Các trang đang mở tự tải lại số liệu trong khoảng 15 giây.

### Lấy lại phiếu đã xóa

Migration 017 đã xóa hết phiếu nhập tới 16:41 ngày 21/12/2026 để các bồn về 0. Lấy lại đúng các phiếu đó từ nhật ký, không đụng gì
tới bồn, cấu hình và phiếu nhập sau này:

```sql
insert into public.kovanano_tx
select r.*
  from public.kovanano_audit a
 cross join lateral jsonb_populate_record(null::public.kovanano_tx, a.old_row) r
 where a.table_name = 'kovanano_tx' and a.op = 'DELETE'
   and a.at = (select applied_at from public.kovanano_schema_migrations where version = 17)
   and r.tank_id in (select id from public.kovanano_tanks)
on conflict (id) do nothing;
```

Phiếu trở lại đúng bồn, đúng thời gian ghi trên phiếu, nên tồn kho tính lại theo cả phiếu cũ lẫn phiếu mới. Chạy lại lần nữa cũng
không bị trùng.

### Lấy lại quyền quản trị

Quên mật khẩu của tài khoản dùng chung (`kovanl`): đặt mật khẩu tạm bằng SQL (bản băm bcrypt tạo bởi `pgcrypto`, có sẵn
trong Supabase):

```sql
update public.kovanano_users
   set password_hash = extensions.crypt('Mat-khau-tam-2026', extensions.gen_salt('bf', 10)),
       must_change_password = true,
       is_active = true,
       token_version = token_version + 1,
       updated_at = now()
 where username = 'kovanl';
```

Đăng nhập bằng mật khẩu tạm đó rồi đặt mật khẩu mới. Nếu trang báo sai mật khẩu quá 5 lần, chờ 15 phút hoặc khởi động lại
dịch vụ `kova-nl-api` trên Render (**Manual Deploy → Deploy latest commit** cũng được) — bộ đếm sai mật khẩu nằm trong bộ nhớ
máy chủ.

## Kiểm tra

`cd backend && npm test` dựng PostgreSQL tạm (cần `initdb`/`pg_ctl`; đặt `POSTGRES_BIN` nếu không có trong PATH), chạy toàn
bộ migration trên cơ sở dữ liệu trống, kiểm tra từ chối file bị sửa / chèn giữa, rồi kiểm thử API. Không đụng Supabase thật.
