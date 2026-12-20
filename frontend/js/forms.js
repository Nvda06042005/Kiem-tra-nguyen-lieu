/*
 * KovaNano — Các form nhập liệu (hộp thoại): giao dịch nạp/xuất/đo/điều chỉnh, bồn, barem.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, modal, toast, confirmBox, toInputDT, fromInputDT, readNum, tankOptions, tankName } = KN.ui;
  const st = () => KN.store;

  /** Số → chuỗi hiện trong ô nhập (dấu phẩy thập phân); rỗng nếu không phải số. */
  const fnum = (v) => (v == null || v === '' || !Number.isFinite(+v) ? '' : String(+v).replace('.', ','));
  /** Barem [[mm, L], …] → văn bản 2 cột cách nhau bằng Tab (dán được vào / từ Excel). */
  function tableToText(rows) {
    return (rows || []).map((r) => `${fnum(r[0])}\t${fnum(r[1])}`).join('\n');
  }

  /* ------------------------------------------------------------------ *
   *  Ngưỡng cảnh báo (nút gạt) — dùng chung cho phiếu Đo mức, form bồn và hộp thoại "Cảnh báo bồn".
   *  Bật: báo "Dưới ngưỡng" khi tồn còn dưới số kg đã đặt (không bắt buộc) và luôn báo "Gần hết" khi bồn còn
   *  từ 5% thể tích trở xuống. Tắt: không báo hai mức này (vẫn báo "Hết" và "Vượt mức nạp").
   *  Ngưỡng chỉ nhập theo kg; ngay dưới ô tự hiện số kg đó bằng bao nhiêu % thể tích bồn (alertHint).
   *  Lưu trong bồn: tank.alert = { on, kg, unit: 'kg' } (ngưỡng cũ đặt theo tấn — unit 't' — nay cũng hiện theo kg).
   * ------------------------------------------------------------------ */
  const alertNorm = (a) => (a && typeof a === 'object'
    ? { on: a.on === true, kg: +a.kg > 0 ? Math.round(+a.kg * 1000) / 1000 : null, unit: 'kg' }
    : { on: false, kg: null, unit: 'kg' });
  const alertSame = (a, b) => {
    const x = alertNorm(a), y = alertNorm(b);
    return x.on === y.on && x.kg === y.kg;
  };
  const alertShown = (v) => (v.kg == null ? '' : fnum(v.kg));

  function alertFields(a, idp) {
    const v = alertNorm(a);
    return html`
      <div class="alert-box" data-slot="alert">
        <label class="switch">
          <input type="checkbox" role="switch" name="alertOn" ${v.on ? 'checked' : ''}>
          <span class="switch-track" aria-hidden="true"></span>
          <span>Đặt ngưỡng cảnh báo</span>
          <span class="switch-state" aria-hidden="true" data-slot="al-state">${v.on ? 'Đang bật' : 'Đang tắt'}</span>
        </label>
        <div class="alert-body" data-slot="al-body" ${v.on ? '' : 'hidden'}>
          <div class="field">
            <label for="${idp}-al-kg">Báo khi tồn trong bồn còn dưới</label>
            <div class="input-group">
              <input id="${idp}-al-kg" name="alertKg" type="text" inputmode="decimal" autocomplete="off" value="${alertShown(v)}" placeholder="Để trống nếu không cần" aria-describedby="${idp}-al-unit ${idp}-al-hint ${idp}-al-err">
              <span class="input-unit" id="${idp}-al-unit">kg</span>
            </div>
            <div class="al-hint" id="${idp}-al-hint" data-slot="al-hint" aria-live="polite"></div>
            <div class="field-error" id="${idp}-al-err" data-err="alertKg"></div>
          </div>
          <p class="alert-note">${icon('alert')}<span data-slot="al-near">Bồn còn từ <strong>${C.NEAR_EMPTY_PCT}%</strong> thể tích trở xuống thì luôn báo <strong>Gần hết</strong>.</span></p>
        </div>
      </div>`;
  }
  /** Đổi ô ngưỡng theo bồn khác (phiếu Đo mức: đổi bồn đang chọn). */
  function setAlertFields(form, a) {
    const v = alertNorm(a);
    form.elements.alertOn.checked = v.on;
    form.elements.alertKg.value = alertShown(v);
    syncAlert(form);
  }
  /**
   * Dòng ngay dưới ô ngưỡng: số kg đã nhập bằng bao nhiêu % thể tích bồn; dòng "Gần hết" kèm số kg của mức 5%.
   * ctx: { capL: dung tích bồn (L, 0 = chưa có kích thước), density: tỉ trọng (kg/L), code: mã bồn }.
   */
  function alertHint(form, ctx) {
    const hint = form.querySelector('[data-slot="al-hint"]');
    if (!hint) return;
    const capKg = ctx && ctx.capL > 0 ? ctx.capL * (ctx.density > 0 ? ctx.density : 1) : 0;
    const tank = ctx && ctx.code ? `bồn ${ctx.code}` : 'bồn';
    form.querySelector('[data-slot="al-near"]').innerHTML = String(html`Bồn còn từ <strong>${C.NEAR_EMPTY_PCT}%</strong> thể tích${
      capKg ? ` (≈ ${fmt.kg((capKg * C.NEAR_EMPTY_PCT) / 100, 0)})` : ''} trở xuống thì luôn báo <strong>Gần hết</strong>.`);
    const text = form.elements.alertKg.value.trim();
    const kg = text ? C.parseNumber(text) : NaN;
    let out = '', warn = false;
    if (!text || !(kg > 0)) {
      if (!text && capKg) out = html`<span class="muted">Nhập số kg — sẽ hiện bằng bao nhiêu % thể tích ${tank} (bồn đầy ≈ ${fmt.kg(capKg, 0)}).</span>`;
    } else if (!capKg) {
      out = html`<span class="muted">Chưa tính được % — ${tank} chưa có kích thước (thể tích V).</span>`;
    } else {
      const p = (kg / capKg) * 100;
      const pt = fmt.pct(p, p < 10 ? 1 : 0);
      warn = p >= 100 || p <= C.NEAR_EMPTY_PCT;
      out = html`→ bằng <strong>${pt}</strong> thể tích ${tank} <span class="muted">(bồn đầy ≈ ${fmt.kg(capKg, 0)})</span>${
        p >= 100 ? html`. Lớn hơn cả bồn đầy — bồn sẽ luôn báo “Dưới ngưỡng”.`
        : p <= C.NEAR_EMPTY_PCT ? html`. Thấp hơn mức Gần hết ${C.NEAR_EMPTY_PCT}% — bồn sẽ báo “Gần hết” trước.` : ''}`;
    }
    hint.classList.toggle('is-warn', warn);
    hint.innerHTML = String(out);
  }
  function syncAlert(form) {
    const on = form.elements.alertOn.checked;
    form.querySelector('[data-slot="al-body"]').hidden = !on;
    form.querySelector('[data-slot="al-state"]').textContent = on ? 'Đang bật' : 'Đang tắt';
  }
  /** Đọc ngưỡng từ form → { value: { on, kg, unit } } hoặc { error }. Nút gạt tắt thì bỏ qua lỗi ô số (giữ số cũ nếu hợp lệ). */
  function readAlert(form) {
    const E = form.elements;
    const on = E.alertOn.checked;
    const unit = 'kg';
    const text = E.alertKg.value.trim();
    if (!text) return { value: { on, kg: null, unit } };
    const n = C.parseNumber(text);
    if (!(Number.isFinite(n) && n > 0)) return on ? { error: 'Nhập số kg lớn hơn 0, hoặc để trống nếu chỉ cần báo gần hết.' } : { value: { on, kg: null, unit } };
    return { value: { on, kg: Math.round(n * 1000) / 1000, unit } };
  }
  /** Sau khi lưu phiếu: bồn chạm ngưỡng cảnh báo hoặc hết → báo ngay. */
  function alertToast(tankId) {
    const m = st().metrics(tankId);
    if (!m || !m.hasData) return;
    const name = `Bồn ${tankName(m.tank)}`;
    if (m.status === 'empty') toast('critical', `${name} đã hết.`, 7000);
    else if (m.status === 'critical') toast('critical', `${name} gần hết: còn ${fmt.pct(m.pct)} thể tích (${fmt.kg(Math.max(0, m.balanceKg), 0)}).`, 7000);
    else if (m.status === 'low') toast('warning', `${name} dưới ngưỡng cảnh báo: còn ${fmt.kg(Math.max(0, m.balanceKg), 0)} — ${KN.ui.alertText(m.alert, m).toLowerCase()}.`, 7000);
  }

  /* ------------------------------------------------------------------ *
   *  Giao dịch: nạp / xuất dùng / đo mức / điều chỉnh
   * ------------------------------------------------------------------ */
  const TITLES = { refill: 'Nạp nguyên liệu vào bồn', usage: 'Xuất nguyên liệu cho sản xuất', measure: 'Đo mức bồn', adjust: 'Điều chỉnh tồn bồn' };
  const SUBMIT = { refill: 'Lưu phiếu nạp', usage: 'Lưu phiếu xuất', measure: 'Lưu kết quả đo', adjust: 'Lưu điều chỉnh' };
  const MODES = [
    ['height', 'Chiều cao chất lỏng', 'mm'],
    ['ullage', 'Khoảng trống', 'mm'],
    ['volume', 'Thể tích', 'L'],
    ['mass', 'Khối lượng', 'kg'],
  ];
  let lastMode = 'height';
  const CONV_HELP = 'Nhập theo kg, tấn hoặc lít — lít quy đổi theo tỉ trọng của bồn (lấy ở lần đo mức gần nhất).';
  const tons = (kg) => `${fmt.n(kg / 1000, 2)} tấn`;
  const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  /**
   * Một dòng nhập của bảng đo bồn (giống bảng Excel của xưởng); green = ô xanh nhập số đo. Cột thứ hai (tên ô thêm số 2,
   * thuộc tính data-two) chỉ hiện với mã gồm 2 bồn; shared: ô dùng chung cho cả hai bồn (tỉ trọng).
   */
  const xlCell = (name, attr) => html`<td class="xl-num"${attr}><input id="xl-${name}" name="${name}" type="text" inputmode="decimal" autocomplete="off" aria-required="true" aria-describedby="xl-${name}-err">
        <div class="field-error" id="xl-${name}-err" data-err="${name}"></div></td>`;
  const xlRow = (name, label, unit, green, shared) => html`
    <tr class="${green ? 'xl-in' : ''}">
      <th scope="row"><label for="xl-${name}">${label}</label></th>
      ${xlCell(name, shared ? html` data-span` : '')}${shared ? '' : xlCell(name + '2', html` data-two hidden`)}
      <td>${unit}</td>
    </tr>`;
  const xlOut = (slotName, live) => html`<td class="xl-num"><output data-slot="${slotName}"${live ? html` aria-live="polite"` : ''}>—</output></td>
      <td class="xl-num" data-two hidden><output data-slot="${slotName}2">—</output></td>`;
  /** Đầu cột của một bồn trong mã gồm 2 bồn (phiếu Đo mức): nút gạt chọn bồn đang dùng + tên bồn. */
  const xlUse = (p, name) => html`<label class="switch xl-use"><input type="checkbox" role="switch" name="${name}" ${p.on ? 'checked' : ''} aria-label="Sử dụng bồn ${p.name}">
      <span class="use-track" aria-hidden="true">${KN.ui.useKnob()}</span><span>${p.name}</span></label>`;

  /**
   * Phiếu giao dịch không có ô số lô, nhà cung cấp, số chứng từ, người thực hiện (tên người làm), số mẻ / lệnh sản xuất,
   * sản phẩm, lý do điều chỉnh, ghi chú — bỏ theo yêu cầu của xưởng; phiếu Xuất dùng chỉ ghi khối lượng, phiếu Điều chỉnh
   * chỉ ghi lượng tăng / giảm. Giao dịch cũ đã có các thông tin này vẫn giữ nguyên trong cơ sở dữ liệu (số lô, nhà cung
   * cấp, chứng từ, số mẻ, sản phẩm, lý do, ghi chú vẫn hiện ở cột "Chi tiết").
   */
  function openTx(type, tankId) {
    const store = st();
    if (!store.tanks().some((t) => store.geoOf(t).valid)) {
      toast('warning', 'Chưa có bồn nào được cấu hình kích thước hợp lệ.');
      return;
    }
    const preset = tankId && store.tank(tankId) && store.geoOf(store.tank(tankId)).valid ? tankId : '';
    const qtyLabel = { refill: 'Lượng nạp', usage: 'Khối lượng', adjust: 'Lượng điều chỉnh' }[type];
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
      ${type === 'refill' ? html`<div data-slot="room" aria-live="polite"></div>` : ''}
      ${type === 'measure'
        ? html`
          <div class="xl-wrap" data-slot="sheet">
            <table class="xl-sheet">
              <caption>KHỐI LƯỢNG TRONG BỒN <span data-slot="xl-code">—</span></caption>
              <thead><tr><th scope="col">BỒN <span data-slot="xl-code2"></span></th><th scope="col" data-slot="xl-h1">GIÁ TRỊ</th><th scope="col" data-slot="xl-h2" data-two hidden></th><th scope="col">ĐƠN VỊ</th></tr></thead>
              <tbody>
                ${xlRow('xlV', 'THỂ TÍCH BỒN (V)', 'm³')}
                ${xlRow('xlD', 'ĐƯỜNG KÍNH BỒN', 'm')}
                <tr><th scope="row">BÁN KÍNH BỒN</th>${xlOut('xl-r')}<td>m</td></tr>
                ${xlRow('xlH', 'CHIỀU CAO PHẦN ĐO ĐƯỢC', 'cm', true)}
                ${xlRow('xlDen', 'TỈ TRỌNG CẦN TÍNH', 'g/cm³', true, true)}
                <tr class="xl-out"><th scope="row">KHỐI LƯỢNG TRONG BỒN</th>${xlOut('xl-m', true)}<td>tấn</td></tr>
                <tr class="xl-out" data-two hidden><th scope="row">TỔNG CỦA MÃ <span data-slot="xl-code3"></span></th><td class="xl-num" colspan="2"><output data-slot="xl-sum" aria-live="polite">—</output></td><td>tấn</td></tr>
              </tbody>
            </table>
            <div class="field-error" data-err="xlOn" role="alert"></div>
            <div class="xl-formula" data-slot="xl-formula"></div>
            <p class="help">Ô xanh: nhập số đo. Chiều cao phần đo được: đo từ miệng bồn xuống bề mặt trong bồn (phần trống), đơn vị cm.
              Thể tích và đường kính lấy theo cấu hình bồn — sửa trực tiếp trong bảng nếu chưa đúng.
              <span data-two hidden>Mã này gồm 2 bồn: gạt nút ở đầu cột để chọn bồn đang dùng; bồn tắt thì không đo và không tính vào tồn.</span></p>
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
          ${type === 'adjust' ? html`
            <fieldset class="seg-field dir-field" aria-describedby="tx-dir-help">
              <legend>Tồn trong bồn cần <span class="req" aria-hidden="true">*</span></legend>
              <div class="dir-pick">
                <label class="dir-opt"><input type="radio" name="dir" value="up" required><span>${icon('plus')}Tăng tồn (+)</span></label>
                <label class="dir-opt"><input type="radio" name="dir" value="down"><span>${icon('minus')}Giảm tồn (−)</span></label>
              </div>
              <div class="help" id="tx-dir-help">Chọn <strong>Tăng</strong> khi trong bồn thực tế nhiều hơn số trên phần mềm, <strong>Giảm</strong> khi ít hơn.</div>
              <div class="field-error" data-err="dir"></div>
            </fieldset>` : ''}
          <div class="field">
            <label for="tx-qty"><span data-slot="qty-label">${qtyLabel}</span> <span class="req" aria-hidden="true">*</span></label>
            <div class="input-group">
              <input id="tx-qty" name="qty" type="text" inputmode="decimal" required autocomplete="off" placeholder="0">
              <select name="unit" aria-label="Đơn vị"><option value="kg">kg</option><option value="t">tấn</option><option value="L">L</option></select>
            </div>
            <div class="help" data-slot="conv">${CONV_HELP}</div>
            <div class="field-error" data-err="qty"></div>
          </div>`}
      <div data-slot="preview" aria-live="polite"></div>
      ${type === 'measure' ? alertFields(null, 'tx') : ''}`;

    let form;
    const E = (name) => form.elements[name];
    const slot = (n) => form.querySelector(`[data-slot="${n}"]`);
    const setErr = (name, msg) => {
      const el = form.querySelector(`[data-err="${name}"]`);
      if (el) el.textContent = msg || '';
      const input = E(name);
      if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      else if (input && input.length) [...input].forEach((r) => r.setAttribute('aria-invalid', msg ? 'true' : 'false'));
    };
    /** Phiếu Điều chỉnh: hướng đang chọn — 1 tăng, −1 giảm, 0 chưa chọn. */
    const dirSign = () => {
      const d = form.querySelector('[name="dir"]:checked');
      return d ? (d.value === 'down' ? -1 : 1) : 0;
    };
    /** Gõ dấu "−" / "+" trước số ở phiếu Điều chỉnh → tự chọn Giảm / Tăng và bỏ dấu (ô số lượng luôn là số dương). */
    function takeSign() {
      if (type !== 'adjust') return;
      const el = E('qty');
      const m = /^\s*([-−+])\s*/.exec(el.value);
      if (!m) return;
      el.value = el.value.slice(m[0].length);
      const r = form.querySelector(`[name="dir"][value="${m[1] === '+' ? 'up' : 'down'}"]`);
      if (r) r.checked = true;
    }

    /** Bồn trụ đứng đo theo bảng (công thức Excel của xưởng); hình dạng khác nhập theo các cách cũ. */
    const useSheet = (t) => !t || t.shape === 'vcyl';
    let sheetFor = null; // bồn (và loại các bồn trong mã) đã điền sẵn thể tích, đường kính, tỉ trọng vào bảng
    const sheetKey = (t) => [t.id, ...C.tankParts(t).map((p) => p.key)].join('|');
    let alertFor = null; // id bồn đã điền ngưỡng cảnh báo

    /**
     * Các cột của bảng đo: mã một bồn → một cột (p = null); mã gồm 2 bồn → mỗi bồn một cột. s: hậu tố tên ô của cột (xlV, xlV2…);
     * on: bồn đang bật ở đầu cột — bồn tắt thì không đo và không tính vào tồn.
     */
    const sheetCols = (t) => {
      const parts = C.tankParts(t);
      return parts.length ? parts.map((p, i) => ({ p, s: i ? '2' : '', on: E(i ? 'xlOn2' : 'xlOn').checked })) : [{ p: null, s: '', on: true }];
    };

    function showSheet(t) {
      const on = useSheet(t);
      slot('sheet').hidden = !on;
      slot('modes').hidden = on;
      const code = t ? t.code : '—';
      slot('xl-code').textContent = code;
      slot('xl-code2').textContent = t ? t.code : '';
      slot('xl-code3').textContent = t ? t.code : '';
      if (on && t && sheetKey(t) !== sheetFor) prefillSheet(t, store.geoOf(t));
      return on;
    }

    /**
     * Điền sẵn V, đường kính theo cấu hình bồn; tỉ trọng theo lần đo bảng gần nhất của bồn. Mã gồm 2 bồn: V, đường kính riêng
     * từng bồn (chưa nhập lần nào thì V theo loại bồn, đường kính để trống cho người đo nhập), nút gạt theo bồn đang dùng.
     */
    function prefillSheet(t, geo) {
      sheetFor = sheetKey(t);
      const parts = C.tankParts(t);
      const two = parts.length > 1;
      slot('sheet').querySelectorAll('[data-two]').forEach((el) => { el.hidden = !two; });
      slot('sheet').querySelector('.xl-sheet').classList.toggle('is-two', two);
      slot('sheet').querySelector('[data-span]').colSpan = two ? 2 : 1;
      slot('xl-h1').innerHTML = two ? xlUse(parts[0], 'xlOn') : 'GIÁ TRỊ';
      slot('xl-h2').innerHTML = two ? xlUse(parts[1], 'xlOn2') : '';
      const last = store.txOfTank(t.id).filter((x) => x.type === 'measure' && x.input && x.input.mode === 'sheet' && x.density > 0).pop();
      E('xlDen').value = fnum(last ? last.density : '');
      const fill = (s, capL, D, name) => {
        E('xlV' + s).value = capL > 0 ? fnum(round(capL / 1000, 3)) : '';
        E('xlD' + s).value = D > 0 ? fnum(round(D / 1000, 4)) : '';
        [['xlV', 'Thể tích'], ['xlD', 'Đường kính'], ['xlH', 'Chiều cao phần đo được của']].forEach(([n, label]) => {
          E(n + s).disabled = false;
          if (name) E(n + s).setAttribute('aria-label', `${label} bồn ${name}`);
          else E(n + s).removeAttribute('aria-label');
        });
      };
      if (two) parts.forEach((p, i) => fill(i ? '2' : '', C.partCapL(p), p.D, p.name));
      else fill('', geo.valid ? geo.capacityL : 0, t.D);
    }

    /**
     * Bảng đo: =B3*B7-(3.14*B5*B5*(B6/100)*B7) → khối lượng (tấn); trả về phần giao dịch + cấu hình bồn mới (nếu lưu).
     * Mã gồm 2 bồn: mỗi bồn đang bật tính riêng một cột, tồn của mã là tổng.
     */
    function computeSheet(t, geo, final) {
      const cols = sheetCols(t);
      const two = cols.length > 1;
      const used = cols.filter((c) => c.on);
      const d = readNum(E('xlDen'));
      const check = (name, v, good, bad, empty) => {
        const typed = E(name).value.trim() !== '';
        if (Number.isFinite(v) && good(v)) return true;
        if (Number.isFinite(v)) setErr(name, bad);
        else if (final || typed) setErr(name, typed ? 'Nhập số hợp lệ.' : empty);
        return false;
      };
      const tonText = (c) => fmt.fixed(Math.max(0, c.mass.tons), 2);
      let ok = check('xlDen', d, (v) => v > 0 && v < 25, 'Tỉ trọng phải lớn hơn 0 (g/cm³).', 'Nhập tỉ trọng.');
      const denOk = ok;
      for (const c of cols) {
        if (two) ['xlV', 'xlD', 'xlH'].forEach((n) => { E(n + c.s).disabled = !c.on; });
        c.mass = null;
        if (c.on) {
          c.V = readNum(E('xlV' + c.s));
          c.D = readNum(E('xlD' + c.s));
          c.h = readNum(E('xlH' + c.s));
          const good = [
            check('xlV' + c.s, c.V, (v) => v > 0, 'Thể tích bồn phải lớn hơn 0.', 'Nhập thể tích bồn.'),
            check('xlD' + c.s, c.D, (v) => v > 0, 'Đường kính phải lớn hơn 0.', 'Nhập đường kính bồn.'),
            check('xlH' + c.s, c.h, (v) => v >= 0, 'Chiều cao không được âm.', 'Nhập chiều cao phần đo được.'),
          ].every(Boolean);
          const s = good && denOk ? C.sheetMass(c.V, c.D, c.h, d) : null;
          if (s && s.tons < -1e-9) setErr('xlH' + c.s, `Lớn hơn chiều cao bồn — tối đa ${fmt.n(s.maxHcm, 1)} cm.`);
          else c.mass = s;
          if (!c.mass) ok = false;
        }
        slot('xl-r' + c.s).textContent = c.on && c.D > 0 ? fmt.n(c.D / 2, 4) : '—';
        slot('xl-m' + c.s).textContent = c.mass ? tonText(c) : '—';
      }
      if (!used.length) {
        ok = false;
        if (final) setErr('xlOn', 'Gạt bật bồn đang dùng ở đầu cột để ghi kết quả đo.');
      }
      const sum = (fn) => used.reduce((a, c) => a + fn(c), 0);
      const kg = ok ? sum((c) => Math.max(0, c.mass.kg)) : 0;
      const leftM3 = ok ? sum((c) => Math.max(0, c.mass.paintM3)) : 0;
      slot('xl-sum').textContent = ok ? fmt.fixed(kg / 1000, 2) : '—';
      const n4 = (v) => fmt.n(v, 4);
      const calc = (c) => html`= ${n4(c.V)} × ${n4(d)} − (3,14 × ${n4(c.mass.r)} × ${n4(c.mass.r)} × (${n4(c.h)} ÷ 100) × ${n4(d)})
              = <strong>${tonText(c)} tấn</strong>`;
      slot('xl-formula').innerHTML = html`
        <div><span class="muted">Công thức:</span> Khối lượng = V × Tỉ trọng − (3,14 × r × r × (h ÷ 100) × Tỉ trọng)</div>
        ${cols.map((c) => (c.mass ? html`<div class="xl-calc">${two ? html`<span class="muted">Bồn ${c.p.name}</span> ` : ''}${calc(c)}${used.length === 1 ? ` = ${fmt.kg(kg, 1)}` : ''}</div>`
          : !c.on ? html`<div class="muted">Bồn ${c.p.name} không dùng — không đo, không tính vào tồn.</div>` : ''))}
        ${ok && used.length > 1 ? html`<div class="xl-calc"><span class="muted">Tổng</span> = ${used.map(tonText).join(' + ')} = <strong>${fmt.fixed(kg / 1000, 2)} tấn</strong> = ${fmt.kg(kg, 1)}</div>` : ''}
        ${ok ? html`<div class="muted">Thể tích còn trong bồn: ${fmt.n(leftM3, 3)} m³ (${fmt.pct((leftM3 / sum((c) => c.V)) * 100)} thể tích bồn)</div>` : ''}`;

      // Thể tích / đường kính khác cấu hình bồn → hỏi lưu vào cấu hình (mặc định có), ghi cùng kết quả đo
      const capM3 = geo.valid ? geo.capacityL / 1000 : 0;
      const isNew = (c) => (c.p
        ? Math.abs(c.V * 1000 - (c.p.capL || 0)) > 0.5 || Math.abs(c.D * 1000 - (c.p.D || 0)) > 0.05
        : Math.abs(c.V - capM3) > 0.0005 || Math.abs(c.D * 1000 - (+t.D || 0)) > 0.05);
      const fresh = ok ? used.filter(isNew) : [];
      slot('xl-save').hidden = !fresh.length;
      if (fresh.length) {
        const c = fresh[0];
        slot('xl-save-text').innerHTML = two
          ? html`Lưu vào cấu hình bồn <strong>${t.code}</strong>: ${fresh.map((x) => `${x.p.name} thể tích ${fmt.n(x.V, 3)} m³, đường kính ${fmt.n(x.D, 4)} m`).join('; ')} <span class="muted">(lần đo sau tự điền)</span>`
          : html`Lưu thể tích ${fmt.n(c.V, 3)} m³ và đường kính ${fmt.n(c.D, 4)} m vào cấu hình bồn <strong>${t.code}</strong>
          <span class="muted">(đang lưu: ${fmt.n(capM3, 3)} m³ · ${fmt.n((+t.D || 0) / 1000, 4)} m)</span>`;
      }
      if (!ok) return null;
      const save = fresh.length > 0 && E('xlSave').checked;
      let newTank = null;
      const notes = []; // phần thêm vào câu báo sau khi lưu
      if (two) {
        const flipped = cols.some((c) => c.on !== c.p.on);
        if (save || flipped) {
          const next = cols.map((c) => ({ ...c.p, on: c.on, ...(save && c.on ? { capL: round(c.V * 1000, 3), D: round(c.D * 1000, 3) } : {}) }));
          newTank = C.fitParts(t, next) ? C.withParts(t, next) : null;
          if (flipped) notes.push(`đang dùng bồn ${used.map((c) => c.p.name).join(' + ')}`);
        }
      } else if (save) newTank = C.fitVcyl(t, used[0].D * 1000, used[0].V * 1000);
      if (!newTank && (save || notes.length)) {
        setErr('xlV' + used[0].s, 'Thể tích quá nhỏ so với đường kính và kiểu đáy của bồn.');
        return null;
      }
      if (save) notes.unshift('cập nhật thể tích, đường kính bồn');
      const g = newTank ? C.geometry(newTank) : geo;
      const volumeL = leftM3 * 1000;
      const one = used[0];
      // Chiều cao mức ghi kèm kết quả đo — mã gồm 2 bồn: theo kích thước vừa nhập của bồn đang dùng; đo cả hai thì mỗi bồn một mức nên không ghi
      const own = two && used.length === 1 ? C.fitVcyl(t, one.D * 1000, one.V * 1000) : null;
      const heightMm = two ? (own ? C.geometry(own).heightAt(volumeL) : null) : g.valid ? g.heightAt(volumeL) : 0;
      return {
        tank: newTank,
        notes,
        geo: g,
        density: d,
        fields: {
          density: d,
          measuredKg: Math.round(kg * 1000) / 1000,
          volumeL: Math.round(volumeL * 1000) / 1000,
          heightMm,
          input: two
            ? { mode: 'sheet', density: d, parts: used.map((c) => ({ name: c.p.name, V: c.V, D: c.D, hCm: c.h, kg: round(Math.max(0, c.mass.kg), 3) })) }
            : { mode: 'sheet', V: one.V, D: one.D, hCm: one.h, density: d },
        },
      };
    }

    function compute(final) {
      ['tankId', 'ts', 'qty', 'dir', 'value', 'xlV', 'xlD', 'xlH', 'xlV2', 'xlD2', 'xlH2', 'xlOn', 'xlDen', 'alertKg'].forEach((n) => setErr(n, ''));
      takeSign();
      const t = store.tank(E('tankId').value);
      if (type === 'measure') {
        showSheet(t);
        // Ngưỡng cảnh báo theo bồn đang chọn (chưa chọn bồn thì ẩn)
        slot('alert').hidden = !t;
        if (t && t.id !== alertFor) { alertFor = t.id; setAlertFields(form, t.alert); }
      }
      const room = slot('room'); // chỉ phiếu nạp: bồn còn trống bao nhiêu
      if (!t) {
        slot('brief').innerHTML = html`<p class="muted">Chọn bồn để xem tồn hiện tại và mức còn nạp được.</p>`;
        if (room) room.innerHTML = '';
        slot('preview').innerHTML = '';
        if (final) setErr('tankId', 'Hãy chọn bồn.');
        return null;
      }
      const geo = store.geoOf(t);
      const dens = store.densityOf(t);
      const cur = store.metrics(t.id);
      if (type === 'measure') {
        // Ngưỡng cảnh báo: % thể tích theo V và tỉ trọng đang nhập ở bảng đo (chưa nhập → theo cấu hình bồn)
        const sheetOn = useSheet(t);
        const vIn = sheetOn ? sheetCols(t).reduce((a, c) => (c.on ? a + readNum(E('xlV' + c.s)) : a), 0) : NaN;
        const dIn = sheetOn ? readNum(E('xlDen')) : NaN;
        alertHint(form, { capL: vIn > 0 ? vIn * 1000 : geo.valid ? geo.capacityL : 0, density: dIn > 0 && dIn < 25 ? dIn : dens, code: t.code });
      }
      slot('brief').innerHTML = briefHtml(t, geo, dens, cur, !!room);
      if (room) room.innerHTML = roomNote(geo, dens, cur);
      const tsMs = fromInputDT(E('ts').value);
      if (!Number.isFinite(tsMs)) { setErr('ts', 'Nhập thời gian hợp lệ.'); return null; }
      const tx = { type, tankId: t.id, ts: new Date(tsMs).toISOString(), density: dens };
      let valid = true;
      let geoP = geo;    // hình học để tính % trong phần xem trước (kích thước mới nếu lưu cùng kết quả đo)
      let densP = dens;  // tỉ trọng bồn sau khi lưu
      let newTank = null;
      let notes = [];
      if (type === 'measure' && useSheet(t)) {
        const res = computeSheet(t, geo, final);
        if (!res) { slot('preview').innerHTML = ''; return null; }
        Object.assign(tx, res.fields);
        newTank = res.tank;
        notes = res.notes;
        geoP = res.geo;
        densP = res.density;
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
        const sign = type === 'adjust' ? dirSign() : 1;
        if (type === 'adjust') slot('qty-label').textContent = sign > 0 ? 'Lượng tăng thêm' : sign < 0 ? 'Lượng giảm bớt' : qtyLabel;
        if (type === 'adjust' && !sign && final) setErr('dir', 'Chọn Tăng tồn hay Giảm tồn.');
        if (!Number.isFinite(q) || q <= 0) {
          slot('conv').textContent = CONV_HELP;
          if (final || (E('qty').value.trim() && !Number.isFinite(q))) setErr('qty', `Nhập ${qtyLabel.toLowerCase()} lớn hơn 0.`);
          slot('preview').innerHTML = '';
          return null;
        }
        // tấn → kg làm tròn tới gam (0,05 tấn = đúng 50 kg)
        const kg = unit === 'kg' ? q : unit === 't' ? Math.round(q * 1e6) / 1e3 : q * dens;
        const L = unit === 'L' ? q : kg / dens;
        const klr = `(KLR ${fmt.n(dens, 3)} kg/L)`;
        slot('conv').textContent = unit === 'kg' ? `= ${fmt.L(L)} ${klr}` : unit === 't' ? `= ${fmt.kg(kg)} = ${fmt.L(L)} ${klr}` : `= ${fmt.kg(kg)} ${klr}`;
        if (!sign) {
          slot('preview').innerHTML = html`<div class="callout tone-info" data-need-dir>${icon('info')}<div>Chọn <strong>Tăng tồn</strong> hoặc <strong>Giảm tồn</strong> ở trên để xem tồn sau điều chỉnh.</div></div>`;
          return null;
        }
        Object.assign(tx, { qtyKg: sign * kg, qtyL: sign * L, unit });
      }
      const chk = store.checkTx(tx, newTank ? { tank: newTank } : undefined);
      const r = chk.row;
      const pctOf = (kg) => (geoP.capacityL > 0 ? (kg / densP / geoP.capacityL) * 100 : 0);
      const LBL = {
        refill: ['Tồn trước khi nạp', 'Nạp thêm', 'Tồn sau khi nạp'],
        usage: ['Tồn trước khi xuất', 'Xuất ra', 'Tồn còn lại'],
        adjust: ['Tồn trước điều chỉnh', r && r.delta < 0 ? 'Giảm bớt' : 'Tăng thêm', 'Tồn sau điều chỉnh'],
        measure: ['Tồn theo sổ', r && r.opening ? 'Tồn đầu kỳ' : 'Chênh lệch so với sổ', 'Tồn sau khi đo'],
      }[type];
      slot('preview').innerHTML = html`
        ${r
          ? html`<div class="calc-strip">
              <div><span>${LBL[0]}</span><strong>${fmt.kg(r.before)}</strong><em>${fmt.pct(pctOf(r.before))}</em></div>
              <div><span>${LBL[1]}</span>
                <strong>${type === 'measure' && r.opening ? fmt.kg(r.after) : fmt.signed(r.delta, 'kg')}</strong>
                <em>${type === 'measure' && !r.opening && r.before > 0 ? fmt.signed((r.variance / r.before) * 100, '%', 2) : ''}</em></div>
              <div><span>${LBL[2]}</span><strong>${fmt.kg(r.after)}</strong><em>${fmt.pct(pctOf(r.after))}${type === 'refill' && geoP.capacityL > 0
                ? ` · còn trống ${tons(Math.max(0, geoP.capacityL * densP - r.after))}` : ''}</em></div>
            </div>`
          : ''}
        ${type === 'measure' && r && r.opening ? html`<div class="callout tone-info">${icon('info')}<div>Đây là lần đo đầu tiên của bồn — được ghi nhận là <strong>tồn đầu kỳ</strong>.</div></div>` : ''}
        ${chk.errors.map((e) => html`<div class="callout tone-critical">${icon('octagon')}<div>${e}</div></div>`)}
        ${chk.warnings.map((w) => html`<div class="callout tone-warning">${icon('alert')}<div>${w}</div></div>`)}`;
      let alert = null;
      if (type === 'measure') {
        const al = readAlert(form);
        if (al.error) {
          if (final || E('alertKg').value.trim()) setErr('alertKg', al.error);
          return null;
        }
        alert = al.value;
      }
      return { tx, chk, tank: newTank, notes, alert };
    }

    /** Mã gồm 2 bồn đang dùng một bồn → nói rõ bồn nào (VD "· đang dùng bồn 20m3"). */
    function partNote(t) {
      const on = C.tankParts(t).filter((p) => p.on);
      return on.length === 1 ? html` <span class="muted">· đang dùng bồn ${on[0].name}</span>` : '';
    }

    /**
     * Khung thông tin đầu phiếu — vài câu ngắn, mỗi câu một con số: trong bồn đang có bao nhiêu (bao nhiêu % bồn),
     * còn chứa thêm được bao nhiêu nữa là đầy (đầy = 100% thể tích bồn, như bảng Excel của xưởng). Phiếu nạp đã có
     * khung "Bồn còn trống" riêng (roomNote) nên không lặp lại câu thứ hai.
     */
    function briefHtml(t, geo, dens, cur, hasRoom) {
      const fullKg = geo.valid ? geo.capacityL * dens : 0;
      const roomKg = Math.max(0, fullKg - Math.max(0, cur.balanceKg));
      const now = !cur.hasData
        ? html`<div>Bồn chưa có số liệu tồn${type === 'measure' ? ' — lần đo này được ghi là tồn đầu kỳ.' : ' — nên ghi “Đo mức” một lần trước.'}</div>`
        : html`<div>${type === 'measure' ? 'Theo sổ, trong bồn đang có' : 'Trong bồn đang có'} <strong>${fmt.kg(Math.max(0, cur.balanceKg))}</strong>
            — khoảng <strong>${fmt.n(Math.max(0, cur.pct), 0)}%</strong> bồn.</div>`;
      const more = hasRoom || !cur.hasData || !geo.valid ? ''
        : roomKg < 0.5 ? html`<div>Bồn đã đầy.</div>`
          : html`<div>Còn chứa thêm được khoảng <strong>${fmt.kg(roomKg, roomKg >= 100 ? 0 : 1)}</strong> nữa là đầy bồn.</div>`;
      const basis = hasRoom || !geo.valid ? ''
        : html`<div class="muted small">Bồn đầy chứa được khoảng ${fmt.kg(fullKg, 0)} (thể tích ${fmt.n(geo.capacityL / 1000, 3)} m³, tỉ trọng ${fmt.n(dens, 3)}).</div>`;
      return html`
        ${KN.charts.tankSvg(cur, { w: 54, h: 64 })}
        <div class="brief-text">
          <div><strong>Bồn ${tankName(t)}</strong>${partNote(t)}${!cur.active ? html` ${KN.ui.badge('off')}` : cur.alert ? html` <span class="muted">· ${icon('bell')} ${KN.ui.alertText(cur.alert, cur)}</span>` : ''}</div>
          ${now}${more}${basis}
        </div>`;
    }

    /**
     * Phiếu nạp: phần còn trống của bồn tính ra khối lượng (đến đầy bồn = 100% thể tích bồn) để biết cần nạp bao nhiêu,
     * không cần đo. Còn trống = thể tích bồn × tỉ trọng − khối lượng tồn (như bảng Excel: V × tỉ trọng − khối lượng trong bồn).
     */
    function roomNote(geo, dens, cur) {
      if (!geo.valid) return '';
      const fullKg = geo.capacityL * dens;
      const emptyKg = Math.max(0, fullKg - Math.max(0, cur.balanceKg));
      const basis = `Tính theo thể tích bồn ${fmt.n(geo.capacityL / 1000, 3)} m³ và tỉ trọng ${fmt.n(dens, 3)}.`;
      if (!cur.hasData) {
        return html`<div class="callout tone-info" data-room>${icon('info')}<div>
          <div>Bồn chưa có số liệu. Nếu bồn đang rỗng thì nạp <strong>${tons(fullKg)}</strong> (${fmt.kg(fullKg)}) là đầy bồn;
            nếu bồn chưa rỗng, ghi “Đo mức” một lần trước để biết phần còn trống.</div>
          <div class="muted small">${basis}</div></div></div>`;
      }
      if (emptyKg < 0.5) {
        return html`<div class="callout tone-warning" data-room>${icon('alert')}<div>Bồn đã đầy (${fmt.pct(cur.pct)} thể tích bồn) — không nạp thêm được.</div></div>`;
      }
      const safe = cur.maxFillPct < 100 ? `Mức nạp an toàn ${fmt.n(cur.maxFillPct, 0)}%: nên nạp tối đa ${tons(Math.max(0, cur.ullageKg))}. ` : '';
      return html`<div class="callout tone-info" data-room>${icon('info')}<div>
        <div>Bồn còn trống khoảng <strong>${tons(emptyKg)}</strong> (${fmt.kg(emptyKg)}) — nạp thêm chừng đó là đầy bồn.</div>
        <div class="muted small">${safe}${basis}</div></div></div>`;
    }

    modal({
      title: TITLES[type],
      size: 'lg',
      body,
      footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon(type === 'measure' ? 'measure' : type)}${SUBMIT[type]}</button>`,
      onMount: (dlg, f) => {
        form = f;
        compute(false);
        const update = KN.ui.debounce(() => compute(false), 120);
        form.addEventListener('input', update);
        form.addEventListener('change', (e) => {
          if (e.target.name === 'mode') {
            lastMode = e.target.value;
            E('value').value = '';
            E('value').focus();
          }
          if (e.target.name === 'alertOn') syncAlert(form);
          update();
        });
        // Đã chọn sẵn bồn → con trỏ vào ô cần nhập (hộp thoại đặt con trỏ vào phần tử [autofocus] sau onMount)
        if (preset) {
          const col = type === 'measure' && useSheet(store.tank(preset)) ? sheetCols(store.tank(preset)).find((c) => c.on) : null;
          const target = type === 'adjust' ? form.querySelector('[name="dir"]') : type !== 'measure' ? E('qty') : !useSheet(store.tank(preset)) ? E('value') : col ? E('xlH' + col.s) : E('xlOn');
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
        // Đổi ngưỡng cảnh báo → lưu vào bồn cùng lần ghi kết quả đo (kèm kích thước mới nếu có)
        const before = store.tank(r.tx.tankId);
        const alertChanged = !!r.alert && !alertSame(r.alert, before && before.alert);
        const tankSave = alertChanged ? { ...(r.tank || before), alert: r.alert } : r.tank;
        try {
          if (tankSave) await store.addMeasure(r.tx, tankSave);
          else await store.addTx(r.tx);
        } catch (e) {
          toast('critical', e.message);
          return;
        }
        const t = store.tank(r.tx.tankId);
        const was = alertNorm(before && before.alert).on;
        const alertMsg = !alertChanged ? '' : r.alert.on ? (was ? 'đổi ngưỡng cảnh báo' : 'bật cảnh báo') : was ? 'tắt cảnh báo' : '';
        const extras = [...r.notes, alertMsg].filter(Boolean).join(', ');
        const msg = {
          refill: `Đã lưu phiếu nạp ${fmt.kg(r.tx.qtyKg)} vào bồn ${t.code}.`,
          usage: `Đã xuất ${fmt.kg(r.tx.qtyKg)} từ bồn ${t.code}.`,
          measure: r.tx.input && r.tx.input.mode === 'sheet'
            ? `Đã lưu kết quả đo bồn ${t.code}: ${fmt.fixed(r.tx.measuredKg / 1000, 2)} tấn (${fmt.kg(r.tx.measuredKg)})${extras ? ` và ${extras}` : ''}.`
            : `Đã lưu kết quả đo bồn ${t.code}: ${fmt.kg(r.tx.measuredKg)}${extras ? ` và ${extras}` : ''}.`,
          adjust: `Đã ${r.tx.qtyKg < 0 ? 'giảm' : 'tăng'} tồn bồn ${t.code} ${fmt.kg(Math.abs(r.tx.qtyKg))} (${fmt.kg(r.chk.row.before)} → ${fmt.kg(r.chk.row.after)}).`,
        }[type];
        toast('good', msg);
        alertToast(t.id);
        dlg.close();
      },
    });
  }

  /* ------------------------------------------------------------------ *
   *  Bồn — form gọn giống bảng đo mức: mã bồn, nhóm giám sát, hình dạng, kích thước theo mét (bồn trụ đứng
   *  nhập thể tích V + đường kính như bảng đo), ngưỡng cảnh báo; hình bồn trên màn hình giám sát để trong mục thu gọn.
   *  Thông tin cũ của bồn (tên, nguyên liệu, vị trí, ghi chú, kiểu đáy/đầu bồn, ngưỡng %, thể tích chết, điểm đo
   *  tham chiếu) không còn hiện trong form nhưng vẫn giữ nguyên khi lưu.
   * ------------------------------------------------------------------ */
  const modelOptions = (selected, none) => html`<option value="">${none}</option>${Object.entries(C.TANK_MODELS).map(([k, v]) => html`<option value="${k}" ${selected === k ? 'selected' : ''}>${v.label}</option>`)}`;
  const groupOptions = (sel) => Object.entries(C.TANK_GROUPS).map(([k, v]) => html`<option value="${k}" ${k === sel ? 'selected' : ''}>${v.label}</option>`);
  const kindOptions = (sel) => Object.entries(C.TANK_KINDS).map(([k, v]) => html`<option value="${k}" ${k === sel ? 'selected' : ''}>${v.label}</option>`);
  /** mm → chuỗi mét trong ô nhập; mét → mm (làm tròn tới micromet để 1,2 m = đúng 1200 mm). */
  const toM = (mm) => (+mm > 0 ? fnum(round(+mm / 1000, 4)) : '');
  const fromM = (m) => Math.round(m * 1e6) / 1e3;
  /** Ô nhập của bảng kích thước; two: ô của bồn thứ hai (tên thêm số 2) — chỉ hiện khi mã gồm 2 bồn. */
  const dimCell = (name, value, two) => html`<td class="xl-num"${two ? html` data-two hidden` : ''}><input id="t-${name}" name="${name}" type="text" inputmode="decimal" autocomplete="off" value="${value}" aria-describedby="t-${name}-err">
        <div class="field-error" id="t-${name}-err" data-err="${name}"></div></td>`;
  /** Dòng nhập của bảng kích thước (giống bảng đo mức): tên thông số | ô nhập (| ô của bồn thứ hai) | đơn vị. */
  const dimRow = (shape, name, label, unit, value, value2) => html`
    <tr data-dim="${shape}">
      <th scope="row"><label for="t-${shape}${name}">${label}</label></th>
      ${dimCell(shape + name, value)}${value2 == null ? '' : dimCell(shape + name + '2', value2, true)}
      <td>${unit}</td>
    </tr>`;
  const outRow = (shape, slotName, label, unit, two) => html`
    <tr data-dim="${shape}"><th scope="row">${label}</th><td class="xl-num"><output data-slot="${slotName}">—</output></td>${two ? html`<td class="xl-num" data-two hidden><output data-slot="${slotName}2">—</output></td>` : ''}<td>${unit}</td></tr>`;
  /** Ô gạt "Sử dụng bồn" của form bồn; two: của bồn thứ hai trong mã gồm 2 bồn. */
  const useRow = (on, two) => html`
        <label class="switch"${two ? html` data-slot="use-second" hidden` : ''}>
          <input type="checkbox" role="switch" name="${two ? 'active2' : 'active'}" ${on ? 'checked' : ''} aria-describedby="t-use-help">
          <span class="use-track" aria-hidden="true">${KN.ui.useKnob()}</span>
          <span data-slot="use-name${two ? '2' : ''}">Sử dụng bồn</span>
          <span class="switch-state" aria-hidden="true" data-slot="use-state${two ? '2' : ''}"></span>
        </label>`;
  const DIM_INPUTS = { vcyl: ['vcylV', 'vcylD', 'vcylV2', 'vcylD2'], hcyl: ['hcylD', 'hcylL'], rect: ['rectL', 'rectW', 'rectH'], table: ['table'] };

  function openTank(tankId) {
    const store = st();
    const t = tankId ? store.tank(tankId) : null;
    const base = { ...store.TANK_DEFAULTS, ...(t || {}) };
    const shape0 = Object.prototype.hasOwnProperty.call(C.SHAPES, base.shape) ? base.shape : 'vcyl';
    const geo0 = t ? store.geoOf(t) : null;
    const models = C.tankModels(base);
    const txCount = t ? store.txOfTank(t.id).length : 0;
    const dens = t ? store.densityOf(t) : 1;
    // Không có ô chọn hình dạng: bồn mới là trụ đứng (V, đường kính như bảng đo); bồn đã có hình dạng khác từ trước giữ
    // nguyên hình dạng đó (ô ẩn "shape"). Chỉ điền sẵn kích thước của hình dạng đang dùng (bồn mới: để trống).
    const pre = (shape, mm) => (t && shape0 === shape ? toM(mm) : '');
    // Mã gồm 2 bồn (trụ đứng): thể tích, đường kính riêng từng bồn — chưa nhập lần nào thì V theo loại bồn, đường kính để trống
    const parts0 = C.tankParts(base);
    const pairV = (p) => fnum(round(C.partCapL(p) / 1000, 3));
    const pairDims = t && shape0 === 'vcyl' && parts0.length > 1;
    const V0 = pairDims ? pairV(parts0[0]) : t && shape0 === 'vcyl' && geo0.valid ? fnum(round(geo0.capacityL / 1000, 3)) : '';
    const body = html`
      <div class="form-grid three">
        <div class="field">
          <label for="t-code">Mã bồn <span class="req" aria-hidden="true">*</span></label>
          <input id="t-code" name="code" value="${base.code || ''}" maxlength="20" required autocomplete="off" aria-describedby="t-code-err">
          <div class="field-error" id="t-code-err" data-err="code"></div>
        </div>
        <div class="field">
          <label for="t-group">Nhóm giám sát</label>
          <select id="t-group" name="group">${groupOptions(C.tankGroup(base))}</select>
        </div>
        <div class="field">
          <label for="t-kind">Loại</label>
          <select id="t-kind" name="kind" aria-describedby="t-kind-help">${kindOptions(C.tankKind(base))}</select>
          <div class="help" id="t-kind-help">Lỏng, bột, tote hay phuy — hiện trên thẻ bồn, lọc được ở Màn hình giám sát.</div>
        </div>
      </div>
      <div class="use-field">
        ${useRow(parts0.length ? parts0[0].on : C.tankActive(base))}
        ${useRow(parts0.length ? parts0[1].on : true, true)}
        <div class="help" id="t-use-help" data-slot="use-help"></div>
      </div>
      <fieldset class="pick-field" aria-describedby="t-model-help">
        <legend>Hình dạng bồn</legend>
        <div class="model-pick">
          ${Object.entries(C.TANK_MODELS).map(([k, v]) => html`
            <label class="mp-opt"><input type="radio" name="model1" value="${k}" ${models[0] === k ? 'checked' : ''}>
              <span class="mp-card"><img src="assets/tanks/${v.img}" alt="" width="64" height="64" decoding="async"><span class="mp-name">${v.label}</span><span class="mp-m3">${fmt.n(v.m3, 1)} m³</span></span></label>`)}
          <label class="mp-opt"><input type="radio" name="model1" value="" ${models[0] ? '' : 'checked'}>
            <span class="mp-card mp-other"><span class="mp-ic">${icon('grid')}</span><span class="mp-name">Khác</span><span class="mp-m3">tự nhập</span></span></label>
        </div>
        <div class="help" id="t-model-help">Bấm hình để chọn: hình hiện trên Màn hình giám sát và thể tích bồn tự điền theo loại (sửa được trong bảng bên dưới).
          “Khác”: bồn không có hình — nhập kích thước trong bảng bên dưới.</div>
      </fieldset>
      <input type="hidden" name="shape" value="${shape0}">
      <div class="form-grid" data-slot="model2-field">
        <div class="field">
          <label for="t-model2">Bồn thứ hai đặt cạnh (nếu mã này gồm 2 bồn)</label>
          <select id="t-model2" name="model2">${modelOptions(models[1], 'Không có')}</select>
        </div>
      </div>
      <div class="tank-dims">
        <div class="tank-dims-in">
          <table class="xl-sheet" data-dims>
            <caption>KÍCH THƯỚC BỒN <span data-slot="cap-code">${base.code || ''}</span></caption>
            <thead><tr><th scope="col">THÔNG SỐ</th><th scope="col" data-slot="dim-h">GIÁ TRỊ</th><th scope="col" data-slot="dim-h2" data-two hidden></th><th scope="col">ĐƠN VỊ</th></tr></thead>
            <tbody>
              ${dimRow('vcyl', 'V', 'THỂ TÍCH BỒN (V)', 'm³', V0, pairDims ? pairV(parts0[1]) : '')}
              ${dimRow('vcyl', 'D', 'ĐƯỜNG KÍNH BỒN', 'm', pairDims ? toM(parts0[0].D) : pre('vcyl', base.D), pairDims ? toM(parts0[1].D) : '')}
              ${outRow('vcyl', 'o-r', 'BÁN KÍNH BỒN', 'm', true)}
              ${outRow('vcyl', 'o-h', 'CHIỀU CAO BỒN (tính ra)', 'm', true)}
              ${dimRow('hcyl', 'D', 'ĐƯỜNG KÍNH BỒN', 'm', pre('hcyl', base.D))}
              ${dimRow('hcyl', 'L', 'CHIỀU DÀI BỒN', 'm', pre('hcyl', base.L))}
              ${outRow('hcyl', 'o-hv', 'THỂ TÍCH BỒN (tính ra)', 'm³')}
              ${dimRow('rect', 'L', 'CHIỀU DÀI', 'm', pre('rect', base.L))}
              ${dimRow('rect', 'W', 'CHIỀU RỘNG', 'm', pre('rect', base.W))}
              ${dimRow('rect', 'H', 'CHIỀU CAO', 'm', pre('rect', base.H))}
              ${outRow('rect', 'o-rv', 'THỂ TÍCH BỒN (tính ra)', 'm³')}
            </tbody>
          </table>
          <div class="help" data-two hidden>Mỗi bồn một cột. Chưa có đường kính thì để trống — nhập ở phiếu Đo mức cũng được.</div>
          <div class="field" data-dim="table">
            <label for="t-table">Barem: mỗi dòng "chiều cao (mm) [Tab] thể tích (L)"</label>
            <textarea id="t-table" name="table" rows="8" spellcheck="false" placeholder="0&#9;0&#10;100&#9;52,5&#10;200&#9;148,3" aria-describedby="t-table-err">${shape0 === 'table' ? tableToText(base.table) : ''}</textarea>
            <div class="help">Dán 2 cột từ Excel (biên bản hiệu chuẩn bồn); giữa các dòng nội suy tuyến tính.</div>
            <div class="field-error" id="t-table-err" data-err="table"></div>
          </div>
        </div>
        <div class="geo-prev" data-slot="geo-prev"></div>
      </div>
      ${alertFields(base.alert, 't')}
      ${t && txCount ? html`<div class="callout tone-info">${icon('info')}<div>Bồn đã có ${fmt.n(txCount, 0)} giao dịch. Đổi kích thước không đổi tồn (kg) đã ghi, chỉ đổi cách quy ra chiều cao và % dung tích.</div></div>` : ''}`;

    let form;
    let groupTouched = !!t; // bồn mới: nhóm tự theo mã bồn cho tới khi người dùng tự chọn
    // Loại chưa chọn riêng: tự theo hình bồn (tote / phuy) và nhóm (chất rắn → bột) cho tới khi người dùng tự chọn
    let kindTouched = !!(t && Object.prototype.hasOwnProperty.call(C.TANK_KINDS, t.kind));
    const E = () => form.elements;
    const slot = (n) => form.querySelector(`[data-slot="${n}"]`);
    const setErr = (name, msg) => {
      const el = form.querySelector(`[data-err="${name}"]`);
      if (el) el.textContent = msg || '';
      const input = E()[name];
      if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    };
    const curModels = () => [E().model1.value, E().model1.value ? E().model2.value : ''].filter(Boolean);
    /** Mã gồm 2 bồn (đã chọn bồn thứ hai): hai bồn với nút gạt đang chọn trong form; mã một bồn → []. */
    const curParts = () => C.tankParts({ models: curModels() }).map((p) => ({ ...p, on: E()[p.i ? 'active2' : 'active'].checked }));
    const kindDefault = () => C.defaultKind({ code: E().code.value.trim(), group: E().group.value, models: curModels() });
    const autoKind = () => { if (!kindTouched) E().kind.value = kindDefault(); };

    /** Đọc kích thước theo hình dạng đang chọn → { g (cấu hình bồn), geo, errs }. final: báo cả ô còn trống. */
    function readDims(final) {
      const F = E();
      const shape = F.shape.value;
      const errs = {};
      const need = (name, label) => {
        const x = C.parseNumber(F[name].value);
        if (Number.isFinite(x) && x > 0) return x;
        const typed = F[name].value.trim() !== '';
        if (final || typed) errs[name] = typed ? `${label} phải là số lớn hơn 0.` : `Nhập ${label.toLowerCase()}.`;
        return NaN;
      };
      const parts = curParts();
      let g = null;
      if (shape === 'vcyl' && parts.length) {
        // Mã gồm 2 bồn: V bắt buộc, đường kính có thể để trống (nhập sau ở phiếu Đo mức); kích thước chung theo bồn đang bật
        parts.forEach((p) => {
          const s = p.i ? '2' : '';
          const V = need('vcylV' + s, 'Thể tích bồn');
          const D = F['vcylD' + s].value.trim() ? need('vcylD' + s, 'Đường kính bồn') : 0;
          p.capL = V > 0 ? Math.round(V * 1e6) / 1e3 : NaN;
          p.D = D > 0 ? fromM(D) : D;
        });
        if (parts.every((p) => p.capL > 0 && p.D >= 0)) {
          const pair = { ...base, shape, models: curModels() };
          const on = parts.find((p) => p.on);
          if (!on || C.fitParts(pair, parts)) g = C.withParts(pair, parts);
          else errs['vcylV' + (on.i ? '2' : '')] = 'Thể tích quá nhỏ so với đường kính bồn.';
        }
      } else if (shape === 'vcyl') {
        const V = need('vcylV', 'Thể tích bồn'), D = need('vcylD', 'Đường kính bồn');
        if (V > 0 && D > 0) {
          g = C.fitVcyl(base, fromM(D), Math.round(V * 1e6) / 1e3);
          if (!g) errs.vcylV = 'Thể tích quá nhỏ so với đường kính bồn.';
        }
      } else if (shape === 'hcyl') {
        const D = need('hcylD', 'Đường kính bồn'), L = need('hcylL', 'Chiều dài bồn');
        if (D > 0 && L > 0) g = { ...base, shape, D: fromM(D), L: fromM(L) };
      } else if (shape === 'rect') {
        const L = need('rectL', 'Chiều dài'), W = need('rectW', 'Chiều rộng'), H = need('rectH', 'Chiều cao');
        if (L > 0 && W > 0 && H > 0) g = { ...base, shape, L: fromM(L), W: fromM(W), H: fromM(H) };
      } else {
        const parsed = C.parseTableText(F.table.value);
        if (parsed.rows.length || final) g = { ...base, shape, table: parsed.rows };
        if (parsed.bad.length) errs.table = `Dòng không đọc được: ${parsed.bad.slice(0, 8).join(', ')}.`;
      }
      if (g && parts.length && shape !== 'vcyl') g = C.withParts({ ...g, models: curModels() }, parts);
      const geo = g ? C.geometry(g) : null;
      if (geo && !geo.valid) {
        errs[DIM_INPUTS[shape][0]] = geo.errors.join(' ') || 'Kích thước không hợp lệ.';
        return { g: null, geo: null, errs };
      }
      return { g, geo, errs };
    }

    function refresh(final) {
      const F = E();
      const shape = F.shape.value;
      form.querySelectorAll('[data-dim]').forEach((el) => { el.hidden = el.dataset.dim !== shape; });
      form.querySelector('[data-dims]').hidden = shape === 'table';
      Object.values(DIM_INPUTS).flat().forEach((n) => setErr(n, ''));
      const parts = curParts();
      const pair = parts.length > 1;
      const two = pair && shape === 'vcyl';
      form.querySelectorAll('[data-two]').forEach((el) => { el.hidden = !two; });
      form.querySelector('[data-dims]').classList.toggle('is-two', two);
      slot('dim-h').textContent = two ? parts[0].name : 'GIÁ TRỊ';
      slot('dim-h2').textContent = two ? parts[1].name : '';
      const { g, geo, errs } = readDims(final);
      Object.entries(errs).forEach(([n, msg]) => setErr(n, msg));
      const code = F.code.value.trim();
      slot('cap-code').textContent = code;
      const m3 = (v) => (v ? fmt.n(v.capacityL / 1000, 3) : '—');
      (two ? ['', '2'] : ['']).forEach((s) => {
        const V = C.parseNumber(F['vcylV' + s].value), D = C.parseNumber(F['vcylD' + s].value);
        const one = shape === 'vcyl' && V > 0 && D > 0 ? C.fitVcyl(base, fromM(D), Math.round(V * 1e6) / 1e3) : null;
        slot('o-r' + s).textContent = D > 0 ? fmt.n(D / 2, 4) : '—';
        slot('o-h' + s).textContent = one ? fmt.n(C.geometry(one).maxH / 1000, 3) : '—';
        ['V', 'D'].forEach((k) => {
          const el = F[`vcyl${k}${s}`];
          if (two) el.setAttribute('aria-label', `${k === 'V' ? 'Thể tích' : 'Đường kính'} bồn ${parts[s ? 1 : 0].name}`);
          else el.removeAttribute('aria-label');
        });
      });
      slot('o-hv').textContent = shape === 'hcyl' ? m3(geo) : '—';
      slot('o-rv').textContent = shape === 'rect' ? m3(geo) : '—';
      const al = readAlert(form);
      alertHint(form, { capL: geo && geo.valid ? geo.capacityL : 0, density: dens, code });
      const alertNow = al.value ? C.alertOf({ alert: al.value }) : null;
      // Mã gồm 2 bồn: mỗi bồn một nút gạt; mã còn dùng khi còn ít nhất một bồn bật
      const used = parts.filter((p) => p.on);
      const inUse = pair ? used.length > 0 : F.active.checked;
      slot('use-second').hidden = !pair;
      [['', F.active, parts[0]], ['2', F.active2, parts[1]]].forEach(([s, el, p]) => {
        slot('use-name' + s).textContent = `Sử dụng bồn${p ? ` ${p.name}` : ''}`;
        slot('use-state' + s).textContent = el.checked ? 'Đang dùng' : 'Không dùng';
      });
      slot('use-help').textContent = !inUse
        ? 'Hiện dấu ✕ đỏ, không cảnh báo. Tồn kho và lịch sử vẫn giữ nguyên.'
        : pair ? 'Chọn bồn đang dùng: bồn tắt hiện dấu ✕ đỏ và không tính vào dung tích của mã.'
          : 'Bồn, tote hay phuy tạm không dùng thì tắt nút này.';
      slot('geo-prev').innerHTML = geo
        ? html`
          ${KN.charts.tankSvg({ geo, tank: { ...g, code, models: curModels() }, alert: alertNow, capL: geo.capacityL, density: dens, hasData: false, status: inUse ? 'nodata' : 'off', heightMm: 0, pct: 0 }, { size: 'lg', w: 240, h: 190 })}
          <dl class="kv">
            ${pair && !used.length ? '' : html`<div><dt>Dung tích ${pair ? `đang dùng (${used.map((p) => p.name).join(' + ')})` : 'bồn'}</dt><dd><strong>${fmt.n(geo.capacityL / 1000, 3)} m³</strong> (${fmt.L(geo.capacityL)})</dd></div>`}
            ${two ? '' : html`<div><dt>Chiều cao bồn</dt><dd>${fmt.n(geo.maxH / 1000, 3)} m</dd></div>`}
          </dl>`
        : html`<p class="muted">Nhập kích thước để xem hình bồn và dung tích.</p>`;
      return { g, geo, ok: !!geo && !Object.keys(errs).length };
    }

    modal({
      title: t ? `Cấu hình bồn ${t.code}` : 'Thêm bồn mới',
      size: 'lg',
      body,
      footer: html`
        ${t ? html`<button type="button" class="btn btn-danger-ghost" data-act="delete" style="margin-right:auto">${icon('trash')}Xóa bồn</button>` : ''}
        <button type="button" class="btn" data-close>Hủy</button>
        <button type="submit" class="btn btn-primary">${t ? 'Lưu cấu hình' : 'Thêm bồn'}</button>`,
      onMount: (dlg, f) => {
        form = f;
        const update = KN.ui.debounce(() => refresh(false), 120);
        // Hình bồn: chọn hình → bồn trụ đứng; "Khác" → giữ hình dạng của bồn (bồn mới: trụ đứng). Bồn thứ hai chỉ chọn
        // được khi đã chọn hình bồn thứ nhất. Hình xem trước (bên phải bảng kích thước) vẽ theo hình đã chọn.
        const drawModel = () => {
          const F = E();
          const has = !!F.model1.value;
          slot('model2-field').hidden = !has;
          F.model2.disabled = !has;
          if (!has) F.model2.value = '';
        };
        // Thể tích ban đầu của bồn đang sửa: chọn lại đúng hình cũ thì trả lại số cũ (VD bồn 101 loại 2m3 nhưng V = 2,1 m³)
        const firstModel = models[0] || '';
        const firstV = E().vcylV.value;
        const second = { model: models[1] || '', V: E().vcylV2.value, D: E().vcylD2.value };
        drawModel();
        refresh(false);
        form.addEventListener('input', (e) => {
          if (e.target.name === 'code') {
            if (!groupTouched) E().group.value = C.tankGroup({ code: e.target.value });
            autoKind();
          }
          update();
        });
        form.addEventListener('change', (e) => {
          const n = e.target.name;
          if (n === 'group') { groupTouched = true; autoKind(); }
          if (n === 'kind') kindTouched = true;
          if (n === 'alertOn') syncAlert(form);
          if (n === 'model1') {
            const F = E();
            const k = F.model1.value;
            if (k) {
              F.shape.value = 'vcyl';
              F.vcylV.value = k === firstModel && firstV ? firstV : fnum(C.TANK_MODELS[k].m3);
            } else F.shape.value = shape0;
            drawModel();
            autoKind();
            refresh(false);
            return;
          }
          if (n === 'model2') {
            // Chọn bồn thứ hai: điền thể tích theo loại (chọn lại đúng loại cũ thì trả lại số cũ)
            const F = E();
            const k = F.model2.value;
            const same = k === second.model && !!second.V;
            F.vcylV2.value = same ? second.V : k ? fnum(C.TANK_MODELS[k].m3) : '';
            F.vcylD2.value = same ? second.D : '';
            drawModel();
            autoKind();
            refresh(false);
            return;
          }
          update();
        });
        form.addEventListener('click', async (e) => {
          if (!e.target.closest('[data-act="delete"]')) return;
          const ok = await confirmBox({
            title: `Xóa bồn ${t.code}?`,
            message: html`Bồn và <strong>${fmt.n(txCount, 0)} giao dịch</strong> liên quan sẽ bị xóa vĩnh viễn. Nên xuất sao lưu trước khi xóa.`,
            confirmText: 'Xóa bồn',
            danger: true,
          });
          if (!ok) return;
          try {
            await store.deleteTank(t.id);
          } catch (err) {
            toast('critical', err.message);
            return;
          }
          toast('good', `Đã xóa bồn ${t.code}.`);
          dlg.close();
          if (location.hash.startsWith('#/tank/')) location.hash = '#/tanks';
        });
      },
      onSubmit: async (f, dlg) => {
        const F = E();
        const code = F.code.value.trim();
        setErr('code', code ? '' : 'Nhập mã bồn.');
        const res = refresh(true);
        const al = readAlert(form);
        setErr('alertKg', al.error || '');
        if (!code || !res.ok || al.error) {
          const bad = form.querySelector('[aria-invalid="true"]');
          if (bad) bad.focus();
          return;
        }
        const group = F.group.value;
        const kind = F.kind.value;
        const input = {
          ...res.g,
          code,
          // Nhóm trùng nhóm mặc định theo mã thì không lưu (để mặc định theo mã)
          group: group === C.tankGroup({ code }) ? undefined : group,
          // Loại trùng loại tự gán (theo hình bồn / nhóm) thì không lưu → đổi hình bồn sau này loại tự đổi theo
          kind: kind === C.defaultKind({ code, group, models: curModels() }) ? undefined : kind,
          alert: al.value,
          models: curModels(),
          active: curParts().length ? C.tankActive(res.g) : F.active.checked, // mã gồm 2 bồn: theo hai nút gạt (res.g.parts)
        };
        if (t) input.id = t.id;
        try {
          const saved = await store.saveTank(input);
          toast('good', t ? `Đã lưu cấu hình bồn ${saved.code}.` : `Đã thêm bồn ${saved.code}.`);
          dlg.close();
          alertToast(saved.id);
        } catch (e) {
          if (/Mã bồn/.test(e.message)) { setErr('code', e.message); F.code.focus(); }
          else toast('critical', e.message);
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
  /** Excel: đúng các cột của bảng barem trong hộp thoại. t: bồn (tên trên phần đầu báo cáo); name: mã kèm tên bồn nếu mã gồm 2 bồn. */
  function exportBarem(t, geo, step, dens, filename, name) {
    KN.ui.exportXlsx(filename, {
      title: `Bảng barem bồn ${name || t.code}`,
      subtitle: 'Chiều cao chất lỏng → thể tích, khối lượng',
      meta: [
        ['Bồn', tankName(t)],
        ['Dung tích bồn', `${fmt.L(geo.capacityL)} (${fmt.n(geo.capacityL / 1000, 3)} m³)`],
        ['Bước chiều cao', `${step} mm`],
        ['Tỉ trọng', `${fmt.n(dens, 3)} kg/L`],
        ['Cách tính', t.shape === 'table' ? 'Nội suy tuyến tính từ barem đã nhập' : 'Công thức hình học của bồn'],
      ],
    }, [{
      name: 'Barem',
      section: 'Barem',
      columns: [
        { header: 'Chiều cao (mm)', type: 'number', decimals: 0, width: 14 },
        { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 14 },
        { header: '% dung tích', type: 'number', decimals: 1, width: 12 },
        { header: 'L / mm', type: 'number', decimals: 3, width: 12 },
        { header: 'Khối lượng (kg)', type: 'number', decimals: 1, width: 16 },
      ],
      rows: baremRows(geo, step, dens),
    }]);
  }
  function openBarem(tankId) {
    const store = st();
    const t = store.tank(tankId);
    let geo = store.geoOf(t);
    const dens = store.densityOf(t);
    if (!geo.valid) { toast('warning', 'Bồn chưa có kích thước hợp lệ.'); return; }
    // Mã gồm 2 bồn đã có kích thước riêng: barem của một bồn (cùng chiều cao thì hai bồn khác thể tích) — ưu tiên bồn đang dùng
    let name = t.code;
    if (Array.isArray(t.parts) && t.shape === 'vcyl') {
      const parts = C.tankParts(t).filter((p) => p.D > 0).sort((a, b) => b.on - a.on);
      const one = parts.length ? C.fitVcyl(t, parts[0].D, C.partCapL(parts[0])) : null;
      if (!one) { toast('warning', `Chưa có đường kính từng bồn của mã ${t.code} — nhập ở phiếu Đo mức hoặc Sửa cấu hình.`); return; }
      geo = C.geometry(one);
      name = `${t.code} (${parts[0].name})`;
    }
    let step = geo.maxH > 2500 ? 50 : 20;
    const table = () => html`
      <div class="table-wrap tall">
        <table class="data">
          <thead><tr><th class="num">Chiều cao (mm)</th><th class="num">Thể tích (L)</th><th class="num">% dung tích</th><th class="num">L / mm</th><th class="num">Khối lượng (kg)</th></tr></thead>
          <tbody>${baremRows(geo, step, dens).map((r) => html`<tr><td class="num">${fmt.n(r[0], 0)}</td><td class="num">${fmt.n(r[1], 1)}</td><td class="num">${fmt.n(r[2], 1)}</td><td class="num">${fmt.n(r[3], 3)}</td><td class="num">${fmt.n(r[4], 1)}</td></tr>`)}</tbody>
        </table>
      </div>`;
    modal({
      title: `Barem bồn ${name} — chiều cao → thể tích`,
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
          exportBarem(t, geo, step, dens, `Barem_${t.code}_${KN.ui.stamp()}.xlsx`, name)
        );
      },
    });
  }

  /* ------------------------------------------------------------------ *
   *  Ngưỡng cảnh báo của một bồn (nút gạt ở cột "Cảnh báo" của bảng Bồn chứa)
   * ------------------------------------------------------------------ */
  /** Cảnh báo của bồn đang bật? */
  const alertIsOn = (t) => alertNorm(t && t.alert).on;
  /**
   * Hộp thoại đặt ngưỡng cảnh báo cho một bồn. opts.on: mở với nút gạt đã bật (bấm bật ở bảng — bấm Hủy thì bồn vẫn tắt).
   * Trả về Promise<boolean>: true nếu đã lưu.
   */
  function openAlert(tankId, opts = {}) {
    const store = st();
    const t = store.tank(tankId);
    if (!t) return Promise.resolve(false);
    const start = opts.on ? { ...alertNorm(t.alert), on: true } : alertNorm(t.alert);
    return new Promise((resolve) => {
      let saved = false;
      modal({
        title: `Cảnh báo bồn ${tankName(t)}`,
        size: 'sm',
        body: html`${alertFields(start, 'ta')}
          <p class="help">Bồn chạm ngưỡng thì hiện “Dưới ngưỡng” / “Gần hết” ở Tổng quan, Bồn chứa và Màn hình giám sát. Tắt nút gạt: không báo hai mức này.</p>`,
        footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon('bell')}Lưu cảnh báo</button>`,
        onMount: (dlg, f) => {
          const m = store.metrics(tankId);
          const hint = () => alertHint(f, { capL: m ? m.capL : 0, density: m ? m.density : 1, code: t.code });
          hint();
          f.addEventListener('input', (e) => { if (e.target.name === 'alertKg') hint(); });
          f.addEventListener('change', (e) => { if (e.target.name === 'alertOn') syncAlert(f); });
          if (start.on) f.elements.alertKg.setAttribute('autofocus', '');
        },
        onSubmit: async (f, dlg) => {
          const al = readAlert(f);
          f.querySelector('[data-err="alertKg"]').textContent = al.error || '';
          f.elements.alertKg.setAttribute('aria-invalid', al.error ? 'true' : 'false');
          if (al.error) { f.elements.alertKg.focus(); return; }
          const cur = store.tank(tankId);
          if (!cur) { dlg.close(); return; }
          if (!alertSame(al.value, cur.alert)) {
            try {
              await store.saveTank({ ...cur, alert: al.value });
            } catch (e) {
              toast('critical', e.message);
              return;
            }
          }
          saved = true;
          toast('good', al.value.on ? `Đã bật cảnh báo bồn ${cur.code}: ${KN.ui.alertText(al.value, store.metrics(tankId)).toLowerCase()}.` : `Đã tắt cảnh báo bồn ${cur.code}.`);
          alertToast(tankId);
          dlg.close();
        },
        onClose: () => resolve(saved),
      });
    });
  }
  /** Tắt cảnh báo của một bồn ngay (giữ số ngưỡng để lần bật sau điền sẵn). Trả về true nếu đã lưu. */
  async function alertOff(tankId) {
    const store = st();
    const t = store.tank(tankId);
    if (!t) return false;
    const cur = alertNorm(t.alert);
    if (!cur.on) return true;
    try {
      await store.saveTank({ ...t, alert: { ...cur, on: false } });
    } catch (e) {
      toast('critical', e.message);
      return false;
    }
    toast('good', `Đã tắt cảnh báo bồn ${t.code}.`);
    return true;
  }

  /**
   * Bật / tắt dùng một bồn ngay (nút gạt ở Bồn chứa, Màn hình giám sát, trang chi tiết). part: bồn thứ mấy của mã gồm 2 bồn
   * (null: mã một bồn). Trả về true nếu đã lưu.
   */
  async function setUse(tankId, on, part) {
    const store = st();
    try {
      await store.setTankActive(tankId, on, part);
    } catch (e) {
      toast('critical', e.message);
      return false;
    }
    const m = store.metrics(tankId);
    if (!m) return true;
    const kg = m.hasData ? Math.max(0, m.balanceKg) : 0;
    const used = C.tankParts(m.tank).filter((p) => p.on);
    if (used.length) {
      // Mã gồm 2 bồn còn dùng: nói rõ đang dùng bồn nào, dung tích tính theo bồn đó
      toast('good', `Bồn ${m.tank.code}: đang dùng ${used.length > 1 ? 'cả 2 bồn ' : 'bồn '}${used.map((p) => p.name).join(' + ')} — dung tích ${fmt.n(m.capL / 1000, 3)} m³.`, 4200, 'tank-use');
      if (kg > m.capKg * 1.002) toast('warning', `Tồn trên sổ của bồn ${m.tank.code} là ${fmt.kg(kg, 0)}, nhiều hơn sức chứa bồn đang dùng — hãy đo mức lại.`, 8000, 'tank-use-over');
      else alertToast(tankId);
    } else if (on) {
      toast('good', `Bồn ${m.tank.code}: đang dùng.`, 4200, 'tank-use');
      alertToast(tankId); // dùng lại mà bồn đang dưới ngưỡng / hết → báo ngay
    } else toast('info', `Bồn ${m.tank.code}: không dùng — tạm ngưng cảnh báo.${kg >= 0.05 ? ` Trong bồn vẫn còn ${fmt.kg(kg, 1)}.` : ''}`, 4200, 'tank-use');
    return true;
  }

  KN.forms = { openTx, openTank, openBarem, exportBarem, baremRows, fnum, openAlert, alertOff, alertIsOn, setUse };
})();
