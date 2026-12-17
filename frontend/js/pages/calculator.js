/* KovaNano — Trang Tính bồn: quy đổi chiều cao ↔ thể tích ↔ khối lượng, lập barem */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, raw } = KN.ui;

  const S = {
    from: '',
    g: { shape: 'hcyl', D: 2000, L: 4000, heads: 'ellip21', H: 1500, W: 1000, bottom: 'flat', coneH: 300, coneD: 0, dishZ: 0, headZ: 0, table: [] },
    density: 1,
    mode: 'h',
    value: '',
    step: 50,
  };
  const MODES = [
    ['h', 'Chiều cao (mm)', 'Chiều cao chất lỏng tính từ đáy bồn'],
    ['u', 'Khoảng trống (mm)', 'Đo từ đỉnh bồn (điểm cao nhất bên trong) xuống mặt chất lỏng'],
    ['v', 'Thể tích (L)', 'Thể tích chất lỏng'],
    ['m', 'Khối lượng (kg)', 'Khối lượng chất lỏng (theo KLR)'],
    ['p', '% dung tích', 'Phần trăm dung tích toàn phần'],
  ];

  /** geoFields dùng chung với form bồn → đổi tiền tố id để không trùng khi mở hộp thoại. */
  const fields = (g) => raw(String(KN.forms.geoFields(g)).replace(/(id|for)="g-/g, '$1="c-'));

  function formulaHtml(g, geo) {
    const p = geo.parts || {};
    const unit = html`<p class="muted small">Đơn vị: kích thước tính bằng mm → thể tích mm³ ÷ 1.000.000 = lít. Khối lượng (kg) = thể tích (L) × KLR (kg/L).</p>`;
    if (g.shape === 'vcyl') {
      const body = html`<li>Phần thân trụ (trên đáy): <code>V = π·R²·(h − h<sub>đ</sub>)</code>, R = D/2, h<sub>đ</sub> = độ sâu đáy.</li>`;
      if (p.bottom === 'cone') {
        return html`<ul class="formula-list">
          <li>Phần đáy côn (nón cụt, h ≤ h<sub>c</sub>): <code>V = π·[r₀²·h + r₀·k·h² + k²·h³/3]</code>, với r₀ = bán kính cửa xả, <code>k = (R − r₀)/h<sub>c</sub></code>.</li>
          ${body}</ul>${unit}`;
      }
      if (p.bottomH > 0) {
        return html`<ul class="formula-list">
          <li>Phần đáy elip/bán cầu (nửa ellipsoid, h ≤ z): <code>V = π·R²·h²·(3z − h)/(3z²)</code>; z = D/4 (elip 2:1), z = D/2 (bán cầu) hoặc độ sâu tự nhập.</li>
          ${body}</ul>${unit}`;
      }
      return html`<ul class="formula-list"><li>Trụ đứng đáy phẳng: <code>V = π·R²·h</code>, R = D/2.</li></ul>${unit}`;
    }
    if (g.shape === 'hcyl') {
      return html`<ul class="formula-list">
        <li>Thân trụ nằm ngang (diện tích viên phân × chiều dài): <code>V = L·[R²·arccos((R − h)/R) − (R − h)·√(2Rh − h²)]</code></li>
        <li>Mỗi đầu bồn: <code>V = C·(π/6)·h²·(3R − h)</code>; C = 0 (phẳng), 0,5 (elip 2:1), 1 (bán cầu), 0,30939 (chỏm cầu ASME F&amp;D, gần đúng), 2z/D (elip tự nhập độ sâu z).</li>
        <li>Tổng: <code>V(h) = V<sub>thân</sub> + 2·V<sub>đầu</sub></code>. Kiểm tra: V(h) + V(D − h) = dung tích toàn phần.</li></ul>${unit}`;
    }
    if (g.shape === 'rect') return html`<ul class="formula-list"><li>Hình hộp: <code>V = L·W·h</code></li></ul>${unit}`;
    return html`<ul class="formula-list">
      <li>Nội suy tuyến tính giữa hai dòng barem kề nhau (h₁, V₁) và (h₂, V₂): <code>V = V₁ + (V₂ − V₁)·(h − h₁)/(h₂ − h₁)</code></li>
      <li>Quy đổi ngược (thể tích → chiều cao) cũng nội suy tuyến tính trên cùng bảng.</li></ul>
      <p class="muted small">Barem lấy từ biên bản kiểm định/hiệu chuẩn bồn (dung tích theo chiều cao) là chính xác nhất cho bồn thực tế bị méo, nghiêng hoặc có chi tiết bên trong.</p>`;
  }

  function solve(geo) {
    const v = C.parseNumber(S.value);
    if (!geo.valid || !Number.isFinite(v)) return null;
    const d = S.density > 0 ? S.density : 1;
    let h, V;
    switch (S.mode) {
      case 'h': h = v; break;
      case 'u': h = geo.maxH - v; break;
      case 'v': V = v; break;
      case 'm': V = v / d; break;
      case 'p': V = (geo.capacityL * v) / 100; break;
      default: return null;
    }
    let err = '';
    if (v < 0) err = 'Giá trị không được âm.';
    else if (h != null && (h < -1e-9 || h > geo.maxH + 1e-9)) err = `Chiều cao phải trong khoảng 0 – ${fmt.n(geo.maxH, 0)} mm.`;
    else if (V != null && V > geo.capacityL * 1.000001) err = `Vượt dung tích bồn (${fmt.L(geo.capacityL)}).`;
    if (err) return { err };
    if (h == null) h = geo.heightAt(V);
    if (V == null) V = geo.volumeAt(h);
    return { h, V, kg: V * d, pct: (V / geo.capacityL) * 100, ull: geo.maxH - h };
  }

  function resultHtml(geo, r) {
    if (!geo.valid) return html`<div class="callout tone-critical">${icon('alert')}<div>${geo.errors.map((e) => html`<div>${e}</div>`)}</div></div>`;
    const fake = { geo, tank: { code: 'đang tính', maxFillPct: 95, lowPct: 20, critPct: 10 }, hasData: !!(r && !r.err), status: 'ok', heightMm: r && !r.err ? r.h : 0, pct: r && !r.err ? r.pct : 0 };
    return html`
      <div class="calc-visual">
        ${KN.charts.tankSvg(fake, { size: 'lg', w: 300, h: 230, marks: false })}
        <dl class="kv">
          <div><dt>Dung tích toàn phần</dt><dd><strong>${fmt.L(geo.capacityL)}</strong> · ${fmt.n(geo.capacityL / 1000, 3)} m³</dd></div>
          <div><dt>Khối lượng khi đầy</dt><dd>${fmt.kg(geo.capacityL * S.density)}</dd></div>
          <div><dt>Chiều cao tối đa (trong lòng bồn)</dt><dd>${fmt.mm(geo.maxH)}</dd></div>
          ${geo.shape !== 'table' ? html`<div><dt>Thể tích / 1 mm ở giữa bồn</dt><dd>${fmt.L(geo.volumeAt(geo.maxH / 2 + 0.5) - geo.volumeAt(geo.maxH / 2 - 0.5), 3)}</dd></div>` : ''}
          <div><dt>Mức 95% dung tích</dt><dd>cao ${fmt.mm(geo.heightAt(geo.capacityL * 0.95))} · ${fmt.L(geo.capacityL * 0.95, 0)}</dd></div>
        </dl>
      </div>
      ${r && r.err ? html`<div class="callout tone-warning">${icon('alert')}<div>${r.err}</div></div>` : ''}
      ${r && !r.err
        ? html`<div class="calc-strip big">
            <div><span>Chiều cao</span><strong>${fmt.mm(r.h)}</strong><em>khoảng trống ${fmt.mm(r.ull)}</em></div>
            <div><span>Thể tích</span><strong>${fmt.L(r.V)}</strong><em>${fmt.n(r.V / 1000, 3)} m³</em></div>
            <div><span>Khối lượng</span><strong>${fmt.kg(r.kg)}</strong><em>KLR ${fmt.n(S.density, 3)} kg/L</em></div>
            <div><span>% dung tích</span><strong>${fmt.pct(r.pct, 2)}</strong><em>còn trống ${fmt.L(geo.capacityL - r.V, 0)}</em></div>
          </div>`
        : ''}`;
  }

  function baremHtml(geo) {
    if (!geo.valid) return html`<p class="muted">Nhập kích thước hợp lệ để lập barem.</p>`;
    const rows = KN.forms.baremRows(geo, S.step, S.density);
    return html`<div class="table-wrap tall"><table class="data compact">
      <caption class="sr-only">Barem chiều cao → thể tích</caption>
      <thead><tr><th class="num">Chiều cao (mm)</th><th class="num">Thể tích (L)</th><th class="num">% dung tích</th><th class="num">L / mm tại mức</th><th class="num">Khối lượng (kg)</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td class="num">${fmt.n(r[0], 0)}</td><td class="num">${fmt.n(r[1], 1)}</td><td class="num">${fmt.n(r[2], 2)}</td><td class="num">${fmt.n(r[3], 3)}</td><td class="num">${fmt.n(r[4], 1)}</td></tr>`)}</tbody>
    </table></div>
    <p class="muted small">${rows.length} dòng · bước ${S.step} mm.</p>`;
  }

  KN.pages.calculator = {
    title: 'Tính bồn',
    render() {
      return html`
        <div class="calc-layout">
          <section class="card">
            <header class="card-head"><div><h2>Kích thước bồn</h2><p class="card-sub">Kích thước bên trong (mm). Có thể lấy từ bồn đã cấu hình.</p></div></header>
            <form class="calc-form" data-slot="form" autocomplete="off">
              <div class="field">
                <label for="c-from">Lấy kích thước từ bồn</label>
                <select id="c-from"><option value="">— Nhập tay —</option>${KN.ui.tankOptions(S.from, { onlyValid: true })}</select>
              </div>
              <div data-geo data-slot="geo">${fields(S.g)}</div>
              <div class="form-grid">
                <div class="field">
                  <label for="c-mat">Nguyên liệu</label>
                  <select id="c-mat">${html`<option value="">— Tự nhập KLR —</option>`}${KN.store.materials().map((m) => html`<option value="${m.id}" data-d="${m.density}">${m.code} — ${m.name}</option>`)}</select>
                </div>
                <div class="field">
                  <label for="c-den">Khối lượng riêng (kg/L)</label>
                  <input id="c-den" type="text" inputmode="decimal" value="${KN.forms.fnum(S.density)}">
                </div>
              </div>
            </form>
          </section>
          <section class="card">
            <header class="card-head"><h2>Quy đổi</h2></header>
            <fieldset class="seg-field">
              <legend>Biết giá trị nào?</legend>
              <div class="segmented">${MODES.map(([v, l]) => html`<label class="seg"><input type="radio" name="c-mode" value="${v}" ${S.mode === v ? 'checked' : ''}><span>${l.replace(/ \(.*\)/, '')}</span></label>`)}</div>
            </fieldset>
            <div class="field">
              <label for="c-val" data-slot="val-label"></label>
              <input id="c-val" type="text" inputmode="decimal" value="${S.value}" placeholder="Nhập số">
              <div class="help" data-slot="val-help"></div>
            </div>
            <div data-slot="result" aria-live="polite"></div>
          </section>
        </div>
        <div class="grid-2 wide-left">
          <section class="card">
            <header class="card-head wrap">
              <div><h2>Barem (bảng chiều cao → thể tích)</h2><p class="card-sub">Lập từ công thức hình học; dùng để tra nhanh khi đo bằng thước.</p></div>
              <div class="head-tools">
                <div class="field field-inline"><label for="c-step">Bước</label>
                  <select id="c-step">${[1, 5, 10, 20, 50, 100].map((s) => html`<option value="${s}" ${S.step === s ? 'selected' : ''}>${s} mm</option>`)}</select></div>
                <button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button>
              </div>
            </header>
            <div data-slot="barem"></div>
          </section>
          <section class="card">
            <header class="card-head"><h2>Công thức áp dụng</h2></header>
            <div data-slot="formula"></div>
            <p class="small"><a href="#/guide">Xem giải thích chi tiết trong Hướng dẫn ${icon('chevronRight')}</a></p>
          </section>
        </div>`;
    },
    mount(root) {
      const form = root.querySelector('[data-slot="form"]');
      form.addEventListener('submit', (e) => e.preventDefault()); // Enter trong ô nhập không tải lại trang
      const geoNow = () => C.geometry(S.g);
      const drawResult = () => {
        const geo = geoNow();
        const md = MODES.find((m) => m[0] === S.mode);
        root.querySelector('[data-slot="val-label"]').textContent = md[1];
        root.querySelector('[data-slot="val-help"]').textContent = md[2] + (S.mode === 'u' && geo.valid ? ` · chiều cao tham chiếu = ${fmt.mm(geo.maxH)}` : '');
        root.querySelector('[data-slot="result"]').innerHTML = resultHtml(geo, solve(geo));
      };
      const drawBarem = () => { root.querySelector('[data-slot="barem"]').innerHTML = baremHtml(geoNow()); };
      const drawAll = () => {
        drawResult();
        drawBarem();
        root.querySelector('[data-slot="formula"]').innerHTML = formulaHtml(S.g, geoNow());
      };
      const onGeo = KN.ui.debounce(() => {
        const g = KN.forms.readGeo(form);
        delete g._bad;
        S.g = { ...S.g, ...g };
        drawAll();
      }, 150);
      KN.forms.bindGeo(form, onGeo);
      root.querySelector('#c-from').addEventListener('change', (e) => {
        S.from = e.target.value;
        const t = KN.store.tank(S.from);
        if (!t) return;
        S.g = { shape: t.shape, D: t.D, H: t.H, L: t.L, W: t.W, bottom: t.bottom, coneH: t.coneH, coneD: t.coneD, dishZ: t.dishZ, heads: t.heads, headZ: t.headZ, table: t.table || [] };
        S.density = KN.store.densityOf(t);
        root.querySelector('#c-den').value = KN.forms.fnum(S.density);
        const ms = root.querySelector('#c-mat');
        ms.value = t.materialId && KN.store.material(t.materialId) ? t.materialId : '';
        form.querySelector('[data-slot="geo"]').innerHTML = fields(S.g);
        KN.forms.syncGeo(form);
        drawAll();
      });
      root.querySelector('#c-mat').addEventListener('change', (e) => {
        const m = KN.store.material(e.target.value);
        if (!m) return;
        S.density = m.density;
        root.querySelector('#c-den').value = KN.forms.fnum(m.density);
        drawAll();
      });
      root.querySelector('#c-den').addEventListener('input', KN.ui.debounce((e) => {
        const d = C.parseNumber(e.target.value);
        S.density = d > 0 ? d : 1;
        drawAll();
      }, 150));
      root.querySelectorAll('[name="c-mode"]').forEach((r) => r.addEventListener('change', () => {
        S.mode = r.value;
        S.value = '';
        root.querySelector('#c-val').value = '';
        root.querySelector('#c-val').focus();
        drawResult();
      }));
      root.querySelector('#c-val').addEventListener('input', KN.ui.debounce((e) => { S.value = e.target.value; drawResult(); }, 120));
      root.querySelector('#c-step').addEventListener('change', (e) => { S.step = +e.target.value; drawBarem(); });
      root.querySelector('[data-act="xlsx"]').addEventListener('click', () => {
        const geo = geoNow();
        if (!geo.valid) { KN.ui.toast('warning', 'Kích thước chưa hợp lệ.'); return; }
        const t = KN.store.tank(S.from);
        const name = t ? `BỒN ${t.code}` : 'BỒN TỰ NHẬP';
        KN.forms.exportBarem(`BAREM ${name} — chiều cao → thể tích`, geo, S.step, S.density, `Barem_${t ? t.code : 'tu_nhap'}_${KN.ui.stamp()}.xlsx`);
      });
      drawAll();
    },
  };
})();
