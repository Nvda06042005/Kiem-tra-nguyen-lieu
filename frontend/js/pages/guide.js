/* KovaNano — Trang Hướng dẫn & công thức */
(function () {
  'use strict';
  const KN = window.KN;
  const { html, icon, badge } = KN.ui;

  const SOURCES = [
    ['Neutrium — Thể tích bồn nằm ngang chứa một phần (hệ số C cho đầu elip, bán cầu, chỏm cầu)', 'https://neutrium.net/articles/equipment/volume-and-wetted-area-of-partially-filled-horizontal-vessels/'],
    ['Neutrium — Thể tích bồn đứng chứa một phần (đáy côn, đáy elip)', 'https://neutrium.net/equipment/volume-and-wetted-area-of-partially-filled-vessels/'],
    ['NBS Circular 416 (NIST) — Bảng thể tích bồn trụ nằm ngang chứa một phần', 'https://nvlpubs.nist.gov/nistpubs/Legacy/circ/nbscircular416.pdf'],
    ['P. Lutus — Storage Container Mathematics (công thức & kiểm chứng số)', 'https://arachnoid.com/storage_container_mathematics/resources/storage_container_mathematics.pdf'],
    ['Omni Calculator — Tank volume (đối chiếu kết quả tính)', 'https://www.omnicalculator.com/construction/tank-volume'],
    ['APG — What is a tank strapping chart (barem bồn)', 'https://apgsensors.com/what-is-a-tank-strapping-chart/'],
    ['API — Danh mục tiêu chuẩn đo lường dầu khí (MPMS Chương 2: hiệu chuẩn bồn)', 'https://API.org/-/media/Files/Publications/2024-Catalog/2024-Petroleum-Measurement.pdf'],
    ['BoA — Phạm vi công nhận có ĐLVN 130:2004 (bể trụ đứng) và ĐLVN 29-1:2004 (bể trụ ngang)', 'https://www.boa.gov.vn/sites/default/files/072l0922dt-hc.pdf'],
    ['HSA (Ireland) — Wetstock reconciliation (đối chiếu tồn chất lỏng hằng ngày)', 'https://hsa.ie/eng/your_industry/flammable_liquids_and_fuels_retail_stores_-_new/information_and_guidance/wetstock_reconcilliation.pdf'],
    ['Transport Engineer — Introduction to fuel stock reconciliation', 'https://www.transportengineer.org.uk/content/features/cameron-forecourts-introduction-to-fuel-stock-reconciliation'],
    ['Wikipedia — Reorder point (điểm đặt hàng lại)', 'https://en.wikipedia.org/wiki/Reorder_point'],
    ['Unleashed — The reorder point formula', 'https://www.unleashedsoftware.com/blog/the-reorder-point-formula-everything-you-need-to-know/'],
    ['MyTankInfo — Các chức năng phần mềm quản lý bồn (ullage, ngày tồn, dự báo hết)', 'https://www.mytankinfo.com/modules'],
    ['Industrial Monitor Direct — Liquid stock traceability: commingling is not FIFO', 'https://industrialmonitordirect.com/blogs/knowledgebase/liquid-stock-traceability-commingling-is-not-fifo'],
    ['Quality Assurance Magazine — Strategies for bulk material traceability and recall', 'https://www.qualityassurancemag.com/article/-aib-cover-story--strategies-for-bulk-material-traceability-and-recall'],
  ];

  const SECTIONS = [
    ['g-flow', 'Quy trình hằng ngày'],
    ['g-geo', 'Cách tính thể tích bồn'],
    ['g-measure', 'Từ số đo đến khối lượng'],
    ['g-pct', 'Cách tính % dung tích'],
    ['g-ledger', 'Sổ kho & tiêu thụ thực tế'],
    ['g-forecast', 'Dự báo & điểm cần nạp'],
    ['g-status', 'Trạng thái cảnh báo'],
    ['g-lots', 'Truy xuất theo lần nạp'],
    ['g-barem', 'Barem & kiểm định bồn'],
    ['g-data', 'Lưu trữ & sao lưu'],
    ['g-src', 'Nguồn tham khảo'],
  ];

  KN.pages.guide = {
    title: 'Hướng dẫn & công thức',
    render() {
      return html`
        <div class="guide-layout">
          <nav class="card toc" aria-label="Mục lục hướng dẫn">
            <h2 class="toc-title">Mục lục</h2>
            <ol>${SECTIONS.map(([id, t]) => html`<li><button type="button" class="link-btn" data-scroll="${id}">${t}</button></li>`)}</ol>
          </nav>
          <article class="guide">
            <section class="card" id="g-flow">
              <h2>1. Quy trình hằng ngày</h2>
              <ol class="steps">
                <li><strong>Khai báo nguyên liệu</strong> (trang Nguyên liệu): mã, tên, khối lượng riêng (KLR, kg/L) theo TDS/CoA, thời gian chờ hàng và số ngày dự phòng.</li>
                <li><strong>Cấu hình bồn</strong> (Bồn chứa → Sửa cấu hình): nguyên liệu đang chứa, <em>loại bồn</em> (hình hiện trên Màn hình giám sát; mã gồm 2 bồn thì chọn thêm bồn thứ hai), hình dạng và <em>kích thước bên trong</em>, mức nạp tối đa, ngưỡng thấp/rất thấp, thể tích chết. Thể tích và % luôn tính theo kích thước hoặc barem, không theo loại bồn. Nếu có biên bản kiểm định, chọn “Theo barem” và dán bảng chiều cao → thể tích.</li>
                <li><strong>Đo kiểm lần đầu</strong> cho mỗi bồn → hệ thống ghi nhận là <em>tồn đầu kỳ</em>. Trong bảng đo nhập đúng thể tích bồn (V), đường kính và tỉ trọng — thể tích, đường kính lưu luôn vào bồn. Sau đó không cần đi đo lại: Nạp và Xuất dùng tự cộng trừ, % và phần còn trống tự tính.</li>
                <li><strong>Mỗi lần nhận hàng → “Nạp”</strong>: phiếu báo bồn còn trống bao nhiêu tấn (nạp thêm chừng đó là đầy bồn); nhập lượng nạp theo kg, tấn hoặc lít (tự quy đổi theo KLR).</li>
                <li><strong>Mỗi lần lấy cho sản xuất → “Xuất dùng”</strong>: ghi khối lượng lấy ra (kg, tấn hoặc lít).</li>
                <li><strong>Khi cần đối chiếu → “Đo mức”</strong> (không bắt buộc; nếu đo định kỳ thì nên cùng một giờ mỗi ngày, ví dụ đầu ca sáng): bồn trụ đứng nhập theo bảng giống Excel của xưởng — <em>chiều cao phần đo được</em> (cm, từ miệng bồn xuống mặt sơn) và <em>tỉ trọng</em> sơn (g/cm³); bồn hình dạng khác nhập chiều cao, khoảng trống, thể tích hoặc khối lượng. Hệ thống so với sổ sách, ghi <em>chênh lệch</em> và cảnh báo nếu vượt ngưỡng.</li>
                <li><strong>Khi cần sửa tồn sổ sách mà không đo lại → “Điều chỉnh”</strong> (nút trên thanh trên cùng, cạnh Nạp, Xuất dùng, Đo mức): nhập lượng tăng (+) hoặc giảm (−) theo kg, tấn hoặc lít và chọn lý do — chuyển sang / nhận từ bồn khác, hủy bỏ / hư hỏng, trả lại nhà cung cấp, lấy mẫu kiểm nghiệm, hiệu chỉnh sổ sách.</li>
                <li><strong>Theo dõi</strong> Tổng quan, Màn hình giám sát (hình từng bồn), Tiêu thụ theo ngày, Lịch sử nạp; xuất Excel khi cần báo cáo. Máy chủ tự sao lưu dữ liệu mỗi ngày.</li>
              </ol>
            </section>

            <section class="card" id="g-geo">
              <h2>2. Cách tính thể tích bồn</h2>
              <p>Mọi kích thước là kích thước <strong>bên trong</strong> bồn, đơn vị mm; mức chất lỏng h đo từ điểm thấp nhất của bồn. Thể tích tính ra mm³ rồi chia 1.000.000 để ra lít. R = D/2.</p>
              <h3>Bồn trụ đứng</h3>
              <ul class="formula-list">
                <li>Đáy phẳng: <code>V(h) = π·R²·h</code></li>
                <li>Đáy côn cao h<sub>c</sub>, cửa xả bán kính r₀ (côn nhọn r₀ = 0), khi h ≤ h<sub>c</sub>: <code>V = π·[r₀²·h + r₀·k·h² + k²·h³/3]</code>, với <code>k = (R − r₀)/h<sub>c</sub></code>. Phần trên côn cộng thêm <code>π·R²·(h − h<sub>c</sub>)</code>.</li>
                <li>Đáy elip/bán cầu sâu z (elip 2:1: z = D/4; bán cầu: z = D/2), khi h ≤ z: <code>V = π·R²·h²·(3z − h)/(3z²)</code>; phần trên cộng <code>π·R²·(h − z)</code>.</li>
              </ul>
              <p class="muted small">Ví dụ kiểm tra: bồn D 1.500 mm, thân 2.000 mm, đáy côn nhọn cao 800 mm → 3.534,3 L (thân) + 471,2 L (côn) = <strong>4.005,5 L</strong>. Một số trang tính trực tuyến cho ra ~3.979 L do làm tròn/giả thiết khác — luôn đối chiếu với barem thực tế khi có.</p>
              <h3>Bồn trụ nằm ngang</h3>
              <ul class="formula-list">
                <li>Thân trụ dài L (giữa hai đường hàn đầu bồn): <code>V = L·[R²·arccos((R − h)/R) − (R − h)·√(2Rh − h²)]</code> (diện tích hình viên phân × chiều dài).</li>
                <li>Mỗi đầu bồn: <code>V = C·(π/6)·h²·(3R − h)</code>. Hệ số C: phẳng 0; elip 2:1 = 0,5; bán cầu = 1; chỏm cầu ASME F&amp;D ≈ 0,30939 (gần đúng); elip tự nhập độ sâu z: C = 2z/D.</li>
                <li>Tổng: <code>V(h) = V<sub>thân</sub>(h) + 2·V<sub>đầu</sub>(h)</code>. Tính đối xứng dùng để kiểm tra: V(h) + V(D − h) = dung tích toàn phần.</li>
              </ul>
              <h3>Bồn hộp chữ nhật / IBC</h3>
              <ul class="formula-list"><li><code>V(h) = L·W·h</code></li></ul>
              <h3>Theo barem (bảng hiệu chuẩn)</h3>
              <ul class="formula-list"><li>Giữa hai dòng (h₁, V₁) và (h₂, V₂): <code>V = V₁ + (V₂ − V₁)·(h − h₁)/(h₂ − h₁)</code>. Quy đổi ngược thể tích → chiều cao cũng nội suy trên cùng bảng.</li></ul>
              <p>Quy đổi ngược (thể tích → chiều cao) với bồn có công thức: giải bằng phương pháp chia đôi (bisection) vì V(h) tăng đơn điệu, sai số dưới 0,001 mm. Trang <a href="#/calculator">Tính bồn</a> cho phép thử mọi hình dạng và lập barem.</p>
            </section>

            <section class="card" id="g-measure">
              <h2>3. Từ số đo đến khối lượng</h2>
              <h3>Bảng đo bồn trụ đứng (như bảng Excel của xưởng)</h3>
              <ul class="formula-list">
                <li><code>Khối lượng sơn (tấn) = V × Tỉ trọng − (3,14 × r × r × (h ÷ 100) × Tỉ trọng)</code> — trong Excel: <code>=B3*B7-(3.14*B5*B5*(B6/100)*B7)</code>.</li>
                <li>V: thể tích bồn (m³) · r = đường kính ÷ 2 (m) · h: chiều cao phần đo được (cm), đo từ miệng bồn xuống mặt sơn (phần trống) · Tỉ trọng: g/cm³ (= tấn/m³ = kg/L). Dùng đúng 3,14 như bảng Excel.</li>
                <li>Ví dụ: V 6,65 m³, đường kính 1,9 m (r 0,95 m), h 0,5 cm, tỉ trọng 1,3 → 6,65 × 1,3 − 3,14 × 0,95 × 0,95 × 0,005 × 1,3 = <strong>8,63 tấn</strong> (8.626,6 kg).</li>
                <li>V và đường kính lấy theo cấu hình bồn; sửa trong bảng thì hệ thống hỏi lưu luôn vào cấu hình bồn (giữ kiểu đáy, tính lại chiều cao thân để dung tích đúng bằng V). Bồn chưa gán nguyên liệu thì tỉ trọng của lần đo gần nhất dùng để quy đổi kg ↔ lít.</li>
              </ul>
              <h3>Các cách nhập khác (bồn nằm ngang, hộp, barem)</h3>
              <ul>
                <li><strong>Chiều cao chất lỏng</strong> h (thước nhúng, đầu đo mức) → V = V(h) → <strong>khối lượng = V × KLR</strong>.</li>
                <li><strong>Khoảng trống</strong> (đo từ điểm tham chiếu trên miệng bồn xuống mặt chất lỏng): h = chiều cao tham chiếu − khoảng trống. Chiều cao tham chiếu khai báo trong cấu hình bồn (mặc định = chiều cao bồn).</li>
                <li><strong>Thể tích</strong> (lưu lượng kế) hoặc <strong>khối lượng</strong> (cân bồn/loadcell): hệ thống tính ngược ra chiều cao để hiển thị.</li>
                <li>KLR thay đổi theo nhiệt độ. Với nguyên liệu nhạy nhiệt, dùng KLR ở nhiệt độ làm việc; khi cần độ chính xác cao nên cân hoặc hiệu chỉnh theo nhiệt độ.</li>
              </ul>
            </section>

            <section class="card" id="g-pct">
              <h2>4. Cách tính % dung tích</h2>
              <p>Con số % hiện cạnh lượng tồn (ô Tồn trước / Tồn sau trên phiếu, cột Mức ở Bồn chứa, Màn hình giám sát, Tổng quan, cột Mức sau nạp ở Lịch sử nạp) là <strong>% dung tích</strong>: bồn đang đầy bao nhiêu phần trăm.</p>
              <ul class="formula-list">
                <li><code>Thể tích trong bồn (L) = Khối lượng tồn (kg) ÷ KLR (kg/L)</code></li>
                <li><code>% dung tích = Thể tích trong bồn (L) ÷ Dung tích bồn (L) × 100</code></li>
                <li>Ví dụ: bồn 6 m³ (6.000 L) đang có 4.200 kg sơn, KLR 1,2 kg/L → 4.200 ÷ 1,2 = 3.500 L → 3.500 ÷ 6.000 × 100 = <strong>58,3%</strong>.</li>
              </ul>
              <h3>Các số lấy từ đâu</h3>
              <ul>
                <li><strong>Khối lượng tồn</strong>: tồn sổ sách — lần đo gần nhất, cộng các lần nạp, trừ các lần xuất, cộng/trừ điều chỉnh.</li>
                <li><strong>KLR</strong> (tỉ trọng): khối lượng riêng của nguyên liệu gán cho bồn (trang Nguyên liệu); bồn chưa gán nguyên liệu thì lấy tỉ trọng của lần đo gần nhất. Tỉ trọng 1,2 g/cm³ = 1,2 kg/L.</li>
                <li><strong>Dung tích bồn</strong>: thể tích khi bồn đầy, tính từ kích thước bên trong trong cấu hình bồn (công thức ở phần “Cách tính thể tích bồn”), hoặc dòng cuối của barem.</li>
              </ul>
              <h3>Cùng công thức ở các chỗ khác</h3>
              <ul class="formula-list">
                <li>Bảng đo bồn trụ đứng, dòng “% thể tích bồn”: <code>(V − 3,14 × r × r × (h ÷ 100)) ÷ V × 100</code> — ra cùng kết quả vì tỉ trọng triệt tiêu.</li>
                <li>Tổng quan, Màn hình giám sát: <code>% tổng dung tích = tổng thể tích các bồn có dữ liệu ÷ tổng dung tích mọi bồn × 100</code>.</li>
                <li><strong>Còn trống</strong> (đến đầy bồn): <code>Còn trống = Thể tích bồn × Tỉ trọng − Khối lượng tồn</code> (m³ × g/cm³ ra tấn). Phiếu Nạp báo số này: nạp thêm chừng đó là đầy bồn. Ví dụ trên: 6 m³ × 1,2 − 4,2 tấn = <strong>3 tấn</strong>.</li>
                <li><strong>Còn nạp được</strong> (ullage, tới mức an toàn) = dung tích × mức nạp tối đa (%) − thể tích hiện tại. Không nạp tới 100% để chừa khoảng giãn nở nhiệt.</li>
                <li>Trạng thái “Mức thấp”, “Rất thấp”, “Vượt mức nạp” so trên % này (ngưỡng mặc định 20%, 10% và mức nạp tối đa 95%; mỗi bồn chỉnh riêng được).</li>
              </ul>
              <p class="muted small">% chỉ đúng khi kích thước bồn khai báo đúng với bồn thật. Kiểm tra ở Bồn chứa → Sửa cấu hình, hoặc khi đo bằng bảng thì sửa thể tích (V) và đường kính rồi để dấu tick lưu vào cấu hình bồn.</p>
            </section>

            <section class="card" id="g-ledger">
              <h2>5. Sổ kho & tiêu thụ thực tế</h2>
              <p>Mỗi bồn có một sổ kho ghi theo thời gian. Tồn sổ sách sau mỗi giao dịch:</p>
              <ul class="formula-list">
                <li>Nạp: <code>tồn = tồn trước + lượng nạp</code> · Xuất dùng: <code>tồn = tồn trước − lượng xuất</code> · Điều chỉnh: <code>tồn = tồn trước ± lượng điều chỉnh</code></li>
                <li>Đo kiểm: <code>chênh lệch = số đo thực tế − tồn sổ sách</code>; sau đó tồn được đặt bằng số đo thực tế. Lần đo đầu tiên của bồn là tồn đầu kỳ (không tính chênh lệch).</li>
              </ul>
              <p>Sổ cân đối mỗi ngày (theo nguyên tắc đối chiếu tồn chất lỏng — <em>wet stock reconciliation</em>):</p>
              <ul class="formula-list">
                <li><code>Tồn cuối = Tồn đầu + Khởi tạo + Nạp − Xuất đã ghi ± Điều chỉnh + Chênh lệch đo</code></li>
                <li><code>Tiêu thụ thực tế = Xuất đã ghi − Chênh lệch đo = Tồn đầu + Khởi tạo + Nạp ± Điều chỉnh − Tồn cuối</code></li>
                <li><code>Hao hụt = −Chênh lệch đo</code> (dương: thực tế ít hơn sổ sách).</li>
              </ul>
              <p>Chênh lệch nhỏ, lúc âm lúc dương là sai số đo bình thường. Chênh lệch <strong>âm lặp lại nhiều ngày</strong> cần kiểm tra rò rỉ, bay hơi, xuất chưa ghi, hoặc kích thước bồn/KLR khai báo sai. Ngưỡng cảnh báo chênh lệch mặc định 1% (thông số dùng chung, quản trị viên chỉnh được). Nên đo vào cùng một thời điểm mỗi ngày để số liệu các ngày so sánh được.</p>
              <p>“Ngày sản xuất” có thể bắt đầu từ một giờ khác 0:00 (ví dụ 6:00 nếu ca 3 kết thúc lúc 6 giờ sáng) — thông số dùng chung, quản trị viên chỉnh được.</p>
            </section>

            <section class="card" id="g-forecast">
              <h2>6. Dự báo & điểm cần nạp</h2>
              <ul class="formula-list">
                <li><strong>TB tiêu thụ/ngày</strong> = tổng tiêu thụ thực tế của N ngày đã kết thúc gần nhất ÷ N (mặc định N = 14; không tính hôm nay; bỏ ngày đầu tiên có dữ liệu vì thường không trọn ngày; ngày nghỉ tính là 0).</li>
                <li><strong>Đủ dùng (ngày)</strong> = (tồn − thể tích chết × KLR) ÷ TB tiêu thụ/ngày. Ngày dự kiến hết = bây giờ + số ngày đủ dùng.</li>
                <li><strong>Điểm cần nạp</strong> = TB tiêu thụ/ngày × (thời gian chờ hàng + số ngày dự phòng) + tồn chết. Khi tồn ≤ điểm này, bồn chuyển sang “Cần nạp sớm”.</li>
                <li><strong>Gợi ý lượng nạp</strong> = lượng còn nạp được tới mức nạp tối đa.</li>
              </ul>
            </section>

            <section class="card" id="g-status">
              <h2>7. Trạng thái cảnh báo</h2>
              <div class="table-wrap"><table class="data">
                <thead><tr><th>Trạng thái</th><th>Điều kiện (xét theo thứ tự)</th></tr></thead>
                <tbody>
                  <tr><td>${badge('nodata')}</td><td>Bồn chưa có giao dịch nào — cần đo kiểm lần đầu.</td></tr>
                  <tr><td>${badge('over')}</td><td>Mức hiện tại vượt mức nạp tối đa an toàn.</td></tr>
                  <tr><td>${badge('empty')}</td><td>Tồn ≤ thể tích chết (không còn lượng bơm ra được).</td></tr>
                  <tr><td>${badge('critical')}</td><td>% dung tích ≤ ngưỡng rất thấp của bồn.</td></tr>
                  <tr><td>${badge('low')}</td><td>% dung tích ≤ ngưỡng thấp của bồn.</td></tr>
                  <tr><td>${badge('reorder')}</td><td>Tồn ≤ điểm cần nạp (không kịp nếu chờ thêm).</td></tr>
                  <tr><td>${badge('ok')}</td><td>Các trường hợp còn lại.</td></tr>
                </tbody>
              </table></div>
              <p class="muted small">Màu sắc luôn đi kèm biểu tượng và chữ để người mù màu vẫn phân biệt được.</p>
            </section>

            <section class="card" id="g-lots">
              <h2>8. Truy xuất theo lần nạp</h2>
              <p>Trang chi tiết bồn ước tính lượng còn lại của từng lần nạp theo <strong>nhập trước – xuất trước (FIFO)</strong>. Lưu ý: chất lỏng trong bồn bị trộn lẫn nên FIFO chỉ là quy ước để truy xuất; khi có sự cố chất lượng nên coi mọi mẻ sản xuất trong khoảng thời gian lần nạp đó còn trong bồn đều có thể liên quan.</p>
            </section>

            <section class="card" id="g-barem">
              <h2>9. Barem & kiểm định bồn</h2>
              <p>Barem (bảng dung tích, <em>strapping/calibration table</em>) cho biết thể tích tương ứng với từng chiều cao. Bồn thực tế có thể méo, nghiêng hoặc có ống/cánh khuấy bên trong nên barem do đơn vị kiểm định lập là chính xác nhất. Tiêu chuẩn quốc tế: API MPMS Chương 2, ISO 7507; tại Việt Nam có quy trình ĐLVN 130:2004 (bể trụ đứng) và ĐLVN 29-1:2004 (bể trụ nằm ngang).</p>
              <p>Khi có barem: cấu hình bồn → hình dạng “Theo barem” → dán 2 cột chiều cao (mm) và thể tích (L) từ Excel. Khi chưa có: dùng công thức hình học và xuất barem tham khảo từ trang Tính bồn hoặc nút “Barem” của bồn.</p>
            </section>

            <section class="card" id="g-data">
              <h2>10. Lưu trữ & sao lưu</h2>
              <ul>
                <li>Dữ liệu lưu trong cơ sở dữ liệu <strong>PostgreSQL</strong> trên máy chủ, không lưu trên trình duyệt: mỗi lần nạp/xuất/đo ghi thẳng vào cơ sở dữ liệu và hiện ngay trên các máy đang mở trang.</li>
                <li>Cả xưởng dùng chung một tài khoản đăng nhập, không cần tạo tài khoản riêng cho nhân viên; máy chủ vẫn ghi nhật ký mọi lần thêm/sửa/xóa.</li>
                <li>Mất mạng hoặc máy chủ đang khởi động thì trang báo và tự kết nối lại; trong lúc đó chưa ghi được — không có bản lưu tạm trên máy để tránh lệch số liệu giữa các máy.</li>
                <li>Mọi lần thêm/sửa/xóa đều được ghi nhật ký trên máy chủ: lỡ xóa nhầm vẫn đưa được dữ liệu về như trước.</li>
                <li><strong>Máy chủ tự sao lưu toàn bộ dữ liệu mỗi ngày</strong> và giữ bản sao lưu 30 ngày gần nhất — không cần tải file sao lưu thủ công.</li>
                <li>Mọi bảng đều xuất được Excel (.xlsx) để báo cáo.</li>
              </ul>
            </section>

            <section class="card" id="g-src">
              <h2>11. Nguồn tham khảo</h2>
              <ol class="sources">${SOURCES.map(([t, u]) => html`<li><a href="${u}" target="_blank" rel="noopener noreferrer">${t} ${icon('external')}</a></li>`)}</ol>
            </section>
          </article>
        </div>`;
    },
    mount(root) {
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-scroll]');
        if (!b) return;
        const sec = root.querySelector('#' + b.dataset.scroll);
        if (!sec) return;
        sec.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        const h = sec.querySelector('h2');
        if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
      });
    },
  };
})();
