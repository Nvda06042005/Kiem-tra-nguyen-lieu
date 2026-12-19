/*
 * KovaNano — Trang Tính bồn: bảng tính giống hệt bảng Đo mức (bảng Excel của xưởng) để tính thử, không ghi vào sổ.
 *   Khối lượng (tấn) = V × Tỉ trọng − 3,14 × r × r × (h ÷ 100) × Tỉ trọng
 *   V thể tích bồn (m³) · r bán kính = đường kính ÷ 2 (m) · h chiều cao phần đo được, đo từ miệng bồn xuống (cm)
 * Chọn bồn thì điền sẵn thể tích, đường kính theo cấu hình bồn và tỉ trọng ở lần đo gần nhất.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, tankName } = KN.ui;

  /** Giữ số đã nhập khi rời trang rồi quay lại. */
  const S = { tank: '', V: '', D: '', h: '', d: '' };
  const fnum = (v) => KN.forms.fnum(v);
  const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

  const row = (name, label, unit, green) => html`
    <tr class="${green ? 'xl-in' : ''}">
      <th scope="row"><label for="k-${name}">${label}</label></th>
      <td class="xl-num"><input id="k-${name}" name="${name}" type="text" inputmode="decimal" autocomplete="off" value="${S[name]}" aria-describedby="k-${name}-err">
        <div class="field-error" id="k-${name}-err" data-err="${name}"></div></td>
      <td>${unit}</td>
    </tr>`;

  /** Điền V, đường kính theo cấu hình bồn; tỉ trọng theo lần đo bảng gần nhất (không có thì tỉ trọng đang dùng của bồn). */
  function prefill(t) {
    const st = KN.store;
    const geo = st.geoOf(t);
    const list = st.txOfTank(t.id).filter((x) => x.type === 'measure' && x.density > 0);
    const sheet = list.filter((x) => x.input && x.input.mode === 'sheet').pop();
    const last = sheet || list.pop();
    S.V = geo.valid ? fnum(round(geo.capacityL / 1000, 3)) : '';
    S.D = t.shape === 'vcyl' || t.shape === 'hcyl' ? (t.D > 0 ? fnum(round(t.D / 1000, 4)) : '') : '';
    S.d = last ? fnum(last.density) : '';
  }

  function compute(root) {
    const t = S.tank ? KN.store.tank(S.tank) : null;
    const val = (n) => C.parseNumber(S[n]);
    const V = val('V'), D = val('D'), h = val('h'), d = val('d');
    const errs = {};
    const check = (n, v, good, bad) => {
      if (!String(S[n]).trim()) return false;
      if (!Number.isFinite(v)) { errs[n] = 'Nhập số hợp lệ.'; return false; }
      if (!good(v)) { errs[n] = bad; return false; }
      return true;
    };
    let ok = check('V', V, (v) => v > 0, 'Thể tích bồn phải lớn hơn 0.');
    ok = check('D', D, (v) => v > 0, 'Đường kính phải lớn hơn 0.') && ok;
    ok = check('h', h, (v) => v >= 0, 'Chiều cao không được âm.') && ok;
    ok = check('d', d, (v) => v > 0 && v < 25, 'Tỉ trọng phải lớn hơn 0 (g/cm³).') && ok;
    const s = ok ? C.sheetMass(V, D, h, d) : null;
    if (s && s.tons < -1e-9) { errs.h = `Lớn hơn chiều cao bồn — tối đa ${fmt.n(s.maxHcm, 1)} cm.`; ok = false; }
    root.querySelectorAll('[data-err]').forEach((el) => {
      const n = el.dataset.err;
      el.textContent = errs[n] || '';
      const input = root.querySelector(`#k-${n}`);
      if (input) input.setAttribute('aria-invalid', errs[n] ? 'true' : 'false');
    });
    const slot = (n) => root.querySelector(`[data-slot="${n}"]`);
    slot('code').textContent = t ? tankName(t) : '';
    slot('r').textContent = D > 0 ? fmt.n(D / 2, 4) : '—';
    const tons = ok ? Math.max(0, s.tons) : null;
    slot('m').textContent = ok ? fmt.fixed(tons, 2) : '—';
    const n4 = (v) => fmt.n(v, 4);
    slot('formula').innerHTML = html`
      <div><span class="muted">Công thức:</span> Khối lượng = V × Tỉ trọng − (3,14 × r × r × (h ÷ 100) × Tỉ trọng)</div>
      ${ok ? html`<div class="xl-calc">= ${n4(V)} × ${n4(d)} − (3,14 × ${n4(s.r)} × ${n4(s.r)} × (${n4(h)} ÷ 100) × ${n4(d)}) = <strong>${fmt.fixed(tons, 2)} tấn</strong> = ${fmt.kg(tons * 1000, 1)}</div>` : ''}`;

    // Kết quả + hình bồn (vẽ như bồn trụ đứng có đúng thể tích và đường kính đã nhập)
    const out = slot('out');
    if (!ok) {
      out.innerHTML = html`<p class="muted">Nhập đủ 4 ô (thể tích, đường kính, chiều cao đo được, tỉ trọng) để tính khối lượng trong bồn.</p>`;
      return;
    }
    const inM3 = Math.max(0, s.paintM3);
    const pct = (inM3 / V) * 100;
    const g = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D * 1000, V * 1000);
    const geo = g ? C.geometry(g) : null;
    const fake = geo
      ? { geo, tank: { code: t ? t.code : '', models: t ? C.tankModels(t) : [] }, hasData: true, status: 'ok', capL: geo.capacityL, pct, heightMm: geo.heightAt(inM3 * 1000) }
      : null;
    out.innerHTML = html`
      <div class="calc-visual">
        ${fake ? KN.charts.tankSvg(fake, { size: 'lg', w: 240, h: 200, marks: false }) : ''}
        <div class="calc-strip big">
          <div><span>Khối lượng trong bồn</span><strong>${fmt.fixed(tons, 2)} tấn</strong><em>${fmt.kg(tons * 1000, 1)}</em></div>
          <div><span>Thể tích còn trong bồn</span><strong>${fmt.n(inM3, 3)} m³</strong><em>${fmt.pct(pct)} thể tích bồn</em></div>
          <div><span>Còn trống</span><strong>${fmt.n(Math.max(0, V - inM3) * d, 2)} tấn</strong><em>nạp thêm chừng đó là đầy bồn</em></div>
        </div>
      </div>
      ${t && t.shape !== 'vcyl' ? html`<div class="callout tone-warning">${icon('alert')}<div>Bồn ${t.code} không phải bồn trụ đứng (${(C.SHAPES[t.shape] || {}).label || ''}) — bảng này tính theo bồn trụ đứng nên chỉ đúng gần đúng. Ghi <strong>Đo mức</strong> của bồn để tính theo hình dạng thật.</div></div>` : ''}`;
  }

  KN.pages.calculator = {
    title: 'Tính bồn',
    render() {
      const t = S.tank ? KN.store.tank(S.tank) : null;
      if (S.tank && !t) S.tank = '';
      return html`
        <section class="card calc-sheet">
          <header class="card-head wrap">
            <div><h2>Tính khối lượng trong bồn</h2><p class="card-sub">Giống bảng Đo mức: chỉ để tính thử, không ghi vào sổ.</p></div>
            <div class="head-tools" data-slot="tools"></div>
          </header>
          <div class="field field-inline calc-pick">
            <label for="k-tank">Bồn</label>
            <select id="k-tank"><option value="">— Tự nhập số —</option>${KN.ui.tankOptions(S.tank, { onlyValid: true })}</select>
          </div>
          <div class="calc-layout">
            <div class="xl-wrap">
              <table class="xl-sheet">
                <caption>KHỐI LƯỢNG TRONG BỒN <span data-slot="code"></span></caption>
                <thead><tr><th scope="col">THÔNG SỐ</th><th scope="col">GIÁ TRỊ</th><th scope="col">ĐƠN VỊ</th></tr></thead>
                <tbody>
                  ${row('V', 'THỂ TÍCH BỒN (V)', 'm³')}
                  ${row('D', 'ĐƯỜNG KÍNH BỒN', 'm')}
                  <tr><th scope="row">BÁN KÍNH BỒN</th><td class="xl-num"><output data-slot="r">—</output></td><td>m</td></tr>
                  ${row('h', 'CHIỀU CAO PHẦN ĐO ĐƯỢC', 'cm', true)}
                  ${row('d', 'TỈ TRỌNG CẦN TÍNH', 'g/cm³', true)}
                  <tr class="xl-out"><th scope="row">KHỐI LƯỢNG TRONG BỒN</th><td class="xl-num"><output data-slot="m" aria-live="polite">—</output></td><td>tấn</td></tr>
                </tbody>
              </table>
              <div class="xl-formula" data-slot="formula"></div>
              <p class="help">Ô xanh: nhập số đo. Chiều cao phần đo được: đo từ miệng bồn xuống bề mặt trong bồn (phần trống), đơn vị cm.
                Chọn bồn để lấy sẵn thể tích, đường kính và tỉ trọng của bồn.</p>
            </div>
            <div data-slot="out" aria-live="polite"></div>
          </div>
        </section>`;
    },
    mount(root) {
      const tools = () => {
        const t = S.tank ? KN.store.tank(S.tank) : null;
        root.querySelector('[data-slot="tools"]').innerHTML = t
          ? html`<button type="button" class="btn btn-ghost" data-action="barem" data-tank="${t.id}">${icon('table')}Barem bồn ${t.code}</button>
              <button type="button" class="btn btn-primary" data-action="measure" data-tank="${t.id}">${icon('measure')}Ghi đo mức bồn ${t.code}</button>`
          : '';
      };
      const run = () => compute(root);
      root.querySelector('#k-tank').addEventListener('change', (e) => {
        S.tank = e.target.value;
        const t = KN.store.tank(S.tank);
        if (t) {
          prefill(t);
          ['V', 'D', 'd'].forEach((n) => { root.querySelector(`#k-${n}`).value = S[n]; });
          root.querySelector('#k-h').focus();
        }
        tools();
        run();
      });
      const update = KN.ui.debounce(run, 120);
      root.querySelector('.xl-sheet').addEventListener('input', (e) => {
        if (!e.target.name || !(e.target.name in S)) return;
        S[e.target.name] = e.target.value;
        update();
      });
      tools();
      run();
    },
  };
})();
