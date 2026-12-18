/*
 * KovaNano — Các form nhập liệu (hộp thoại): giao dịch nạp/xuất/đo/điều chỉnh, bồn, nguyên liệu, barem.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, modal, toast, confirmBox, toInputDT, fromInputDT, readNum, tankOptions, materialOptions } = KN.ui;
  const st = () => KN.store;

  /* ------------------------------------------------------------------ *
   *  Trường kích thước bồn (dùng chung cho form bồn & trang Tính bồn)
   * ------------------------------------------------------------------ */
  const fnum = (v) => (v == null || v === '' || !Number.isFinite(+v) ? '' : String(+v).replace('.', ','));
  /** scope: tiền tố để id không trùng giữa các hình dạng (v/h/r/t). */
  const numField = (scope, name, label, value, help, extra = '') => html`
    <div class="field" ${KN.ui.raw(extra)}>
      <label for="g-${scope}-${name}">${label}</label>
      <input id="g-${scope}-${name}" name="${name}" type="text" inputmode="decimal" value="${fnum(value)}" autocomplete="off">
      ${help ? html`<div class="help">${help}</div>` : ''}
    </div>`;

  function tableToText(rows) {
    return (rows || []).map((r) => `${fnum(r[0])}\t${fnum(r[1])}`).join('\n');
  }

  function geoFields(g) {
    const sel = (name, opts, val) => opts.map(([v, l]) => html`<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`);
    return html`
      <div class="field">
        <label for="g-shape">Hình dạng bồn</label>
        <select id="g-shape" name="shape">${sel('shape', Object.entries(C.SHAPES).map(([k, v]) => [k, v.label]), g.shape)}</select>
        <div class="help" data-slot="shape-hint">${(C.SHAPES[g.shape] || {}).hint || ''}</div>
      </div>
      <div class="form-grid" data-shape="vcyl">
        ${numField('v', 'D', 'Đường kính trong D (mm)', g.D)}
        ${numField('v', 'H', 'Chiều cao thân trụ H (mm)', g.H, 'Phần thân thẳng, không gồm đáy côn/elip.')}
        <div class="field">
          <label for="g-v-bottom">Kiểu đáy</label>
          <select id="g-v-bottom" name="bottom">${sel('bottom', Object.entries(C.BOTTOM_TYPES).map(([k, v]) => [k, v.label]), g.bottom)}</select>
        </div>
        ${numField('v', 'coneH', 'Chiều cao đáy côn (mm)', g.coneH, '', 'data-bottom="cone"')}
        ${numField('v', 'coneD', 'Đường kính cửa xả đáy côn (mm)', g.coneD, '0 nếu côn nhọn.', 'data-bottom="cone"')}
        ${numField('v', 'dishZ', 'Độ sâu đáy elip (mm)', g.dishZ, 'Elip 2:1 có độ sâu = D/4.', 'data-bottom="dish"')}
      </div>
      <div class="form-grid" data-shape="hcyl">
        ${numField('h', 'D', 'Đường kính trong D (mm)', g.D)}
        ${numField('h', 'L', 'Chiều dài thân trụ L (mm)', g.L, 'Khoảng giữa hai đường hàn đầu bồn (không gồm đầu).')}
        <div class="field">
          <label for="g-h-heads">Kiểu đầu bồn</label>
          <select id="g-h-heads" name="heads">${sel('heads', Object.entries(C.HEAD_TYPES).map(([k, v]) => [k, v.label]), g.heads)}</select>
        </div>
        ${numField('h', 'headZ', 'Độ sâu mỗi đầu bồn (mm)', g.headZ, '', 'data-heads="custom"')}
      </div>
      <div class="form-grid three" data-shape="rect">
        ${numField('r', 'L', 'Chiều dài L (mm)', g.L)}
        ${numField('r', 'W', 'Chiều rộng W (mm)', g.W)}
        ${numField('r', 'H', 'Chiều cao H (mm)', g.H)}
      </div>
      <div class="field" data-shape="table">
        <label for="g-table">Barem: mỗi dòng "chiều cao (mm) [Tab] thể tích (L)"</label>
        <textarea id="g-table" name="table" rows="8" spellcheck="false" placeholder="0&#9;0&#10;100&#9;52,5&#10;200&#9;148,3">${tableToText(g.table)}</textarea>
        <div class="help">Dán trực tiếp 2 cột từ Excel (biên bản kiểm định/hiệu chuẩn bồn). Chấp nhận dấu phẩy hoặc dấu chấm thập phân; không dùng dấu phân cách hàng nghìn. Giữa các dòng sẽ nội suy tuyến tính.</div>
        <div class="help" data-slot="table-status"></div>
      </div>`;
  }

  /** Đọc cấu hình hình học từ form (chỉ các trường thuộc hình dạng đang chọn). */
  function readGeo(root) {
    const shape = root.querySelector('[name="shape"]').value;
    const box = (s) => root.querySelector(`[data-shape="${s}"]`);
    const val = (scope, name) => {
      const el = scope && scope.querySelector(`[name="${name}"]`);
      return el ? C.parseNumber(el.value) : NaN;
    };
    const g = { shape };
    if (shape === 'vcyl') {
      const b = box('vcyl');
      Object.assign(g, { D: val(b, 'D'), H: val(b, 'H'), bottom: b.querySelector('[name="bottom"]').value, coneH: val(b, 'coneH'), coneD: val(b, 'coneD') || 0, dishZ: val(b, 'dishZ') });
    } else if (shape === 'hcyl') {
      const b = box('hcyl');
      Object.assign(g, { D: val(b, 'D'), L: val(b, 'L'), heads: b.querySelector('[name="heads"]').value, headZ: val(b, 'headZ') });
    } else if (shape === 'rect') {
      const b = box('rect');
      Object.assign(g, { L: val(b, 'L'), W: val(b, 'W'), H: val(b, 'H') });
    } else if (shape === 'table') {
      const parsed = C.parseTableText(root.querySelector('[name="table"]').value);
      g.table = parsed.rows;
      g._bad = parsed.bad;
    }
    for (const k of Object.keys(g)) if (typeof g[k] === 'number' && !Number.isFinite(g[k])) g[k] = 0;
    return g;
  }

  function syncGeo(root) {
    const shape = root.querySelector('[name="shape"]').value;
    root.querySelectorAll('[data-shape]').forEach((el) => { el.hidden = el.dataset.shape !== shape; });
    const bottom = root.querySelector('[data-shape="vcyl"] [name="bottom"]').value;
    root.querySelectorAll('[data-bottom]').forEach((el) => { el.hidden = el.dataset.bottom !== bottom; });
    const heads = root.querySelector('[data-shape="hcyl"] [name="heads"]').value;
    root.querySelectorAll('[data-heads]').forEach((el) => { el.hidden = el.dataset.heads !== heads; });
    const hint = root.querySelector('[data-slot="shape-hint"]');
    if (hint) hint.textContent = (C.SHAPES[shape] || {}).hint || '';
  }

  function bindGeo(root, onChange) {
    syncGeo(root);
    root.addEventListener('input', (e) => { if (e.target.closest('[data-geo]')) onChange(); });
    root.addEventListener('change', (e) => {
      if (e.target.matches('[name="shape"], [name="bottom"], [name="heads"]')) syncGeo(root);
      if (e.target.closest('[data-geo]')) onChange();
    });
  }

  /** Khối xem trước hình học: hình bồn + dung tích. */
  function geoPreview(g, density, extra) {
    const geo = C.geometry(g);
    if (!geo.valid) {
      return html`<div class="callout tone-critical">${icon('alert')}<div>${geo.errors.map((e) => html`<div>${e}</div>`)}</div></div>`;
    }
    const fake = { geo, tank: { code: '', maxFillPct: (extra && extra.maxFillPct) || 95, lowPct: (extra && extra.lowPct) || 20, critPct: (extra && extra.critPct) || 10 }, hasData: false, status: 'nodata', heightMm: 0, pct: 0 };
    return html`
      <div class="geo-prev">
        ${KN.charts.tankSvg(fake, { size: 'lg', w: 250, h: 200 })}
        <dl class="kv">
          <div><dt>Dung tích toàn phần</dt><dd><strong>${fmt.L(geo.capacityL)}</strong> (${fmt.n(geo.capacityL / 1000, 3)} m³)</dd></div>
          <div><dt>Chiều cao đo được tối đa</dt><dd>${fmt.mm(geo.maxH)}</dd></div>
          ${density ? html`<div><dt>Khối lượng khi đầy</dt><dd>${fmt.kg(geo.capacityL * density)} <span class="muted">(KLR ${fmt.n(density, 3)} kg/L)</span></dd></div>` : ''}
          ${extra && extra.maxFillPct ? html`<div><dt>Mức nạp tối đa ${fmt.n(extra.maxFillPct, 0)}%</dt><dd>${fmt.L((geo.capacityL * extra.maxFillPct) / 100)} · cao ${fmt.mm(geo.heightAt((geo.capacityL * extra.maxFillPct) / 100))}</dd></div>` : ''}
          ${geo.shape !== 'table' ? html`<div><dt>Thể tích / 1 mm (giữa bồn)</dt><dd>${fmt.L(geo.volumeAt(geo.maxH / 2 + 0.5) - geo.volumeAt(geo.maxH / 2 - 0.5), 3)}</dd></div>` : ''}
        </dl>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   *  Giao dịch: nạp / xuất dùng / đo kiểm / điều chỉnh
   * ------------------------------------------------------------------ */
  const TITLES = { refill: 'Nạp nguyên liệu vào bồn', usage: 'Xuất nguyên liệu cho sản xuất', measure: 'Đo kiểm mức bồn', adjust: 'Điều chỉnh tồn bồn' };
  const SUBMIT = { refill: 'Lưu phiếu nạp', usage: 'Lưu phiếu xuất', measure: 'Lưu kết quả đo', adjust: 'Lưu điều chỉnh' };
  const ADJ_REASONS = ['Chuyển sang bồn khác', 'Nhận từ bồn khác', 'Hủy bỏ / hư hỏng', 'Trả lại nhà cung cấp', 'Lấy mẫu kiểm nghiệm', 'Hiệu chỉnh sổ sách', 'Khác'];
  const MODES = [
    ['height', 'Chiều cao chất lỏng', 'mm'],
    ['ullage', 'Khoảng trống', 'mm'],
    ['volume', 'Thể tích', 'L'],
    ['mass', 'Khối lượng', 'kg'],
  ];
  let lastMode = 'height';
  const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  /** Một dòng nhập của bảng đo bồn (giống bảng Excel của xưởng); green = ô xanh nhập số đo. */
  const xlRow = (name, label, unit, green) => html`
    <tr class="${green ? 'xl-in' : ''}">
      <th scope="row"><label for="xl-${name}">${label}</label></th>
      <td class="xl-num"><input id="xl-${name}" name="${name}" type="text" inputmode="decimal" autocomplete="off" aria-required="true" aria-describedby="xl-${name}-err">
        <div class="field-error" id="xl-${name}-err" data-err="${name}"></div></td>
      <td>${unit}</td>
    </tr>`;

  function distinct(field) {
    const set = new Set();
    for (const x of st().txAll()) if (x[field]) set.add(x[field]);
    return [...set].sort((a, b) => a.localeCompare(b, 'vi')).slice(0, 200);
  }

  /**
   * Ô "Người thực hiện": cả xưởng dùng chung một tài khoản nên tên người làm do người ghi gõ vào;
   * máy này nhớ tên gõ lần trước để lần ghi sau điền sẵn (chưa gõ lần nào thì để trống).
   */
  const operatorKey = () => 'kovanano.operator.' + ((KN.api.state.user || {}).id || '');
  function defaultOperator() {
    try { return localStorage.getItem(operatorKey()) || ''; } catch { return ''; }
  }
  function rememberOperator(name) {
    const op = String(name || '').trim();
    try {
      if (op) localStorage.setItem(operatorKey(), op);
      else localStorage.removeItem(operatorKey());
    } catch { /* bỏ qua */ }
  }

  function openTx(type, tankId) {
    const store = st();
    if (!store.tanks().some((t) => store.geoOf(t).valid)) {
      toast('warning', 'Chưa có bồn nào được cấu hình kích thước hợp lệ.');
      return;
    }
    const preset = tankId && store.tank(tankId) && store.geoOf(store.tank(tankId)).valid ? tankId : '';
    const qtyLabel = { refill: 'Lượng nạp', usage: 'Lượng xuất', adjust: 'Lượng điều chỉnh (+ tăng / − giảm)' }[type];
    const body = html`
      <div class="form-grid">
        <div class="field">
          <label for="tx-tank">Bồn <span class="req" aria-hidden="true">*</span></label>
          <select id="tx-tank" name="tankId" required>${preset ? '' : html`<option value="">— Chọn bồn —</option>`}${tankOptions(preset, { onlyValid: true })}</select>
          <div class="field-error" data-err="tankId"></div>
        </div>
        <div class="field">
          <label for="tx-ts">Thời gian <span class="req" aria-hidden="true">*</span></label>
          <input type="datetime-local" id="tx-ts" name="ts" value="${toInputDT(Date.now())}" required>
          <div class="field-error" data-err="ts"></div>
        </div>
      </div>
      <div class="tank-brief" data-slot="brief"></div>
      ${type === 'measure'
        ? html`
          <div class="xl-wrap" data-slot="sheet">
            <table class="xl-sheet">
              <caption>KHỐI LƯỢNG SƠN TRONG BỒN <span data-slot="xl-code">—</span></caption>
              <thead><tr><th scope="col">BỒN <span data-slot="xl-code2"></span></th><th scope="col">GIÁ TRỊ</th><th scope="col">ĐƠN VỊ</th></tr></thead>
              <tbody>
                ${xlRow('xlV', 'THỂ TÍCH BỒN (V)', 'm³')}
                ${xlRow('xlD', 'ĐƯỜNG KÍNH BỒN', 'm')}
                <tr><th scope="row">BÁN KÍNH BỒN</th><td class="xl-num"><output data-slot="xl-r">—</output></td><td>m</td></tr>
                ${xlRow('xlH', 'CHIỀU CAO PHẦN ĐO ĐƯỢC', 'cm', true)}
                ${xlRow('xlDen', 'TỈ TRỌNG LOẠI SƠN CẦN TÍNH', 'g/cm³', true)}
                <tr class="xl-out"><th scope="row">KHỐI LƯỢNG SƠN TRONG BỒN</th><td class="xl-num"><output data-slot="xl-m" aria-live="polite">—</output></td><td>tấn</td></tr>
              </tbody>
            </table>
            <div class="xl-formula" data-slot="xl-formula"></div>
            <p class="help">Ô xanh: nhập số đo. Chiều cao phần đo được: đo từ miệng bồn xuống mặt sơn (phần trống), đơn vị cm.
              Thể tích và đường kính lấy theo cấu hình bồn — sửa trực tiếp trong bảng nếu chưa đúng.</p>
            <label class="xl-save" data-slot="xl-save" hidden><input type="checkbox" name="xlSave" checked> <span data-slot="xl-save-text"></span></label>
          </div>
          <div data-slot="modes" hidden>
            <fieldset class="seg-field">
              <legend>Cách nhập kết quả đo</legend>
              <div class="segmented">
                ${MODES.map(([v, l]) => html`<label class="seg"><input type="radio" name="mode" value="${v}" ${v === lastMode ? 'checked' : ''}><span>${l}</span></label>`)}
              </div>
            </fieldset>
            <div class="field">
              <label for="tx-val"><span data-slot="val-label"></span> <span class="req" aria-hidden="true">*</span></label>
              <input id="tx-val" name="value" type="text" inputmode="decimal" autocomplete="off">
              <div class="help" data-slot="val-help"></div>
              <div class="field-error" data-err="value"></div>
            </div>
            <div data-slot="mres"></div>
          </div>`
        : html`
          <div class="field">
            <label for="tx-qty">${qtyLabel} <span class="req" aria-hidden="true">*</span></label>
            <div class="input-group">
              <input id="tx-qty" name="qty" type="text" inputmode="decimal" required autocomplete="off" placeholder="0">
              <select name="unit" aria-label="Đơn vị"><option value="kg">kg</option><option value="L">L</option></select>
            </div>
            <div class="help" data-slot="conv">Nhập theo kg hoặc lít — tự quy đổi theo khối lượng riêng của nguyên liệu.</div>
            <div class="field-error" data-err="qty"></div>
          </div>`}
      ${type === 'refill'
        ? html`
          <details class="helper">
            <summary>${icon('measure')} Tính lượng nạp từ chiều cao đo trước và sau khi nạp</summary>
            <div class="form-grid">
              <div class="field"><label for="tx-hb">Chiều cao trước khi nạp (mm)</label><input id="tx-hb" type="text" inputmode="decimal" data-dv="before" autocomplete="off"></div>
              <div class="field"><label for="tx-ha">Chiều cao sau khi nạp (mm)</label><input id="tx-ha" type="text" inputmode="decimal" data-dv="after" autocomplete="off"></div>
            </div>
            <div class="helper-out" data-slot="dv"></div>
          </details>
          <div class="form-grid three">
            <div class="field"><label for="tx-lot">Số lô</label><input id="tx-lot" name="lot" maxlength="60"></div>
            <div class="field"><label for="tx-sup">Nhà cung cấp</label><input id="tx-sup" name="supplier" maxlength="120" list="dl-sup"></div>
            <div class="field"><label for="tx-doc">Số chứng từ / phiếu nhập</label><input id="tx-doc" name="docNo" maxlength="60"></div>
          </div>
          <datalist id="dl-sup">${distinct('supplier').map((s) => html`<option value="${s}"></option>`)}</datalist>`
        : ''}
      ${type === 'usage'
        ? html`
          <div class="form-grid">
            <div class="field"><label for="tx-batch">Số mẻ / lệnh sản xuất</label><input id="tx-batch" name="batchNo" maxlength="60"></div>
            <div class="field"><label for="tx-prod">Sản phẩm</label><input id="tx-prod" name="product" maxlength="120" list="dl-prod"></div>
          </div>
          <datalist id="dl-prod">${distinct('product').map((s) => html`<option value="${s}"></option>`)}</datalist>`
        : ''}
      ${type === 'adjust'
        ? html`<div class="field"><label for="tx-reason">Lý do <span class="req" aria-hidden="true">*</span></label>
            <select id="tx-reason" name="reason">${ADJ_REASONS.map((r) => html`<option>${r}</option>`)}</select></div>`
        : ''}
      <div class="form-grid">
        <div class="field"><label for="tx-op">Người thực hiện</label><input id="tx-op" name="operator" value="${defaultOperator()}" maxlength="80" placeholder="Tên người làm"></div>
        <div class="field"><label for="tx-note">Ghi chú</label><input id="tx-note" name="note" maxlength="300"></div>
      </div>
      <div data-slot="preview" aria-live="polite"></div>`;

    let form;
    const E = (name) => form.elements[name];
    const slot = (n) => form.querySelector(`[data-slot="${n}"]`);
    const setErr = (name, msg) => {
      const el = form.querySelector(`[data-err="${name}"]`);
      if (el) el.textContent = msg || '';
      const input = E(name);
      if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    };

    /** Bồn trụ đứng đo theo bảng (công thức Excel của xưởng); hình dạng khác nhập theo các cách cũ. */
    const useSheet = (t) => !t || t.shape === 'vcyl';
    let sheetFor = null; // id bồn đã điền sẵn thể tích, đường kính, tỉ trọng vào bảng

    function showSheet(t) {
      const on = useSheet(t);
      slot('sheet').hidden = !on;
      slot('modes').hidden = on;
      const code = t ? t.code : '—';
      slot('xl-code').textContent = code;
      slot('xl-code2').textContent = t ? t.code : '';
      return on;
    }

    /** Điền sẵn V, đường kính theo cấu hình bồn; tỉ trọng theo nguyên liệu hoặc lần đo bảng gần nhất. */
    function prefillSheet(t, geo) {
      sheetFor = t.id;
      const mat = store.material(t.materialId);
      const last = store.txOfTank(t.id).filter((x) => x.type === 'measure' && x.input && x.input.mode === 'sheet' && x.density > 0).pop();
      E('xlV').value = geo.valid ? fnum(round(geo.capacityL / 1000, 3)) : '';
      E('xlD').value = t.D > 0 ? fnum(round(t.D / 1000, 4)) : '';
      E('xlDen').value = fnum(mat && mat.density > 0 ? mat.density : last ? last.density : '');
    }

    /** Bảng đo: =B3*B7-(3.14*B5*B5*(B6/100)*B7) → khối lượng (tấn); trả về phần giao dịch + kích thước bồn mới (nếu lưu). */
    function computeSheet(t, geo, final) {
      if (t.id !== sheetFor) prefillSheet(t, geo);
      const V = readNum(E('xlV'));
      const Dm = readNum(E('xlD'));
      const hCm = readNum(E('xlH'));
      const d = readNum(E('xlDen'));
      let ok = true;
      const check = (name, v, good, bad, empty) => {
        const typed = E(name).value.trim() !== '';
        if (!Number.isFinite(v)) {
          if (final || typed) setErr(name, typed ? 'Nhập số hợp lệ.' : empty);
          ok = false;
        } else if (!good(v)) {
          setErr(name, bad);
          ok = false;
        }
      };
      check('xlV', V, (v) => v > 0, 'Thể tích bồn phải lớn hơn 0.', 'Nhập thể tích bồn.');
      check('xlD', Dm, (v) => v > 0, 'Đường kính phải lớn hơn 0.', 'Nhập đường kính bồn.');
      check('xlH', hCm, (v) => v >= 0, 'Chiều cao không được âm.', 'Nhập chiều cao phần đo được.');
      check('xlDen', d, (v) => v > 0 && v < 25, 'Tỉ trọng phải lớn hơn 0 (g/cm³).', 'Nhập tỉ trọng sơn.');
      slot('xl-r').textContent = Dm > 0 ? fmt.n(Dm / 2, 4) : '—';
      const s = ok ? C.sheetMass(V, Dm, hCm, d) : null;
      if (s && s.tons < -1e-9) {
        setErr('xlH', `Lớn hơn chiều cao bồn — tối đa ${fmt.n(s.maxHcm, 1)} cm.`);
        ok = false;
      }
      slot('xl-m').textContent = ok ? fmt.fixed(Math.max(0, s.tons), 2) : '—';
      const n4 = (v) => fmt.n(v, 4);
      slot('xl-formula').innerHTML = html`
        <div><span class="muted">Công thức:</span> Khối lượng = V × Tỉ trọng − (3,14 × r × r × (h ÷ 100) × Tỉ trọng)</div>
        ${ok
          ? html`<div class="xl-calc">= ${n4(V)} × ${n4(d)} − (3,14 × ${n4(s.r)} × ${n4(s.r)} × (${n4(hCm)} ÷ 100) × ${n4(d)})
              = <strong>${fmt.fixed(Math.max(0, s.tons), 2)} tấn</strong> = ${fmt.kg(Math.max(0, s.kg), 1)}</div>
            <div class="muted">Thể tích sơn còn trong bồn: ${fmt.n(Math.max(0, s.paintM3), 3)} m³ (${fmt.pct((Math.max(0, s.paintM3) / V) * 100)} thể tích bồn)</div>`
          : ''}`;

      // Thể tích / đường kính khác cấu hình bồn → hỏi lưu vào cấu hình (mặc định có), ghi cùng kết quả đo
      const capM3 = geo.valid ? geo.capacityL / 1000 : 0;
      const changed = ok && (Math.abs(V - capM3) > 0.0005 || Math.abs(Dm * 1000 - (+t.D || 0)) > 0.05);
      const box = slot('xl-save');
      box.hidden = !changed;
      if (changed) {
        slot('xl-save-text').innerHTML = html`Lưu thể tích ${fmt.n(V, 3)} m³ và đường kính ${fmt.n(Dm, 4)} m vào cấu hình bồn <strong>${t.code}</strong>
          <span class="muted">(đang lưu: ${fmt.n(capM3, 3)} m³ · ${fmt.n((+t.D || 0) / 1000, 4)} m)</span>`;
      }
      if (!ok) return null;
      let fitted = null;
      if (changed && E('xlSave').checked) {
        fitted = C.fitVcyl(t, Dm * 1000, V * 1000);
        if (!fitted) {
          setErr('xlV', 'Thể tích quá nhỏ so với đường kính và kiểu đáy của bồn.');
          return null;
        }
      }
      const g = fitted ? C.geometry(fitted) : geo;
      const volumeL = Math.max(0, s.paintM3 * 1000);
      return {
        tank: fitted,
        geo: g,
        density: d,
        fields: {
          density: d,
          measuredKg: Math.round(Math.max(0, s.kg) * 1000) / 1000,
          volumeL: Math.round(volumeL * 1000) / 1000,
          heightMm: g.valid ? g.heightAt(volumeL) : 0,
          input: { mode: 'sheet', V, D: Dm, hCm, density: d },
        },
      };
    }

    function compute(final) {
      ['tankId', 'ts', 'qty', 'value', 'xlV', 'xlD', 'xlH', 'xlDen'].forEach((n) => setErr(n, ''));
      const t = store.tank(E('tankId').value);
      if (type === 'measure') showSheet(t);
      if (!t) {
        slot('brief').innerHTML = html`<p class="muted">Chọn bồn để xem tồn hiện tại và mức còn nạp được.</p>`;
        slot('preview').innerHTML = '';
        if (final) setErr('tankId', 'Hãy chọn bồn.');
        return null;
      }
      const geo = store.geoOf(t);
      const dens = store.densityOf(t);
      const mat = store.material(t.materialId);
      const cur = store.metrics(t.id);
      slot('brief').innerHTML = html`
        ${KN.charts.tankSvg(cur, { w: 54, h: 64 })}
        <div class="brief-text">
          <div><strong>${t.code}</strong> · ${mat ? mat.name : 'Chưa gán nguyên liệu'} <span class="muted">· KLR ${fmt.n(dens, 3)} kg/L</span></div>
          <div>Tồn hiện tại: <strong>${fmt.kg(cur.balanceKg)}</strong> · ${fmt.L(cur.volL)} · ${fmt.mm(cur.heightMm)} · ${fmt.pct(cur.pct)}</div>
          <div class="muted">Còn nạp được tới mức an toàn ${fmt.n(t.maxFillPct, 0)}%: ${fmt.kg(cur.ullageKg)} (${fmt.L(cur.ullageL)}) · Dung tích ${fmt.L(geo.capacityL)}</div>
        </div>`;
      const tsMs = fromInputDT(E('ts').value);
      if (!Number.isFinite(tsMs)) { setErr('ts', 'Nhập thời gian hợp lệ.'); return null; }
      const tx = { type, tankId: t.id, ts: new Date(tsMs).toISOString(), operator: E('operator').value, note: E('note').value, density: dens };
      let valid = true;
      let geoP = geo;    // hình học để tính % trong phần xem trước (kích thước mới nếu lưu cùng kết quả đo)
      let densP = dens;  // tỉ trọng bồn sau khi lưu
      let newTank = null;
      if (type === 'measure' && useSheet(t)) {
        const res = computeSheet(t, geo, final);
        if (!res) { slot('preview').innerHTML = ''; return null; }
        Object.assign(tx, res.fields);
        newTank = res.tank;
        geoP = res.geo;
        if (!(mat && mat.density > 0)) densP = res.density;
      } else if (type === 'measure') {
        const mode = form.querySelector('[name="mode"]:checked').value;
        const unit = MODES.find((m) => m[0] === mode)[2];
        const refH = t.refHeightMm > 0 ? t.refHeightMm : geo.maxH;
        slot('val-label').textContent = `${MODES.find((m) => m[0] === mode)[1]} (${unit})`;
        slot('val-help').textContent = {
          height: 'Đo từ đáy bồn (điểm thấp nhất) lên mặt chất lỏng — bằng thước nhúng hoặc đầu đo mức.',
          ullage: `Đo từ điểm tham chiếu trên miệng bồn xuống mặt chất lỏng. Chiều cao tham chiếu = ${fmt.mm(refH)} → chiều cao chất lỏng = ${fmt.n(refH, 0)} − khoảng trống.`,
          volume: 'Thể tích đọc từ đồng hồ/lưu lượng kế hoặc barem.',
          mass: 'Khối lượng từ cân bồn (loadcell) hoặc cân bàn.',
        }[mode];
        const v = readNum(E('value'));
        let h, V, kg;
        if (Number.isFinite(v)) {
          if (mode === 'height') { h = v; V = geo.volumeAt(h); }
          else if (mode === 'ullage') { h = refH - v; V = geo.volumeAt(h); }
          else if (mode === 'volume') { V = v; h = geo.heightAt(V); }
          else { kg = v; V = kg / dens; h = geo.heightAt(V); }
          if (kg == null) kg = V * dens;
          if (v < 0) { setErr('value', 'Giá trị không được âm.'); valid = false; }
          else if (h < 0) { setErr('value', 'Khoảng trống lớn hơn chiều cao tham chiếu.'); valid = false; }
          else if (h > geo.maxH + 0.5 || V > geo.capacityL * 1.002) { setErr('value', `Vượt chiều cao/dung tích bồn (${fmt.mm(geo.maxH)} · ${fmt.L(geo.capacityL)}).`); valid = false; }
        } else {
          valid = false;
          if (final) setErr('value', 'Nhập kết quả đo.');
        }
        slot('mres').innerHTML = valid
          ? html`<div class="calc-strip">
              <div><span>Chiều cao</span><strong>${fmt.mm(h)}</strong></div>
              <div><span>Thể tích</span><strong>${fmt.L(V)}</strong></div>
              <div><span>Khối lượng</span><strong>${fmt.kg(kg)}</strong></div>
              <div><span>% dung tích</span><strong>${fmt.pct((V / geo.capacityL) * 100)}</strong></div>
            </div>`
          : '';
        if (!valid) { slot('preview').innerHTML = ''; return null; }
        Object.assign(tx, { measuredKg: Math.max(0, kg), heightMm: Math.max(0, h), volumeL: Math.max(0, V), input: { mode, value: v } });
      } else {
        const q = readNum(E('qty'));
        const unit = E('unit').value;
        if (!Number.isFinite(q) || (type !== 'adjust' && q <= 0) || q === 0) {
          slot('conv').textContent = 'Nhập theo kg hoặc lít — tự quy đổi theo khối lượng riêng của nguyên liệu.';
          if (final || (E('qty').value.trim() && !Number.isFinite(q))) setErr('qty', type === 'adjust' ? 'Nhập số khác 0 (âm để giảm tồn).' : 'Nhập số lượng lớn hơn 0.');
          slot('preview').innerHTML = '';
          return null;
        }
        const kg = unit === 'kg' ? q : q * dens;
        const L = unit === 'L' ? q : q / dens;
        slot('conv').textContent = unit === 'kg' ? `= ${fmt.L(L)} (KLR ${fmt.n(dens, 3)} kg/L)` : `= ${fmt.kg(kg)} (KLR ${fmt.n(dens, 3)} kg/L)`;
        Object.assign(tx, { qtyKg: kg, qtyL: L, unit });
        if (type === 'refill') Object.assign(tx, { lot: E('lot').value, supplier: E('supplier').value, docNo: E('docNo').value });
        if (type === 'usage') Object.assign(tx, { batchNo: E('batchNo').value, product: E('product').value });
        if (type === 'adjust') tx.reason = E('reason').value;
      }
      const chk = store.checkTx(tx, newTank ? { tank: newTank } : undefined);
      const r = chk.row;
      const pctOf = (kg) => (geoP.capacityL > 0 ? (kg / densP / geoP.capacityL) * 100 : 0);
      slot('preview').innerHTML = html`
        ${r
          ? html`<div class="calc-strip">
              <div><span>Tồn trước</span><strong>${fmt.kg(r.before)}</strong><em>${fmt.pct(pctOf(r.before))}</em></div>
              <div><span>${type === 'measure' ? (r.opening ? 'Tồn đầu kỳ' : 'Chênh lệch so với sổ') : 'Thay đổi'}</span>
                <strong>${type === 'measure' && r.opening ? fmt.kg(r.after) : fmt.signed(r.delta, 'kg')}</strong>
                <em>${type === 'measure' && !r.opening && r.before > 0 ? fmt.signed((r.variance / r.before) * 100, '%', 2) : ''}</em></div>
              <div><span>Tồn sau</span><strong>${fmt.kg(r.after)}</strong><em>${fmt.pct(pctOf(r.after))}</em></div>
            </div>`
          : ''}
        ${type === 'measure' && r && r.opening ? html`<div class="callout tone-info">${icon('info')}<div>Đây là lần đo đầu tiên của bồn — được ghi nhận là <strong>tồn đầu kỳ</strong>.</div></div>` : ''}
        ${chk.errors.map((e) => html`<div class="callout tone-critical">${icon('octagon')}<div>${e}</div></div>`)}
        ${chk.warnings.map((w) => html`<div class="callout tone-warning">${icon('alert')}<div>${w}</div></div>`)}`;
      return { tx, chk, tank: newTank };
    }

    function computeDv() {
      const t = store.tank(E('tankId').value);
      const out = slot('dv');
      if (!out) return;
      const hb = readNum(form.querySelector('[data-dv="before"]'));
      const ha = readNum(form.querySelector('[data-dv="after"]'));
      if (!t || !Number.isFinite(hb) || !Number.isFinite(ha)) { out.innerHTML = html`<p class="muted">Nhập 2 chiều cao để tính lượng đã nạp theo hình dạng bồn.</p>`; return; }
      const geo = store.geoOf(t);
      const dens = store.densityOf(t);
      const dV = geo.volumeAt(ha) - geo.volumeAt(hb);
      if (ha <= hb) { out.innerHTML = html`<div class="callout tone-warning">${icon('alert')}<div>Chiều cao sau phải lớn hơn chiều cao trước.</div></div>`; return; }
      out.innerHTML = html`<div class="dv-row"><span>V(${fmt.n(ha, 0)}) − V(${fmt.n(hb, 0)}) = <strong>${fmt.L(dV)}</strong> = <strong>${fmt.kg(dV * dens)}</strong></span>
        <button type="button" class="btn btn-sm" data-act="use-dv" data-kg="${(dV * dens).toFixed(3)}">Dùng giá trị này</button></div>`;
    }

    modal({
      title: TITLES[type],
      size: 'lg',
      body,
      footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon(type === 'measure' ? 'measure' : type)}${SUBMIT[type]}</button>`,
      onMount: (dlg, f) => {
        form = f;
        compute(false);
        computeDv();
        const update = KN.ui.debounce(() => { compute(false); computeDv(); }, 120);
        form.addEventListener('input', update);
        form.addEventListener('change', (e) => {
          if (e.target.name === 'mode') {
            lastMode = e.target.value;
            E('value').value = '';
            E('value').focus();
          }
          update();
        });
        form.addEventListener('click', (e) => {
          const b = e.target.closest('[data-act="use-dv"]');
          if (!b) return;
          E('qty').value = String(+(+b.dataset.kg).toFixed(1)).replace('.', ',');
          E('unit').value = 'kg';
          compute(false);
        });
        // Đã chọn sẵn bồn → con trỏ vào ô cần nhập (hộp thoại đặt con trỏ vào phần tử [autofocus] sau onMount)
        if (preset) {
          const target = type !== 'measure' ? E('qty') : useSheet(store.tank(preset)) ? E('xlH') : E('value');
          target.setAttribute('autofocus', '');
        }
      },
      onSubmit: async (f, dlg) => {
        const r = compute(true);
        if (!r) {
          const bad = form.querySelector('[aria-invalid="true"]');
          if (bad) bad.focus();
          return;
        }
        if (r.chk.errors.length) { toast('critical', r.chk.errors[0]); return; }
        if (r.chk.warnings.length) {
          const go = await confirmBox({
            title: 'Kiểm tra lại trước khi lưu',
            message: html`${r.chk.warnings.map((w) => html`<p>${w}</p>`)}<p>Bạn vẫn muốn lưu?</p>`,
            confirmText: 'Vẫn lưu',
            tone: 'warning',
          });
          if (!go) return;
        }
        try {
          if (r.tank) await store.addMeasure(r.tx, r.tank);
          else await store.addTx(r.tx);
        } catch (e) {
          toast('critical', e.message);
          return;
        }
        rememberOperator(r.tx.operator);
        const t = store.tank(r.tx.tankId);
        const msg = {
          refill: `Đã lưu phiếu nạp ${fmt.kg(r.tx.qtyKg)} vào bồn ${t.code}.`,
          usage: `Đã xuất ${fmt.kg(r.tx.qtyKg)} từ bồn ${t.code}.`,
          measure: r.tx.input && r.tx.input.mode === 'sheet'
            ? `Đã lưu kết quả đo bồn ${t.code}: ${fmt.fixed(r.tx.measuredKg / 1000, 2)} tấn (${fmt.kg(r.tx.measuredKg)})${r.tank ? ' và cập nhật thể tích, đường kính bồn' : ''}.`
            : `Đã lưu kết quả đo bồn ${t.code}: ${fmt.kg(r.tx.measuredKg)}.`,
          adjust: `Đã điều chỉnh bồn ${t.code}: ${fmt.signed(r.tx.qtyKg, 'kg')}.`,
        }[type];
        toast('good', msg);
        dlg.close();
      },
    });
  }

  /* ------------------------------------------------------------------ *
   *  Bồn
   * ------------------------------------------------------------------ */
  const modelOptions = (selected, none) => html`<option value="">${none}</option>${Object.entries(C.TANK_MODELS).map(([k, v]) => html`<option value="${k}" ${selected === k ? 'selected' : ''}>${v.label}</option>`)}`;

  function openTank(tankId) {
    const store = st();
    const t = tankId ? store.tank(tankId) : null;
    const g = t ? { ...store.TANK_DEFAULTS, ...t } : { ...store.TANK_DEFAULTS, code: '' };
    const models = C.tankModels(g);
    const txCount = t ? store.txOfTank(t.id).length : 0;
    const body = html`
      <h3 class="form-section">Thông tin chung</h3>
      <div class="form-grid">
        <div class="field">
          <label for="t-code">Mã bồn <span class="req" aria-hidden="true">*</span></label>
          <input id="t-code" name="code" value="${g.code}" maxlength="20" required>
          <div class="field-error" data-err="code"></div>
        </div>
        <div class="field"><label for="t-name">Tên bồn</label><input id="t-name" name="name" value="${g.name}" maxlength="80" placeholder="VD: Bồn ${g.code || '101'}"></div>
        <div class="field">
          <label for="t-mat">Nguyên liệu đang chứa</label>
          <div class="input-group">
            <select id="t-mat" name="materialId">${materialOptions(g.materialId, { none: true })}</select>
            <button type="button" class="btn" data-act="new-mat" title="Thêm nguyên liệu mới">${icon('plus')}<span class="sr-only">Thêm nguyên liệu mới</span></button>
          </div>
        </div>
        <div class="field"><label for="t-loc">Vị trí / khu vực</label><input id="t-loc" name="location" value="${g.location}" maxlength="80"></div>
      </div>
      <div class="model-row">
        <div class="field">
          <label for="t-model1">Loại bồn</label>
          <select id="t-model1" name="model1">${modelOptions(models[0], 'Chưa chọn (vẽ theo kích thước)')}</select>
          <div class="help">Hình bồn trên màn hình giám sát. Thể tích vẫn tính theo kích thước bên dưới.</div>
        </div>
        <div class="field">
          <label for="t-model2">Bồn thứ hai (nếu mã này gồm 2 bồn)</label>
          <select id="t-model2" name="model2" ${models[0] ? '' : 'disabled'}>${modelOptions(models[1], 'Không có')}</select>
        </div>
        <div class="model-prev" data-slot="model-prev"></div>
      </div>
      <div class="field"><label for="t-note">Ghi chú</label><input id="t-note" name="note" value="${g.note}" maxlength="300"></div>

      <h3 class="form-section">Hình dạng & kích thước bên trong (mm)</h3>
      <div class="geo-layout">
        <div data-geo>${geoFields(g)}</div>
        <div data-slot="geo-prev"></div>
      </div>

      <h3 class="form-section">Ngưỡng cảnh báo & vận hành</h3>
      <div class="form-grid three" data-geo>
        ${numField('t', 'maxFillPct', 'Mức nạp tối đa an toàn (%)', g.maxFillPct, 'Không nạp quá mức này (chừa khoảng giãn nở). Thường 90–95%.')}
        ${numField('t', 'lowPct', 'Ngưỡng thấp (%)', g.lowPct, 'Cảnh báo "Mức thấp".')}
        ${numField('t', 'critPct', 'Ngưỡng rất thấp (%)', g.critPct, 'Cảnh báo khẩn "Rất thấp".')}
        ${numField('t', 'deadVolumeL', 'Thể tích chết (L)', g.deadVolumeL, 'Phần dưới cửa xả, không bơm ra được — không tính vào số ngày còn dùng.')}
        ${numField('t', 'refHeightMm', 'Chiều cao điểm đo tham chiếu (mm)', g.refHeightMm || '', 'Dùng khi đo khoảng trống từ miệng bồn. Để trống = chiều cao bồn.')}
      </div>
      ${t && txCount ? html`<div class="callout tone-info">${icon('info')}<div>Bồn đã có ${fmt.n(txCount, 0)} giao dịch. Đổi kích thước không làm thay đổi tồn (kg) đã ghi, chỉ thay đổi cách quy đổi chiều cao ↔ thể tích.</div></div>` : ''}`;

    let form;
    const refresh = () => {
      const g2 = readGeo(form);
      const dens = store.material(form.elements.materialId.value)?.density;
      const ex = { maxFillPct: C.parseNumber(form.elements.maxFillPct.value) || 95, lowPct: C.parseNumber(form.elements.lowPct.value) || 0, critPct: C.parseNumber(form.elements.critPct.value) || 0 };
      form.querySelector('[data-slot="geo-prev"]').innerHTML = geoPreview(g2, dens, ex);
      const ts = form.querySelector('[data-slot="table-status"]');
      if (ts && g2.shape === 'table') {
        ts.textContent = `Đã đọc ${g2.table.length} dòng` + (g2._bad && g2._bad.length ? ` · bỏ qua dòng lỗi: ${g2._bad.slice(0, 8).join(', ')}` : '');
      }
    };
    modal({
      title: t ? `Cấu hình bồn ${t.code}` : 'Thêm bồn mới',
      size: 'xl',
      body,
      footer: html`
        ${t ? html`<button type="button" class="btn btn-danger-ghost" data-act="delete" style="margin-right:auto">${icon('trash')}Xóa bồn</button>` : ''}
        <button type="button" class="btn" data-close>Hủy</button>
        <button type="submit" class="btn btn-primary">Lưu cấu hình</button>`,
      onMount: (dlg, f) => {
        form = f;
        bindGeo(form, KN.ui.debounce(refresh, 120));
        form.elements.materialId.addEventListener('change', refresh);
        refresh();
        // Loại bồn: chưa chọn bồn thứ nhất thì không chọn được bồn thứ hai; hình nhỏ xem trước bên cạnh
        const drawModel = () => {
          const E = form.elements;
          E.model2.disabled = !E.model1.value;
          if (!E.model1.value) E.model2.value = '';
          const ms = [E.model1.value, E.model2.value].filter(Boolean);
          form.querySelector('[data-slot="model-prev"]').innerHTML = ms.length
            ? KN.charts.tankSvg({ tank: { code: E.code.value.trim(), models: ms }, hasData: false, status: 'nodata' }, { w: 72, h: 72 })
            : '';
        };
        form.elements.model1.addEventListener('change', drawModel);
        form.elements.model2.addEventListener('change', drawModel);
        drawModel();
        form.addEventListener('click', async (e) => {
          if (e.target.closest('[data-act="new-mat"]')) {
            openMaterial(null, (m) => {
              form.elements.materialId.innerHTML = materialOptions(m.id, { none: true });
              refresh();
            });
          }
          if (e.target.closest('[data-act="delete"]')) {
            const ok = await confirmBox({
              title: `Xóa bồn ${t.code}?`,
              message: html`Bồn và <strong>${fmt.n(txCount, 0)} giao dịch</strong> liên quan sẽ bị xóa vĩnh viễn. Nên xuất sao lưu trước khi xóa.`,
              confirmText: 'Xóa bồn',
              danger: true,
            });
            if (!ok) return;
            await store.deleteTank(t.id);
            toast('good', `Đã xóa bồn ${t.code}.`);
            dlg.close();
            if (location.hash.startsWith('#/tank/')) location.hash = '#/tanks';
          }
        });
      },
      onSubmit: async (f, dlg) => {
        const g2 = readGeo(form);
        delete g2._bad;
        const E = form.elements;
        const input = {
          ...(t || {}),
          ...g2,
          code: E.code.value.trim(),
          name: E.name.value.trim(),
          materialId: E.materialId.value,
          location: E.location.value.trim(),
          note: E.note.value.trim(),
          maxFillPct: C.parseNumber(E.maxFillPct.value),
          lowPct: C.parseNumber(E.lowPct.value),
          critPct: C.parseNumber(E.critPct.value),
          deadVolumeL: Math.max(0, C.parseNumber(E.deadVolumeL.value) || 0),
          refHeightMm: Math.max(0, C.parseNumber(E.refHeightMm.value) || 0),
          models: [E.model1.value, E.model1.value ? E.model2.value : ''].filter(Boolean),
        };
        const errEl = form.querySelector('[data-err="code"]');
        errEl.textContent = '';
        try {
          const saved = await store.saveTank(input);
          toast('good', t ? `Đã lưu cấu hình bồn ${saved.code}.` : `Đã thêm bồn ${saved.code}.`);
          dlg.close();
        } catch (e) {
          if (/Mã bồn/.test(e.message)) { errEl.textContent = e.message; E.code.focus(); }
          else toast('critical', e.message);
        }
      },
    });
  }

  /* ------------------------------------------------------------------ *
   *  Nguyên liệu
   * ------------------------------------------------------------------ */
  function openMaterial(id, onSaved) {
    const store = st();
    const m = id ? store.material(id) : null;
    const v = m || { code: '', name: '', density: 1, leadTimeDays: 3, safetyDays: 2, note: '' };
    const usedBy = m ? store.tanks().filter((t) => t.materialId === m.id) : [];
    const body = html`
      <div class="form-grid">
        <div class="field"><label for="m-code">Mã nguyên liệu <span class="req" aria-hidden="true">*</span></label><input id="m-code" name="code" value="${v.code}" maxlength="30" required></div>
        <div class="field"><label for="m-name">Tên nguyên liệu <span class="req" aria-hidden="true">*</span></label><input id="m-name" name="name" value="${v.name}" maxlength="120" required></div>
        <div class="field">
          <label for="m-den">Khối lượng riêng (kg/L) <span class="req" aria-hidden="true">*</span></label>
          <input id="m-den" name="density" type="text" inputmode="decimal" value="${fnum(v.density)}" required>
          <div class="help">Theo TDS/CoA của nhà cung cấp, ở nhiệt độ làm việc. Nước ≈ 1,000; dung môi ≈ 0,8–0,95.</div>
        </div>
        <div class="field"></div>
        <div class="field">
          <label for="m-lead">Thời gian chờ hàng (ngày)</label>
          <input id="m-lead" name="leadTimeDays" type="text" inputmode="decimal" value="${fnum(v.leadTimeDays)}">
          <div class="help">Từ lúc đặt/yêu cầu nạp tới lúc hàng vào bồn.</div>
        </div>
        <div class="field">
          <label for="m-safe">Dự phòng an toàn (ngày)</label>
          <input id="m-safe" name="safetyDays" type="text" inputmode="decimal" value="${fnum(v.safetyDays)}">
          <div class="help">Điểm cần nạp = TB tiêu thụ/ngày × (chờ hàng + dự phòng).</div>
        </div>
      </div>
      <div class="field"><label for="m-note">Ghi chú</label><input id="m-note" name="note" value="${v.note || ''}" maxlength="300"></div>
      ${usedBy.length ? html`<p class="muted">Đang chứa trong: ${usedBy.map((t) => t.code).join(', ')}. Đổi khối lượng riêng sẽ đổi cách quy đổi kg ↔ L của các bồn này.</p>` : ''}`;
    modal({
      title: m ? `Nguyên liệu ${m.code}` : 'Thêm nguyên liệu',
      size: 'md',
      body,
      footer: html`
        ${m ? html`<button type="button" class="btn btn-danger-ghost" data-act="delete" style="margin-right:auto">${icon('trash')}Xóa</button>` : ''}
        <button type="button" class="btn" data-close>Hủy</button>
        <button type="submit" class="btn btn-primary">Lưu</button>`,
      onMount: (dlg, form) => {
        form.addEventListener('click', async (e) => {
          if (!e.target.closest('[data-act="delete"]')) return;
          const ok = await confirmBox({ title: `Xóa nguyên liệu ${m.code}?`, message: 'Các giao dịch cũ vẫn giữ tên nguyên liệu đã ghi.', confirmText: 'Xóa', danger: true });
          if (!ok) return;
          try {
            await store.deleteMaterial(m.id);
            toast('good', 'Đã xóa nguyên liệu.');
            dlg.close();
          } catch (err) {
            toast('critical', err.message);
          }
        });
      },
      onSubmit: async (form, dlg) => {
        const E = form.elements;
        try {
          const saved = await store.saveMaterial({
            ...(m || {}),
            code: E.code.value,
            name: E.name.value,
            density: C.parseNumber(E.density.value),
            leadTimeDays: C.parseNumber(E.leadTimeDays.value) || 0,
            safetyDays: C.parseNumber(E.safetyDays.value) || 0,
            note: E.note.value.trim(),
          });
          toast('good', `Đã lưu nguyên liệu ${saved.code}.`);
          dlg.close();
          if (onSaved) onSaved(saved);
        } catch (e) {
          toast('critical', e.message);
        }
      },
    });
  }

  /* ------------------------------------------------------------------ *
   *  Barem của bồn
   * ------------------------------------------------------------------ */
  function baremRows(geo, step, dens) {
    return C.barem(geo, step).map((r) => [r.h, r.v, r.pct, r.perMm, r.v * dens]);
  }
  function exportBarem(title, geo, step, dens, filename) {
    KN.ui.exportXlsx(filename, [{
      name: 'Barem',
      title,
      note: `Dung tích ${fmt.L(geo.capacityL)} · bước ${step} mm · KLR ${fmt.n(dens, 3)} kg/L · lập ngày ${fmt.dt(Date.now())}`,
      columns: [
        { header: 'Chiều cao (mm)', type: 'number', decimals: 0, width: 14 },
        { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 14 },
        { header: '% dung tích', type: 'number', decimals: 1, width: 12 },
        { header: 'L / mm tại mức', type: 'number', decimals: 3, width: 15 },
        { header: 'Khối lượng (kg)', type: 'number', decimals: 1, width: 16 },
      ],
      rows: baremRows(geo, step, dens),
    }]);
  }
  function openBarem(tankId) {
    const store = st();
    const t = store.tank(tankId);
    const geo = store.geoOf(t);
    const dens = store.densityOf(t);
    if (!geo.valid) { toast('warning', 'Bồn chưa có kích thước hợp lệ.'); return; }
    let step = geo.maxH > 2500 ? 50 : 20;
    const table = () => html`
      <div class="table-wrap tall">
        <table class="data">
          <thead><tr><th class="num">Chiều cao (mm)</th><th class="num">Thể tích (L)</th><th class="num">% dung tích</th><th class="num">L / mm</th><th class="num">Khối lượng (kg)</th></tr></thead>
          <tbody>${baremRows(geo, step, dens).map((r) => html`<tr><td class="num">${fmt.n(r[0], 0)}</td><td class="num">${fmt.n(r[1], 1)}</td><td class="num">${fmt.n(r[2], 1)}</td><td class="num">${fmt.n(r[3], 3)}</td><td class="num">${fmt.n(r[4], 1)}</td></tr>`)}</tbody>
        </table>
      </div>`;
    modal({
      title: `Barem bồn ${t.code} — chiều cao → thể tích`,
      size: 'lg',
      body: html`
        <div class="toolbar">
          <div class="field field-inline"><label for="b-step">Bước</label>
            <select id="b-step">${[1, 5, 10, 20, 50, 100].map((s) => html`<option value="${s}" ${s === step ? 'selected' : ''}>${s} mm</option>`)}</select></div>
          <span class="muted">${t.shape === 'table' ? 'Nội suy tuyến tính từ barem đã nhập.' : 'Tính theo công thức hình học của bồn.'} Dung tích ${fmt.L(geo.capacityL)}.</span>
        </div>
        <div data-slot="tbl">${table()}</div>`,
      footer: html`<button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button><button type="button" class="btn btn-primary" data-close>Đóng</button>`,
      onMount: (dlg, form) => {
        form.querySelector('#b-step').addEventListener('change', (e) => {
          step = +e.target.value;
          form.querySelector('[data-slot="tbl"]').innerHTML = table();
        });
        form.querySelector('[data-act="xlsx"]').addEventListener('click', () =>
          exportBarem(`BAREM BỒN ${t.code} — ${t.name}`, geo, step, dens, `Barem_${t.code}_${KN.ui.stamp()}.xlsx`)
        );
      },
    });
  }

  KN.forms = { openTx, openTank, openMaterial, openBarem, geoFields, readGeo, syncGeo, bindGeo, geoPreview, exportBarem, baremRows, fnum };
})();
