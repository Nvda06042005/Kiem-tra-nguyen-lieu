/* KovaNano — Trang Hướng dẫn & công thức */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, badge } = KN.ui;

  const SOURCES = [
    ['Neutrium — Thể tích bồn nằm ngang chứa một phần (hệ số C cho đầu elip, bán cầu, chỏm cầu)', 'https://neutrium.net/articles/equipment/volume-and-wetted-area-of-partially-filled-horizontal-vessels/'],
    ['Neutrium — Thể tích bồn đứng chứa một phần (đáy côn, đáy elip)', 'https://neutrium.net/equipment/volume-and-wetted-area-of-partially-filled-vessels/'],
    ['NBS Circular 416 (NIST) — Bảng thể tích bồn trụ nằm ngang chứa một phần', 'https://nvlpubs.nist.gov/nistpubs/Legacy/circ/nbscircular416.pdf'],
    ['P. Lutus — Storage Container Mathematics (công thức & kiểm chứng số)', 'https://arachnoid.com/storage_container_mathematics/resources/storage_container_mathematics.pdf'],
    ['Omni Calculator — Tank volume (đối chiếu kết quả tính)', 'https://www.omnicalculator.com/construction/tank-volume'],
    ['HSA (Ireland) — Wetstock reconciliation (đối chiếu tồn chất lỏng hằng ngày)', 'https://hsa.ie/eng/your_industry/flammable_liquids_and_fuels_retail_stores_-_new/information_and_guidance/wetstock_reconcilliation.pdf'],
    ['Transport Engineer — Introduction to fuel stock reconciliation', 'https://www.transportengineer.org.uk/content/features/cameron-forecourts-introduction-to-fuel-stock-reconciliation'],
    ['MyTankInfo — Các chức năng phần mềm quản lý bồn (ullage, cảnh báo mức bồn)', 'https://www.mytankinfo.com/modules'],
    ['Industrial Monitor Direct — Liquid stock traceability: commingling is not FIFO', 'https://industrialmonitordirect.com/blogs/knowledgebase/liquid-stock-traceability-commingling-is-not-fifo'],
    ['Quality Assurance Magazine — Strategies for bulk material traceability and recall', 'https://www.qualityassurancemag.com/article/-aib-cover-story--strategies-for-bulk-material-traceability-and-recall'],
  ];

  const SECTIONS = [
    ['g-flow', 'Quy trình hằng ngày'],
    ['g-geo', 'Cách tính thể tích bồn'],
    ['g-measure', 'Từ số đo đến khối lượng'],
    ['g-pct', 'Cách tính % dung tích'],
    ['g-ledger', 'Sổ kho & lượng đã dùng'],
    ['g-alert', 'Đặt ngưỡng cảnh báo'],
    ['g-status', 'Trạng thái bồn'],
    ['g-views', 'Tổng quan, giám sát & bộ lọc'],
    ['g-lots', 'Truy xuất theo lần nạp'],
    ['g-tank', 'Thêm, sửa, xóa bồn'],
    ['g-pack', 'Quy cách nạp & công thức'],
    ['g-data', 'Lưu trữ & sao lưu'],
    ['g-src', 'Nguồn tham khảo'],
  ];

  /**
   * Một ô của bảng kích thước: list = [{ code, text }] của các bồn cùng loại (text = null: bồn chưa có số này). Mọi bồn cùng một số →
   * số đó; khác nhau → từng số kèm mã bồn (số nhiều bồn dùng nhất đứng đầu); bồn chưa có số → “chưa có dữ liệu” kèm mã bồn.
   */
  function sizeCell(list) {
    const by = new Map();
    const none = [];
    for (const it of list) {
      if (it.text == null) none.push(it.code);
      else by.set(it.text, [...(by.get(it.text) || []), it.code]);
    }
    if (!by.size) return html`<span class="muted">chưa có dữ liệu</span>`;
    const codes = (cs) => {
      const u = [...new Set(cs)];
      return u.length > 8 ? `${u.slice(0, 8).join(', ')}… (${fmt.n(u.length, 0)} bồn)` : u.join(', ');
    };
    const vals = [...by].sort((a, b) => b[1].length - a[1].length);
    const tag = vals.length > 1 || none.length > 0; // có bồn khác số hoặc chưa có số → ghi mã bồn cạnh từng số
    return html`${vals.map(([text, cs], i) => html`${i ? html`<br>` : ''}<span class="nowrap">${text}</span>${tag ? html` <span class="muted small">(${codes(cs)})</span>` : ''}`)}${none.length
      ? html`<br><span class="muted small">chưa có dữ liệu: ${codes(none)}</span>` : ''}`;
  }

  /**
   * Kích thước bồn của xưởng theo loại bồn: số đang lưu ở các bồn (xưởng nhập ở nút Sửa của bồn hoặc ngay trong phiếu Đo mức) —
   * bảng Đo mức và mọi phép tính dùng đúng các số này. Chưa có bồn nào trên trang thì theo số của loại bồn.
   */
  function sizeTable() {
    const store = KN.store;
    const units = store && store.connected ? store.tanksSorted() : [];
    const head = html`<thead><tr><th>Loại bồn</th>${units.length ? html`<th class="num">Số bồn</th>` : ''}<th class="num">Thể tích</th><th class="num">Chiều cao bồn</th><th class="num">Đường kính</th></tr></thead>`;
    if (!units.length) {
      return html`<div class="table-wrap"><table class="data">${head}
                <tbody>${Object.values(C.TANK_MODELS).map((x) => html`<tr><td>${x.label}</td><td class="num">${x.m3 ? `${fmt.n(x.m3, 1)} m³` : 'tự nhập'}</td><td class="num">${x.h ? `${fmt.n(x.h / 1000, 3)} m` : '—'}</td><td class="num">${x.d ? `${fmt.n(x.d / 1000, 4)} m` : '—'}</td></tr>`)}</tbody>
              </table></div>`;
    }
    const groups = new Map();
    for (const u of units) {
      const key = C.tankModels(u)[0] || '';
      groups.set(key, [...(groups.get(key) || []), u]);
    }
    const order = Object.keys(C.TANK_MODELS);
    const rank = (k) => (!k ? 1e9 : order.includes(k) ? order.indexOf(k) : 1e6 + (C.modelInfo(k) ? C.modelInfo(k).m3 : 0));
    const rows = [...groups].sort((a, b) => rank(a[0]) - rank(b[0])).map(([key, list]) => {
      const cell = (get) => sizeCell(list.map((u) => ({ code: u.code, text: get(u) })));
      return html`<tr>
                  <td>${key && C.modelInfo(key) ? C.modelInfo(key).label : html`<span class="muted">Chưa chọn loại bồn</span>`}</td>
                  <td class="num">${fmt.n(list.length, 0)}</td>
                  <td class="num">${cell((u) => { const g = store.geoOf(u); return g.valid ? `${fmt.n(g.capacityL / 1000, 3)} m³` : null; })}</td>
                  <td class="num">${cell((u) => (C.tankHeight(u) > 0 ? `${fmt.n(C.tankHeight(u) / 1000, 3)} m` : null))}</td>
                  <td class="num">${cell((u) => (u.shape === 'vcyl' && !u.noD && +u.D > 0 ? `${fmt.n(u.D / 1000, 4)} m` : null))}</td>
                </tr>`;
    });
    return html`<div class="table-wrap"><table class="data size-table">
                <caption class="sr-only">Kích thước bồn của xưởng theo loại bồn — số đang lưu ở các bồn</caption>${head}
                <tbody>${rows}</tbody>
              </table></div>`;
  }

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
                <li><strong>Khai báo bồn</strong> (chỉ làm một lần): trang Bồn chứa → <strong>Thêm bồn</strong>, hoặc mở bồn có sẵn → <strong>Sửa</strong>. Bấm hình bồn của xưởng (2m3, 6m3, 7m3, 14m3, 20m3, 35m3, 50m3, 75m3, Tote, Phuy) thì thể tích, chiều cao tự điền (bồn 2m3 điền cả đường kính 1,274 m), cỡ khác thì gõ số m³; hàng để nguyên trong bao jumbo thì bấm hình <strong>Jumbo</strong> và gõ sức chứa (m³), không cần đường kính, chiều cao; đường kính (m) của các loại khác tự nhập, chưa có thì để trống, nhập sau cũng được. Chọn thêm <em>nhóm giám sát</em> (chất lỏng, chất rắn, pasti) và <em>loại</em> (lỏng, bột, tote, phuy, jumbo). Thể tích và % luôn tính theo kích thước bồn. Một mã có thêm bồn, đổi cỡ bồn, xóa bồn: xem mục 10. Hàng về bằng phuy, tote, bao jumbo thì khai báo thêm <strong>quy cách nạp</strong> (mục 11).</li>
                <li><strong>Đo mức lần đầu</strong> cho mỗi bồn → hệ thống ghi nhận là <em>tồn đầu kỳ</em>. Trong bảng đo, thể tích bồn (V), đường kính và chiều cao bồn đã lưu của bồn điền sẵn (bồn 2m3: 1,274 m, cao 1,85 m); số nào chưa có hoặc chưa đúng thì nhập ngay trong bảng, số vừa nhập lưu luôn vào bồn nên lần sau không phải nhập lại; rồi nhập số đo và tỉ trọng. Trong phiếu Đo mức có nút gạt <strong>Đặt ngưỡng cảnh báo</strong> (xem mục 6). Sau đó không cần đi đo lại: Nạp và Xuất dùng tự cộng trừ, % và phần còn trống tự tính.</li>
                <li><strong>Mỗi lần nhận hàng → “Nạp”</strong>: phiếu báo bồn còn trống bao nhiêu tấn (nạp thêm chừng đó là đầy bồn); nhập lượng nạp theo kg, tấn hoặc lít (lít quy đổi theo tỉ trọng của bồn). Bồn đã khai báo <strong>quy cách nạp</strong> (trang Quy cách nạp trong menu Sổ kho, mục 11) thì khi nhập kg chọn được luôn <strong>số phuy</strong> (tote, bao jumbo): chọn số phuy thì số kg tự điền, gõ số kg thì số phuy tự hiện; phiếu báo phần trống vừa bao nhiêu phuy / tote / bao.</li>
                <li><strong>Mỗi lần lấy cho sản xuất → “Xuất dùng”</strong>: ghi khối lượng lấy ra (kg, tấn hoặc lít).</li>
                <li><strong>Khi cần đối chiếu → “Đo mức”</strong> (không bắt buộc): bồn trụ đứng nhập theo bảng giống Excel của xưởng — <em>chiều cao phần đo được</em> (cm, đo từ miệng bồn xuống tới mặt chất lỏng, không giới hạn; phần còn lại = chiều cao bồn − số đo) và <em>tỉ trọng</em> (g/cm³); bồn Jumbo thì <em>đếm bao</em> (số bao nguyên × kg mỗi bao + kg bao đang dùng dở, mục 3); bồn hình dạng khác nhập chiều cao, khoảng trống, thể tích hoặc khối lượng. Hệ thống so với sổ sách, ghi <em>chênh lệch</em> và cảnh báo nếu vượt ngưỡng.</li>
                <li><strong>Khi cần sửa tồn sổ sách mà không đo lại → “Điều chỉnh”</strong> (nút trên thanh trên cùng, cạnh Nạp, Xuất dùng, Đo mức; ví dụ chuyển bồn, hư hỏng, lấy mẫu): chọn <strong>Tăng tồn</strong> (trong bồn thực tế nhiều hơn số trên phần mềm) hoặc <strong>Giảm tồn</strong> (ít hơn), rồi nhập lượng theo kg, tấn hoặc lít. Nhật ký ghi rõ “Điều chỉnh tăng” / “Điều chỉnh giảm”.</li>
                <li><strong>Theo dõi</strong> Tổng quan (chọn kỳ, xem lại nhiều năm), Màn hình giám sát (giám sát tổng, rồi lọc theo nhóm hoặc loại), Tiêu thụ theo ngày và Lịch sử nạp (bấm chọn bồn, rồi chọn ngày trên lịch), Nhật ký; xuất Excel khi cần báo cáo. Mọi ngày giờ theo giờ Việt Nam. Máy chủ tự sao lưu dữ liệu mỗi ngày.</li>
              </ol>
            </section>

            <section class="card" id="g-geo">
              <h2>2. Cách tính thể tích bồn</h2>
              <p>Mọi kích thước là kích thước <strong>bên trong</strong> bồn. Form bồn nhập theo mét; bên trong hệ thống quy ra mm, mức h đo từ điểm thấp nhất của bồn, thể tích tính ra mm³ rồi chia 1.000.000 để ra lít. R = D/2.</p>
              <h3>Kích thước bồn của xưởng</h3>
              <div data-slot="sizes">${sizeTable()}</div>
              <ul class="formula-list">
                <li>Số trong bảng là <strong>số đang lưu ở các bồn</strong> (nhập ở nút <strong>Sửa</strong> của bồn hoặc ngay trong phiếu <strong>Đo mức</strong>); bảng Đo mức và mọi phép tính dùng đúng các số này. Bồn cùng loại mà khác số thì ghi từng số kèm mã bồn; bồn chưa có số thì ghi “chưa có dữ liệu” kèm mã bồn.</li>
                <li>Chiều cao tính từ miệng bồn tới đáy; bồn chưa khai báo thì theo loại bồn (số xưởng cho). Chưa có thì nhập vào ô Chiều cao bồn ở nút <strong>Sửa</strong> hoặc trong phiếu Đo mức.</li>
                <li><strong>Đường kính</strong>: bồn 2m3 là <strong>1,274 m</strong> (số xưởng cho ngày 22/12/2026, chọn hình 2m3 thì tự điền). Loại khác do xưởng tự nhập cho từng bồn, ở nút <strong>Sửa</strong> của bồn hoặc ở phiếu Đo mức. Bồn chưa nhập thì ô này để trống, ghi “chưa có dữ liệu” — hệ thống không tự tính, không điền số tạm.</li>
              </ul>
              <h3>Bồn trụ đứng</h3>
              <ul class="formula-list">
                <li>Đáy phẳng: <code>V(h) = π·R²·h</code></li>
                <li>Đáy côn cao h<sub>c</sub>, cửa xả bán kính r₀ (côn nhọn r₀ = 0), khi h ≤ h<sub>c</sub>: <code>V = π·[r₀²·h + r₀·k·h² + k²·h³/3]</code>, với <code>k = (R − r₀)/h<sub>c</sub></code>. Phần trên côn cộng thêm <code>π·R²·(h − h<sub>c</sub>)</code>.</li>
                <li>Đáy elip/bán cầu sâu z (elip 2:1: z = D/4; bán cầu: z = D/2), khi h ≤ z: <code>V = π·R²·h²·(3z − h)/(3z²)</code>; phần trên cộng <code>π·R²·(h − z)</code>.</li>
              </ul>
              <p class="muted small">Ví dụ kiểm tra: bồn D 1.500 mm, thân 2.000 mm, đáy côn nhọn cao 800 mm → 3.534,3 L (thân) + 471,2 L (côn) = <strong>4.005,5 L</strong>. Một số trang tính trực tuyến cho ra ~3.979 L do làm tròn/giả thiết khác.</p>
              <h3>Bồn trụ nằm ngang</h3>
              <ul class="formula-list">
                <li>Thân trụ dài L (giữa hai đường hàn đầu bồn): <code>V = L·[R²·arccos((R − h)/R) − (R − h)·√(2Rh − h²)]</code> (diện tích hình viên phân × chiều dài).</li>
                <li>Mỗi đầu bồn: <code>V = C·(π/6)·h²·(3R − h)</code>. Hệ số C: phẳng 0; elip 2:1 = 0,5; bán cầu = 1; chỏm cầu ASME F&amp;D ≈ 0,30939 (gần đúng); elip tự nhập độ sâu z: C = 2z/D.</li>
                <li>Tổng: <code>V(h) = V<sub>thân</sub>(h) + 2·V<sub>đầu</sub>(h)</code>. Tính đối xứng dùng để kiểm tra: V(h) + V(D − h) = dung tích toàn phần.</li>
              </ul>
              <h3>Bồn hộp chữ nhật / IBC</h3>
              <ul class="formula-list"><li><code>V(h) = L·W·h</code></li></ul>
              <p>Quy đổi ngược (thể tích → chiều cao): giải bằng phương pháp chia đôi (bisection) vì V(h) tăng đơn điệu, sai số dưới 0,001 mm. Bồn trụ đứng đã biết chiều cao thì tính như bảng Đo mức (mục 3): <code>mức = thể tích đang có ÷ (3,14 × r × r)</code>, tính từ đáy lên — bồn cao 185 cm, đo trống 100 cm thì mức là 85 cm. Bồn chưa có đường kính thì <code>mức = chiều cao bồn × % dung tích</code>.</p>
            </section>

            <section class="card" id="g-measure">
              <h2>3. Từ số đo đến khối lượng</h2>
              <h3>Bảng đo bồn trụ đứng</h3>
              <ul class="formula-list">
                <li><code>Phần còn lại (cm) = Chiều cao bồn × 100 − h</code></li>
                <li><code>Khối lượng trong bồn (tấn) = 3,14 × r × r × (Phần còn lại ÷ 100) × Tỉ trọng</code></li>
                <li>h: chiều cao phần đo được (cm), đo từ miệng bồn xuống tới mặt chất lỏng (phần trống) · Chiều cao bồn (m): từ miệng bồn tới đáy · r = đường kính ÷ 2 (m) · Tỉ trọng: g/cm³ (= tấn/m³ = kg/L). Dùng đúng 3,14. Bảng này nằm ngay trong phiếu <strong>Đo mức</strong>.</li>
                <li>Ví dụ: bồn cao 2,1 m, đường kính 1,274 m (r 0,637 m), đo từ trên xuống tới mặt chất lỏng được 180 cm, tỉ trọng 1 → phần còn lại 210 − 180 = <strong>30 cm</strong> → 3,14 × 0,637 × 0,637 × 0,30 × 1 = <strong>0,38 tấn</strong> (382,2 kg).</li>
                <li>Bồn 2,1 m³ (đường kính 1,274 m, cao 1,85 m) đo 100 cm, tỉ trọng 1 → còn 85 cm → 3,14 × 0,637 × 0,637 × 0,85 × 1 = <strong>1,08 tấn</strong> (1.083 kg).</li>
                <li>Thể tích bồn (V) không dùng để tính khối lượng, chỉ để ra <strong>% thể tích bồn</strong> = thể tích còn ÷ V × 100. Bồn trụ đường kính 1,274 m cao 1,85 m chứa tới 3,14 × 0,637 × 0,637 × 1,85 = 2,357 m³ khi đầy tới miệng, hơn 2,1 m³ ghi ở bồn: đo trống ít hơn khoảng 20 cm thì ra trên 100%.</li>
                <li>Thể tích, đường kính và chiều cao bồn lấy theo số đã lưu của bồn; số nào chưa có thì ô đó trống — nhập vào mới tính được (đường kính và chiều cao bồn đều cần). Nhập hoặc sửa trong bảng thì hệ thống hỏi lưu luôn vào bồn. Tỉ trọng của lần đo gần nhất dùng để quy đổi kg ↔ lít của bồn (chưa đo lần nào thì tạm tính 1).</li>
                <li><strong>Phiếu đo luôn tính theo số đang lưu ở bồn</strong>: sửa đường kính hoặc chiều cao của bồn (nút <strong>Sửa</strong>, hoặc ngay trong phiếu Đo mức) thì các phiếu Đo mức đã ghi của bồn đó được tính lại theo số mới trong cùng lần lưu — số đo h và tỉ trọng của phiếu giữ nguyên; trước khi lưu, hệ thống báo số phiếu sẽ tính lại. Ngày 23/12/2026, sau khi xưởng nhập đủ đường kính, chiều cao, mọi phiếu đo đã ghi được tính lại theo số đang lưu ở bồn.</li>
                <li>Ô h <strong>không giới hạn</strong>: nhập đúng số đã đo. h bằng hoặc lớn hơn chiều cao bồn (VD bồn 2,1 m³: từ <strong>185 cm</strong>) thì tính tới đáy bồn: 0 tấn, phiếu ghi rõ; bồn thật cao hơn thì sửa ô Chiều cao bồn. Không bao giờ ra số âm.</li>
                <li>Cách tính này xưởng chốt ngày 22/12/2026, thay cho công thức cũ <code>V × Tỉ trọng − 3,14 × r × r × (h ÷ 100) × Tỉ trọng</code> (và phần đáy côn); các phiếu Đo mức đã ghi trước đó được tính lại theo cách mới.</li>
                <li>Mã gồm nhiều bồn (VD 117, 125): đo riêng từng bồn — ô Bồn có “117 — 6m3” và “117 — 20m3”. Thể tích điền sẵn theo loại bồn, đường kính của mỗi bồn chỉ phải nhập ở lần đo đầu.</li>
              </ul>
              <h3>Đếm bao jumbo (bồn Jumbo)</h3>
              <ul class="formula-list">
                <li><code>Khối lượng (kg) = Số bao nguyên × Kg mỗi bao + Kg bao đang dùng dở</code></li>
                <li>Ví dụ: còn 3 bao nguyên, mỗi bao 1.000 kg, và một bao đã mở còn khoảng 250 kg → 3 × 1.000 + 250 = <strong>3.250 kg</strong> (3,25 tấn). Không còn bao dở thì để trống ô đó; nhiều bao dở thì cộng số kg lại.</li>
                <li>Kg mỗi bao điền sẵn theo <strong>quy cách nạp</strong> “bao jumbo” của mã (mục 11). Chưa khai báo thì nhập ngay trong phiếu; hệ thống hỏi lưu luôn vào quy cách nạp để phiếu Nạp chọn được số bao và lần đếm sau tự điền. Không có số kg chuẩn: xưởng tự nhập.</li>
                <li>Không cần đường kính, chiều cao hay tỉ trọng. <code>% = Khối lượng ÷ Tỉ trọng ÷ Thể tích bồn × 100</code> — thể tích bồn là sức chứa của chỗ để bao, xưởng tự nhập ở nút <strong>Sửa</strong>; tỉ trọng chưa có thì tạm tính 1 (1 m³ ứng với 1.000 kg).</li>
                <li>Bồn Jumbo là bồn có hình <strong>Jumbo</strong>, hoặc ô <strong>Loại</strong> chọn Jumbo. Nạp, Xuất dùng, Điều chỉnh, cảnh báo như mọi bồn.</li>
              </ul>
              <h3>Các cách nhập khác (bồn nằm ngang, bồn hộp)</h3>
              <ul>
                <li><strong>Chiều cao</strong> h (thước nhúng, đầu đo mức) → V = V(h) → <strong>khối lượng = V × tỉ trọng</strong>.</li>
                <li><strong>Khoảng trống</strong> (đo từ điểm tham chiếu trên miệng bồn xuống mặt chất lỏng): h = chiều cao tham chiếu − khoảng trống. Chiều cao tham chiếu thường bằng chiều cao bồn.</li>
                <li><strong>Thể tích</strong> (lưu lượng kế) hoặc <strong>khối lượng</strong> (cân bồn/loadcell): hệ thống tính ngược ra chiều cao để hiển thị.</li>
                <li>Tỉ trọng thay đổi theo nhiệt độ: dùng tỉ trọng ở nhiệt độ làm việc; khi cần độ chính xác cao nên cân hoặc hiệu chỉnh theo nhiệt độ.</li>
              </ul>
            </section>

            <section class="card" id="g-pct">
              <h2>4. Cách tính % dung tích</h2>
              <p>Con số % hiện cạnh lượng tồn (ô Tồn trước / Tồn sau trên phiếu, cột Mức ở Bồn chứa, Màn hình giám sát, Tổng quan, cột Mức sau nạp ở Lịch sử nạp) là <strong>% dung tích</strong>: bồn đang đầy bao nhiêu phần trăm.</p>
              <ul class="formula-list">
                <li><code>Thể tích trong bồn (L) = Khối lượng tồn (kg) ÷ Tỉ trọng (kg/L)</code></li>
                <li><code>% dung tích = Thể tích trong bồn (L) ÷ Dung tích bồn (L) × 100</code></li>
                <li>Ví dụ: bồn 6 m³ (6.000 L) đang có 4.200 kg, tỉ trọng 1,2 → 4.200 ÷ 1,2 = 3.500 L → 3.500 ÷ 6.000 × 100 = <strong>58,3%</strong>.</li>
              </ul>
              <h3>Các số lấy từ đâu</h3>
              <ul>
                <li><strong>Khối lượng tồn</strong>: tồn sổ sách — lần đo gần nhất, cộng các lần nạp, trừ các lần xuất, cộng/trừ điều chỉnh.</li>
                <li><strong>Tỉ trọng</strong>: tỉ trọng nhập ở lần đo mức gần nhất của bồn (chưa đo thì tạm tính 1). Tỉ trọng 1,2 g/cm³ = 1,2 kg/L.</li>
                <li><strong>Dung tích bồn</strong>: thể tích khi bồn đầy, tính từ kích thước bên trong của bồn (mục 2). Mã gồm nhiều bồn: mỗi bồn một dung tích riêng.</li>
              </ul>
              <h3>Cùng công thức ở các chỗ khác</h3>
              <ul class="formula-list">
                <li>Bảng đo bồn trụ đứng, dòng “% thể tích bồn”: <code>3,14 × r × r × (Phần còn lại ÷ 100) ÷ V × 100</code> — ra cùng kết quả vì tỉ trọng triệt tiêu.</li>
                <li>Màn hình giám sát: <code>% tổng dung tích = tổng thể tích đang chứa ÷ tổng dung tích × 100</code>, chỉ cộng các bồn đang dùng đã có số liệu (bồn chưa đo, chưa nạp lần nào thì chưa biết đang chứa bao nhiêu nên chưa tính, như ở Tổng quan).</li>
                <li><strong>Còn trống</strong> (đến đầy bồn): <code>Còn trống = Thể tích bồn × Tỉ trọng − Khối lượng tồn</code> (m³ × g/cm³ ra tấn). Phiếu Nạp báo số này: nạp thêm chừng đó là đầy bồn. Ví dụ trên: 6 m³ × 1,2 − 4,2 tấn = <strong>3 tấn</strong>.</li>
                <li><strong>Còn nạp được</strong> (ullage, tới mức an toàn) = dung tích × mức nạp tối đa (%) − thể tích hiện tại. Không nạp tới 100% để chừa khoảng giãn nở nhiệt.</li>
                <li>“Gần hết” (khi bật cảnh báo: còn từ 5% trở xuống) và “Vượt mức nạp” (trên mức nạp tối đa 95%) so trên % này.</li>
              </ul>
              <p class="muted small">% chỉ đúng khi kích thước bồn khai báo đúng với bồn thật. Kiểm tra ở nút Sửa của bồn, hoặc khi đo bằng bảng thì sửa thể tích (V) và đường kính rồi để dấu tick lưu vào bồn.</p>
            </section>

            <section class="card" id="g-ledger">
              <h2>5. Sổ kho & lượng đã dùng</h2>
              <p>Mỗi bồn có một sổ kho ghi theo thời gian. Tồn sổ sách sau mỗi giao dịch:</p>
              <ul class="formula-list">
                <li>Nạp: <code>tồn = tồn trước + lượng nạp</code> · Xuất dùng: <code>tồn = tồn trước − lượng xuất</code> · Điều chỉnh: <code>tồn = tồn trước ± lượng điều chỉnh</code></li>
                <li>Đo mức: <code>chênh lệch = số đo thực tế − tồn sổ sách</code>; sau đó tồn được đặt bằng số đo thực tế. Lần đo đầu tiên của bồn là tồn đầu kỳ (không tính chênh lệch).</li>
              </ul>
              <p>Sổ mỗi ngày / mỗi kỳ (Tổng quan, Tiêu thụ theo ngày):</p>
              <ul class="formula-list">
                <li><code>Đã dùng = tổng các phiếu Xuất dùng</code> — đúng bằng số đã ghi trên phiếu.</li>
                <li><code>Tồn cuối = Tồn đầu + Nạp − Đã dùng ± Điều chỉnh ± Đo mức</code>; cột “Đo mức ±” là lần đo đầu tiên (ghi tồn đầu) và phần chênh lệch khi đo lại.</li>
              </ul>
              <p>Chênh lệch khi đo lại nhỏ, lúc âm lúc dương là sai số đo bình thường; nếu lệch nhiều nên kiểm tra kích thước bồn, tỉ trọng hoặc phiếu xuất bị sót. Phiếu đo báo khi chênh lệch vượt ngưỡng (mặc định 1%, quản trị viên chỉnh được).</p>
              <p>“Ngày sản xuất” có thể bắt đầu từ một giờ khác 0:00 (ví dụ 6:00 nếu ca 3 kết thúc lúc 6 giờ sáng) — thông số dùng chung, quản trị viên chỉnh được.</p>
            </section>

            <section class="card" id="g-alert">
              <h2>6. Đặt ngưỡng cảnh báo</h2>
              <p>Mỗi bồn có nút gạt cảnh báo ở cột <strong>Cảnh báo</strong> của bảng <em>Bồn chứa</em> (gạt bật → hộp thoại đặt ngưỡng; gạt tắt → tắt ngay; bấm số ngưỡng dưới nút gạt để sửa), trong phiếu <em>Đo mức</em> và ở nút <em>Sửa</em> của bồn. Ngưỡng lưu theo bồn trên máy chủ, mọi máy cùng thấy.</p>
              <ul>
                <li><strong>Gạt bật</strong>: nhập “Báo khi tồn trong bồn còn dưới …” theo <strong>kg</strong> (để trống nếu không cần) — ngay dưới ô tự hiện số kg đó bằng bao nhiêu % thể tích bồn, VD <em>500 kg → bằng 29% thể tích bồn 101</em>. Ngoài ra bồn còn từ <strong>5%</strong> thể tích trở xuống thì luôn báo “Gần hết”.</li>
                <li><strong>Gạt tắt</strong>: không báo “Dưới ngưỡng” và “Gần hết”; vẫn báo “Hết” và “Vượt mức nạp”.</li>
                <li>Khi bồn chạm ngưỡng: nhãn trạng thái trên Bồn chứa và Màn hình giám sát đổi màu, số bồn cần chú ý hiện cạnh mục “Bồn chứa” ở thanh bên, và ngay sau khi lưu phiếu có thông báo.</li>
                <li>Bồn <strong>không dùng</strong> (xem mục 7) thì tạm ngưng mọi cảnh báo; ngưỡng đã đặt vẫn giữ, dùng lại bồn là báo tiếp.</li>
              </ul>
            </section>

            <section class="card" id="g-status">
              <h2>7. Trạng thái bồn</h2>
              <div class="table-wrap"><table class="data">
                <thead><tr><th>Trạng thái</th><th>Điều kiện (xét theo thứ tự)</th></tr></thead>
                <tbody>
                  <tr><td>${badge('off')}</td><td>Bồn đã gạt tắt — không cảnh báo, không tính là bồn cần chú ý.</td></tr>
                  <tr><td>${badge('nodata')}</td><td>Bồn chưa có giao dịch nào — cần đo mức lần đầu.</td></tr>
                  <tr><td>${badge('over')}</td><td>Mức hiện tại vượt mức nạp tối đa an toàn (95%).</td></tr>
                  <tr><td>${badge('empty')}</td><td>Bồn đã hết (tồn bằng 0).</td></tr>
                  <tr><td>${badge('critical')}</td><td>Đã bật cảnh báo và bồn còn từ 5% thể tích trở xuống.</td></tr>
                  <tr><td>${badge('low')}</td><td>Đã bật cảnh báo và tồn còn dưới số kg / tấn đã đặt.</td></tr>
                  <tr><td>${badge('ok')}</td><td>Các trường hợp còn lại.</td></tr>
                </tbody>
              </table></div>
              <p class="muted small">Màu sắc luôn đi kèm biểu tượng và chữ để người mù màu vẫn phân biệt được.</p>
              <h3>Bật / tắt dùng bồn</h3>
              <ul>
                <li>Mỗi bồn (bồn, tote, phuy, jumbo) có một nút gạt: <span class="use-key is-on">${icon('tick')}</span> xanh = đang dùng, <span class="use-key">${icon('cross')}</span> đỏ = không dùng. Nút nằm ở cột <strong>Trạng thái</strong> của bảng <em>Bồn chứa</em>, trên thẻ bồn ở <em>Màn hình giám sát</em>, ở trang chi tiết và trong nút <em>Sửa</em> của bồn. Gạt là lưu ngay, mọi máy cùng thấy.</li>
                <li>Bồn không dùng hiện mờ, có dấu ✕ đỏ; không cảnh báo, không tính “Còn nạp” và % tổng dung tích. Tồn kho, lịch sử nạp / xuất giữ nguyên, tồn vẫn cộng vào tổng.</li>
                <li><strong>Mã gồm nhiều bồn</strong> (VD 117: 6m3 và 20m3 · 125: 20m3 và 14m3): mỗi bồn là một bồn riêng, một dòng / một thẻ ở mọi trang — có nút gạt, tồn kho, %, ngưỡng cảnh báo, phiếu Nạp / Xuất dùng / Đo mức / Điều chỉnh và lịch sử riêng. Bấm vào mã để xem các bồn của mã cạnh nhau.</li>
                <li>Ghi phiếu Nạp hoặc Xuất dùng cho bồn không dùng thì phần mềm hỏi lại, tránh chọn nhầm bồn.</li>
              </ul>
            </section>

            <section class="card" id="g-views">
              <h2>8. Tổng quan, giám sát & bộ lọc</h2>
              <ul>
                <li><strong>Tổng quan</strong>: chọn kỳ (7 ngày … 3 năm qua, toàn bộ, hoặc bấm lịch “Từ ngày” – “Đến ngày”) → khối <em>Tổng tồn kho trong kỳ</em> đọc như một phép tính: <code>Tồn đầu kỳ + Nạp vào − Xuất dùng ± Đo mức, điều chỉnh = Tồn cuối kỳ</code> (bấm ô Nạp / Xuất / Đo mức để xem chi tiết; dòng dưới cho biết cộng bao nhiêu bồn — bồn chưa có số liệu chưa tính), rồi bảng mọi bồn (mã gồm nhiều bồn: mỗi bồn một dòng): tồn đầu kỳ, nạp, xuất, điều chỉnh, đo mức, tồn cuối kỳ, mức %. Dòng tổng của bảng ra đúng các số của phép tính.</li>
                <li><strong>Màn hình giám sát</strong>: mở ra là <em>Giám sát tổng</em> (mọi bồn). Ô “Nhóm giám sát” lọc <em>Kiểm soát chất lỏng</em> (mọi bồn trừ nhóm chất rắn), <em>Kiểm soát chất rắn</em> (bồn bột 214, 215, 501, 502, 600) hoặc <em>Kiểm soát pasti</em> (205 P3, 206 PC, 207 P6, 208 P5, 218 PD2, 219 PA); ô “Loại” lọc <em>Lỏng</em>, <em>Bột</em>, <em>Tote</em>, <em>Phuy</em>, <em>Jumbo</em>. Đổi nhóm hoặc loại của một bồn: mở bồn → Sửa → Nhóm giám sát / Loại (chưa chọn loại thì tự theo hình bồn: tote, phuy, jumbo; bồn chất rắn là bột; còn lại là lỏng). Hình bồn to nhỏ theo thể tích: bồn 75 m³ to nhất, rồi nhỏ dần tới tote và phuy.</li>
                <li><strong>Bồn chứa</strong>: dưới mã bồn ghi bồn loại nào (2m3, 6m3, 14m3, Tote, Phuy, Jumbo…; mã gồm nhiều bồn thì mỗi dòng ghi bồn của dòng đó, VD 125 có dòng 20m3 và dòng 14m3; chưa chọn thì ghi “chưa chọn loại bồn”, chọn ở nút <strong>Sửa</strong>). Bấm nút ▾ ở đầu mỗi cột để sắp xếp hoặc lọc như Excel (chọn bồn, chọn trạng thái, lọc mức/tồn theo khoảng số, lọc ngày nạp); bấm chip phía trên bảng để bỏ lọc. Cột <em>Cao (mm)</em> là mặt hàng trong bồn cao bao nhiêu tính từ đáy; cột <em>Đường kính (m)</em>, <em>Chiều cao bồn (m)</em> là kích thước bồn xưởng đã cho (bồn 2,1 m³: 1,274 m và 1,85 m) — chưa nhập thì ghi “chưa có dữ liệu”, nhập ở nút <strong>Sửa</strong> của bồn. Màn hình hẹp (dưới 1440px) thì bảng cuộn ngang, cột mã bồn và nút thao tác đứng yên.</li>
                <li><strong>Tiêu thụ theo ngày</strong>, <strong>Lịch sử nạp</strong>: bấm nút của một bồn (101, 102, …; mã nhiều bồn có nút cho từng bồn), rồi chọn ngày trên lịch — trang chỉ hiện bồn đó: đã dùng bao nhiêu mỗi ngày, hoặc các lần nạp, và tổng trong khoảng đã chọn. Cuối trang có bảng <em>lịch sử tất cả bồn</em>: mọi phiếu Xuất dùng (trang Tiêu thụ) hoặc mọi lần nạp (trang Lịch sử nạp) của mọi bồn, có khoảng ngày riêng, dòng tổng và nút Xuất Excel — xem được ngay cả khi chưa chọn bồn.</li>
                <li><strong>Nhật ký</strong>: lọc theo bồn, loại giao dịch và ngày trên lịch. Ở các bảng, bấm tên cột để sắp xếp tăng dần (cũ → mới, A → Z, nhỏ → lớn), bấm lần nữa để giảm dần.</li>
              </ul>
            </section>

            <section class="card" id="g-lots">
              <h2>9. Truy xuất theo lần nạp</h2>
              <p>Trang chi tiết bồn ước tính lượng còn lại của từng lần nạp theo <strong>nhập trước – xuất trước (FIFO)</strong>. Lưu ý: chất lỏng trong bồn bị trộn lẫn nên FIFO chỉ là quy ước để truy xuất; khi có sự cố chất lượng nên coi mọi mẻ sản xuất trong khoảng thời gian lần nạp đó còn trong bồn đều có thể liên quan.</p>
            </section>

            <section class="card" id="g-tank">
              <h2>10. Thêm, sửa, xóa bồn</h2>
              <ul>
                <li><strong>Mã bồn mới</strong>: trang <em>Bồn chứa</em> → <strong>Thêm bồn</strong> → gõ mã, bấm hình bồn (hoặc gõ số m³).</li>
                <li><strong>Mã đang có thêm một bồn, tote hoặc phuy nữa</strong> (VD bồn 101): mở bồn 101 → <strong>Thêm bồn</strong>. Bồn mới là một bồn riêng của mã 101: một dòng riêng ở mọi trang; nạp, xuất, đo mức, cảnh báo riêng. Số liệu của bồn đang có giữ nguyên. Một mã có bao nhiêu bồn cũng được.</li>
                <li><strong>Đổi cỡ bồn</strong> (VD 7m3 thành 10m3): mở bồn → <strong>Sửa</strong> → gõ 10 vào ô thể tích, hoặc bấm hình khác → <strong>Lưu</strong>. Chiều cao đổi theo loại mới; đường kính, chiều cao cũng sửa ở đây. Tồn kho (kg) và các phiếu đã ghi giữ nguyên, % tính lại theo cỡ mới.</li>
                <li><strong>Quy cách nạp</strong> (hàng về bằng phuy, tote hoặc bao jumbo) không nằm trong nút Sửa của bồn: khai báo, sửa ở trang <strong>Quy cách nạp</strong> (menu <em>Sổ kho</em>) — xem mục 11.</li>
                <li><strong>Xóa bồn</strong>: mở bồn → <strong>Xóa</strong>. Phần mềm hỏi lại, rồi xóa bồn đó cùng các phiếu của nó; các bồn khác của mã giữ nguyên. Bồn chỉ tạm không dùng thì gạt tắt (mục 7), đừng xóa.</li>
              </ul>
            </section>

            <section class="card" id="g-pack">
              <h2>11. Quy cách nạp &amp; công thức</h2>
              <p>Hàng về bằng <strong>phuy</strong>, <strong>tote</strong> hoặc <strong>bao jumbo</strong> thì khai báo <strong>quy cách nạp</strong> cho mã bồn: mỗi phuy / tote / bao nặng bao nhiêu kg. Phiếu Nạp khi đó có thêm ô <strong>Số phuy</strong> (hoặc <strong>Số tote</strong>, <strong>Số bao jumbo</strong>) cạnh ô số kg. Hàng về bằng xe bồn thì không cần khai báo.</p>
              <ul>
                <li><strong>Khai báo, sửa</strong>: menu <em>Sổ kho</em> → <strong>Quy cách nạp</strong> → bấm bồn (101, 102, …) → <strong>Khai báo quy cách nạp</strong> (hoặc <strong>Sửa quy cách</strong>) → chọn <strong>Phuy</strong>, <strong>Tote</strong> hoặc <strong>Bao jumbo</strong>, nhập mỗi phuy / tote / bao nặng bao nhiêu kg (bao jumbo không có số điền sẵn: xưởng tự nhập); chọn <strong>Không</strong> để bỏ quy cách. Cũng khai báo được ngay trên phiếu Nạp (dòng <em>Khai báo quy cách nạp</em>). Cuối trang là bảng các mã đã khai báo.</li>
                <li>Mã gồm nhiều bồn (VD 117) dùng chung một quy cách. Phiếu đã ghi giữ quy cách lúc nạp: đổi quy cách sau này không đổi các phiếu cũ.</li>
                <li><strong>Chọn số phuy khi nhập kg</strong> (phiếu Nạp): bấm − / + hoặc gõ số phuy thì số kg tự điền; gõ số kg đúng bằng số phuy chẵn (800 kg) thì tự hiện 4 phuy. Cân thực tế lệch chút ít (VD 780 kg): chọn 4 phuy rồi sửa số kg, hoặc gõ 780 rồi chọn 4 phuy — phiếu ghi 780 kg, 4 phuy. Không cần ghi số phuy thì để trống ô này.</li>
                <li>Lịch sử nạp, Nhật ký và file Excel ghi rõ số phuy / tote / bao jumbo của từng lần nạp.</li>
                <li>Bồn Jumbo (hàng để nguyên trong bao) đo mức bằng đếm bao — kg mỗi bao lấy theo quy cách nạp bao jumbo (mục 3).</li>
              </ul>
              <h3>Công thức</h3>
              <ul class="formula-list">
                <li><code>Khối lượng nạp = Số phuy (tote, bao jumbo) × Khối lượng 1 phuy (tote, bao jumbo)</code> — VD bồn 101, 3 phuy × 200 kg = <strong>600 kg</strong>; tote 1.000 kg: 2 tote = <strong>2.000 kg</strong>.</li>
                <li><code>Số phuy (tote, bao jumbo) = Khối lượng nạp ÷ Khối lượng 1 phuy (tote, bao jumbo)</code> — VD 800 kg ÷ 200 = <strong>4 phuy</strong>.</li>
                <li><code>Thể tích nạp (L) = Khối lượng nạp (kg) ÷ Tỉ trọng (kg/L)</code> — tỉ trọng của lần đo mức gần nhất của bồn (chưa đo thì tạm tính 1). VD 600 kg, tỉ trọng 1,2 → 600 ÷ 1,2 = <strong>500 L</strong>.</li>
                <li>Sổ kho vẫn ghi theo kg như mọi phiếu: <code>Tồn sau nạp = Tồn trước + Khối lượng nạp</code> (mục 5).</li>
              </ul>
              <h3>Phần trống của bồn vừa bao nhiêu phuy / tote / bao</h3>
              <ul class="formula-list">
                <li><code>Còn trống (kg) = Thể tích bồn (L) × Tỉ trọng − Khối lượng tồn (kg)</code> — đến đầy bồn, như mục 4.</li>
                <li><code>Số phuy (tote, bao jumbo) vừa = Phần nguyên của (Còn trống ÷ Khối lượng 1 phuy)</code></li>
                <li>VD bồn 101 (2,1 m³, tỉ trọng 1) đang có 680 kg: còn trống 2.100 × 1 − 680 = <strong>1.420 kg</strong> → 1.420 ÷ 200 = 7,1 → vừa <strong>7 phuy</strong> (1.400 kg). Phiếu Nạp ghi dòng này ngay dưới số còn trống; trang Quy cách nạp tính lại với số của bồn đang chọn.</li>
              </ul>
            </section>

            <section class="card" id="g-data">
              <h2>12. Lưu trữ & sao lưu</h2>
              <ul>
                <li>Dữ liệu lưu trong cơ sở dữ liệu <strong>PostgreSQL</strong> trên máy chủ, không lưu trên trình duyệt: mỗi lần nạp/xuất/đo ghi thẳng vào cơ sở dữ liệu và hiện ngay trên các máy đang mở trang.</li>
                <li>Cả xưởng dùng chung một tài khoản đăng nhập, không cần tạo tài khoản riêng cho nhân viên; máy chủ vẫn ghi nhật ký mọi lần thêm/sửa/xóa.</li>
                <li>Mất mạng hoặc máy chủ đang khởi động thì trang báo và tự kết nối lại; trong lúc đó chưa ghi được — không có bản lưu tạm trên máy để tránh lệch số liệu giữa các máy.</li>
                <li>Mọi lần thêm/sửa/xóa đều được ghi nhật ký trên máy chủ: lỡ xóa nhầm vẫn đưa được dữ liệu về như trước.</li>
                <li><strong>Máy chủ tự sao lưu toàn bộ dữ liệu mỗi ngày</strong> và giữ bản sao lưu trong 1 năm (365 ngày gần nhất) — khôi phục được về dữ liệu của bất kỳ ngày nào trong năm qua, không cần tải file sao lưu thủ công.</li>
                <li>Mọi nút <strong>Xuất Excel</strong> tạo cùng một mẫu báo cáo: logo và tên KovaNanoPro, phần đầu văn bản (đơn vị, Quốc hiệu – Tiêu ngữ, ngày lập), tên báo cáo, các dòng tóm tắt, bảng có STT với đúng các cột như trên web, dòng tổng và chỗ ký; in vừa khổ A4 ngang, dòng tiêu đề bảng lặp lại ở mỗi trang.</li>
              </ul>
            </section>

            <section class="card" id="g-src">
              <h2>13. Nguồn tham khảo</h2>
              <ol class="sources">${SOURCES.map(([t, u]) => html`<li><a href="${u}" target="_blank" rel="noopener noreferrer">${t} ${icon('external')}</a></li>`)}</ol>
            </section>
          </article>
        </div>`;
    },
    mount(root, param, query) {
      this._root = root;
      const go = (id, smooth) => {
        const sec = root.querySelector('#' + id);
        if (!sec) return;
        sec.scrollIntoView({ behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto', block: 'start' });
        const h = sec.querySelector('h2');
        if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
      };
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-scroll]');
        if (b) go(b.dataset.scroll, true);
      });
      // Đường dẫn tới một mục (VD #/guide?sec=g-pack ở trang Quy cách nạp): cuộn tới sau khi khung trang đã đưa về đầu trang
      const want = query && query.sec;
      if (want && SECTIONS.some(([id]) => id === want)) requestAnimationFrame(() => go(want, false));
    },
    /** Dữ liệu đổi (máy này hoặc máy khác sửa kích thước bồn) → vẽ lại bảng kích thước bồn của xưởng. */
    update() {
      const box = this._root && this._root.querySelector('[data-slot="sizes"]');
      if (box) box.innerHTML = sizeTable();
    },
    unmount() { this._root = null; },
  };
})();
