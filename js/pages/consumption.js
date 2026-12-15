/* KovaNano — Trang Tiêu thụ theo ngày (sổ cân đối ngày, theo bồn, ma trận ngày × bồn) */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, empty } = KN.ui;
  const S = { range: { preset: '30d' }, tank: '', material: '', tab: 'day' };
  const TABS = [['day', 'Theo ngày'], ['tank', 'Theo bồn'], ['matrix', 'Ma trận ngày × bồn']];

  function compute() {
    const st = KN.store;
    const kf = st.keyOf();
    const { from, to } = KN.ui.resolveRange(S.range, kf, st.firstKey());
    let tanks = st.tanksSorted();
    if (S.tank) tanks = tanks.filter((t) => t.id === S.tank);
    if (S.material) tanks = tanks.filter((t) => t.materialId === S.material);
    const { per, total } = st.ledgers(tanks.map((t) => t.id), from, to);
    const todayKey = kf(Date.now());
    const done = total.filter((d) => d.key < todayKey);
    const sum = (arr, f) => arr.reduce((a, d) => a + d[f], 0);
    const byTank = tanks.map((t) => {
      const L = per.get(t.id);
      const doneL = L.filter((d) => d.key < todayKey);
      const o = {
        t, m: st.material(t.materialId),
        open: L.length ? L[0].open : 0, close: L.length ? L[L.length - 1].close : 0,
        init: sum(L, 'init'), refill: sum(L, 'refill'), usage: sum(L, 'usage'), adj: sum(L, 'adj'),
        measVar: sum(L, 'measVar'), consumption: sum(L, 'consumption'), loss: sum(L, 'loss'),
        refillCount: sum(L, 'refillCount'), usageCount: sum(L, 'usageCount'),
      };
      o.avg = doneL.length ? sum(doneL, 'consumption') / doneL.length : null;
      o.lossPct = o.usage > 0 ? (o.loss / o.usage) * 100 : null;
      o.active = L.some((d) => Math.abs(d.consumption) > 1e-6 || d.refill > 0 || Math.abs(d.adj) > 1e-6 || Math.abs(d.init) > 1e-6);
      return o;
    });
    return { from, to, todayKey, tanks, per, total, done, byTank };
  }

  /** Gộp theo tuần (bắt đầu thứ Hai) khi khoảng thời gian dài. */
  function weekly(total) {
    const out = [];
    for (const d of total) {
      const dt = C.keyToDate(d.key);
      const wd = (dt.getDay() + 6) % 7;
      const wk = C.addDays(d.key, -wd);
      let w = out[out.length - 1];
      if (!w || w.key !== wk) { w = { key: wk, last: d.key, consumption: 0, usage: 0, refill: 0, refillCount: 0, n: 0 }; out.push(w); }
      w.consumption += d.consumption; w.usage += d.usage; w.refill += d.refill; w.refillCount += d.refillCount; w.n++; w.last = d.key;
    }
    return out;
  }

  function drawChart(root, D) {
    const el = root.querySelector('[data-slot="chart"]');
    if (!el) return;
    const long = D.total.length > 92;
    const avg = D.done.length ? D.done.reduce((a, d) => a + d.consumption, 0) / D.done.length : null;
    if (long) {
      const W = weekly(D.total);
      const full = W.filter((w) => w.n === 7);
      const wavg = full.length ? full.reduce((a, w) => a + w.consumption, 0) / full.length : null;
      KN.charts.barChart(el, {
        height: 240, unit: 'kg', ariaLabel: 'Tiêu thụ theo tuần',
        refLine: wavg != null ? { value: wavg, label: `TB/tuần: ${fmt.kg(wavg, 0)}` } : null,
        data: W.map((w) => ({
          label: fmt.dayShort(w.key), value: w.consumption, partial: w.n < 7 || w.last >= D.todayKey,
          tipTitle: `Tuần ${fmt.dayKey(w.key)} – ${fmt.dayKey(w.last)}${w.n < 7 ? ' (không trọn tuần)' : ''}`,
          tip: [{ value: fmt.kg(w.consumption), label: 'tiêu thụ thực tế' }, { value: fmt.kg(w.refill), label: `nạp vào (${w.refillCount} lần)` }],
        })),
      });
      root.querySelector('[data-slot="chart-sub"]').textContent = 'kg/tuần · khoảng thời gian dài nên gộp theo tuần (bắt đầu thứ Hai) · cột nhạt là tuần chưa trọn';
      return;
    }
    KN.charts.barChart(el, {
      height: 240, unit: 'kg', ariaLabel: 'Tiêu thụ thực tế theo ngày',
      refLine: avg != null ? { value: avg, label: `TB ${D.done.length} ngày: ${fmt.kg(avg, 0)}` } : null,
      data: D.total.map((d) => ({
        label: fmt.dayShort(d.key), value: d.consumption, partial: d.key === D.todayKey,
        tipTitle: `${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === D.todayKey ? ' (đang trong ngày)' : ''}`,
        tip: [
          { value: fmt.kg(d.consumption), label: 'tiêu thụ thực tế' },
          { value: fmt.kg(d.usage), label: `xuất đã ghi (${d.usageCount} lần)` },
          ...(Math.abs(d.measVar) > 1e-6 ? [{ value: fmt.signed(d.measVar, 'kg'), label: 'chênh lệch đo' }] : []),
          { value: fmt.kg(d.refill), label: `nạp vào (${d.refillCount} lần)` },
        ],
      })),
    });
    root.querySelector('[data-slot="chart-sub"]').textContent = 'kg/ngày · tiêu thụ thực tế = xuất đã ghi − chênh lệch đo · cột nhạt là hôm nay (chưa hết ngày)';
  }

  function tiles(D) {
    const tot = D.total.reduce((a, d) => a + d.consumption, 0);
    const usage = D.total.reduce((a, d) => a + d.usage, 0);
    const loss = D.total.reduce((a, d) => a + d.loss, 0);
    const refill = D.total.reduce((a, d) => a + d.refill, 0);
    const nRef = D.total.reduce((a, d) => a + d.refillCount, 0);
    const avg = D.done.length ? D.done.reduce((a, d) => a + d.consumption, 0) / D.done.length : null;
    const peak = D.total.reduce((p, d) => (d.consumption > (p ? p.consumption : -Infinity) ? d : p), null);
    return html`
      <div class="tile"><div class="tile-label">Tổng tiêu thụ thực tế</div><div class="tile-value">${fmt.kg(tot, 0)}</div><div class="tile-sub">${D.total.length} ngày · ${D.tanks.length} bồn</div></div>
      <div class="tile"><div class="tile-label">Trung bình mỗi ngày</div><div class="tile-value">${avg == null ? '—' : fmt.kg(avg, 0)}</div><div class="tile-sub">${D.done.length} ngày đã kết thúc (không tính hôm nay)</div></div>
      <div class="tile"><div class="tile-label">Ngày dùng nhiều nhất</div><div class="tile-value">${peak && peak.consumption > 0 ? fmt.kg(peak.consumption, 0) : '—'}</div><div class="tile-sub">${peak && peak.consumption > 0 ? `${fmt.weekday(peak.key)} ${fmt.dayKey(peak.key)}` : ''}</div></div>
      <div class="tile"><div class="tile-label">Hao hụt / chưa ghi nhận</div><div class="tile-value">${fmt.signed(loss, 'kg', 0)}</div><div class="tile-sub">${usage > 0 ? `${fmt.signed((loss / usage) * 100, '%', 2)} so với lượng xuất đã ghi` : 'Từ chênh lệch khi đo kiểm'}</div></div>
      <div class="tile"><div class="tile-label">Tổng nạp vào</div><div class="tile-value">${fmt.kg(refill, 0)}</div><div class="tile-sub">${nRef} lần nạp</div></div>`;
  }

  const n1 = (v) => (Math.abs(v) < 1e-9 ? html`<span class="zero">0</span>` : fmt.n(v, 1));
  const s1 = (v) => (Math.abs(v) < 1e-9 ? html`<span class="zero">0</span>` : fmt.signed(v, '', 1));

  function dayTable(D) {
    const hasInit = D.total.some((d) => Math.abs(d.init) > 1e-9);
    const rows = [...D.total].reverse();
    const sum = (f) => D.total.reduce((a, d) => a + d[f], 0);
    return html`<div class="table-wrap scroll-y"><table class="data">
      <caption class="sr-only">Sổ cân đối theo ngày</caption>
      <thead><tr><th>Ngày</th><th class="num">Tồn đầu</th>${hasInit ? html`<th class="num">Khởi tạo</th>` : ''}<th class="num">Nạp</th><th class="num">Xuất đã ghi</th><th class="num">Điều chỉnh</th><th class="num">Chênh lệch đo</th><th class="num">Tiêu thụ thực tế</th><th class="num">Tồn cuối</th></tr></thead>
      <tbody>${rows.map((d) => html`<tr class="${d.key === D.todayKey ? 'row-today' : ''}">
        <td class="nowrap">${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === D.todayKey ? html` <span class="muted small">(hôm nay)</span>` : ''}</td>
        <td class="num">${fmt.n(d.open, 1)}</td>${hasInit ? html`<td class="num">${n1(d.init)}</td>` : ''}
        <td class="num">${n1(d.refill)}</td><td class="num">${n1(d.usage)}</td><td class="num">${s1(d.adj)}</td><td class="num">${s1(d.measVar)}</td>
        <td class="num strong">${n1(d.consumption)}</td><td class="num">${fmt.n(d.close, 1)}</td></tr>`)}</tbody>
      <tfoot><tr><th scope="row">Cả kỳ</th><td class="num">${fmt.n(D.total.length ? D.total[0].open : 0, 1)}</td>${hasInit ? html`<td class="num">${n1(sum('init'))}</td>` : ''}
        <td class="num">${n1(sum('refill'))}</td><td class="num">${n1(sum('usage'))}</td><td class="num">${s1(sum('adj'))}</td><td class="num">${s1(sum('measVar'))}</td>
        <td class="num strong">${n1(sum('consumption'))}</td><td class="num">${fmt.n(D.total.length ? D.total[D.total.length - 1].close : 0, 1)}</td></tr></tfoot>
    </table></div>`;
  }

  function tankTable(D) {
    const rows = [...D.byTank].sort((a, b) => b.consumption - a.consumption || a.t.code.localeCompare(b.t.code, 'vi', { numeric: true }));
    const hasInit = rows.some((o) => Math.abs(o.init) > 1e-9);
    const sum = (f) => rows.reduce((a, o) => a + o[f], 0);
    const usage = sum('usage');
    return html`<div class="table-wrap scroll-y"><table class="data">
      <caption class="sr-only">Tiêu thụ theo bồn trong kỳ</caption>
      <thead><tr><th>Bồn</th><th>Nguyên liệu</th><th class="num">Tồn đầu kỳ</th>${hasInit ? html`<th class="num">Khởi tạo</th>` : ''}<th class="num">Nạp</th><th class="num">Xuất đã ghi</th><th class="num">Điều chỉnh</th><th class="num">Chênh lệch đo</th><th class="num">Tiêu thụ thực tế</th><th class="num">TB/ngày</th><th class="num">Hao hụt</th><th class="num">Tồn cuối kỳ</th></tr></thead>
      <tbody>${rows.map((o) => html`<tr class="${o.active ? '' : 'row-dim'}">
        <td><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a></td><td>${o.m ? o.m.name : html`<span class="muted">—</span>`}</td>
        <td class="num">${fmt.n(o.open, 1)}</td>${hasInit ? html`<td class="num">${n1(o.init)}</td>` : ''}
        <td class="num">${n1(o.refill)}</td><td class="num">${n1(o.usage)}</td><td class="num">${s1(o.adj)}</td><td class="num">${s1(o.measVar)}</td>
        <td class="num strong">${n1(o.consumption)}</td><td class="num">${o.avg == null ? '—' : fmt.n(o.avg, 1)}</td>
        <td class="num">${o.lossPct == null ? '—' : fmt.signed(o.lossPct, '%', 2)}</td><td class="num">${fmt.n(o.close, 1)}</td></tr>`)}</tbody>
      <tfoot><tr><th scope="row" colspan="2">Tổng ${rows.length} bồn</th><td class="num">${fmt.n(sum('open'), 1)}</td>${hasInit ? html`<td class="num">${n1(sum('init'))}</td>` : ''}
        <td class="num">${n1(sum('refill'))}</td><td class="num">${n1(usage)}</td><td class="num">${s1(sum('adj'))}</td><td class="num">${s1(sum('measVar'))}</td>
        <td class="num strong">${n1(sum('consumption'))}</td><td class="num">${D.done.length ? fmt.n(D.done.reduce((a, d) => a + d.consumption, 0) / D.done.length, 1) : '—'}</td>
        <td class="num">${usage > 0 ? fmt.signed((sum('loss') / usage) * 100, '%', 2) : '—'}</td><td class="num">${fmt.n(sum('close'), 1)}</td></tr></tfoot>
    </table></div>`;
  }

  function matrixCols(D) {
    return D.byTank.filter((o) => D.per.get(o.t.id).some((d) => Math.abs(d.consumption) > 1e-6));
  }

  function matrixTable(D) {
    const cols = matrixCols(D);
    if (!cols.length) return empty('Không có tiêu thụ', 'Không bồn nào có tiêu thụ trong khoảng thời gian này.');
    const idx = new Map(D.total.map((d, i) => [d.key, i]));
    const days = [...D.total].reverse();
    return html`<div class="table-wrap matrix scroll-y"><table class="data compact">
      <caption class="sr-only">Tiêu thụ thực tế (kg) theo ngày và theo bồn</caption>
      <thead><tr><th class="sticky-col">Ngày</th>${cols.map((o) => html`<th class="num" title="${o.m ? o.m.name : ''}"><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a></th>`)}<th class="num">Tổng</th></tr></thead>
      <tbody>${days.map((d) => {
        const i = idx.get(d.key);
        return html`<tr class="${d.key === D.todayKey ? 'row-today' : ''}"><th scope="row" class="sticky-col nowrap">${fmt.weekday(d.key)} ${fmt.dayShort(d.key)}</th>${cols.map((o) => {
          const v = D.per.get(o.t.id)[i].consumption;
          return html`<td class="num">${Math.abs(v) < 0.05 ? '' : fmt.n(v, 1)}</td>`;
        })}<td class="num strong">${fmt.n(d.consumption, 1)}</td></tr>`;
      })}</tbody>
      <tfoot><tr><th scope="row" class="sticky-col">Tổng</th>${cols.map((o) => html`<td class="num">${fmt.n(o.consumption, 1)}</td>`)}<td class="num strong">${fmt.n(D.total.reduce((a, d) => a + d.consumption, 0), 1)}</td></tr></tfoot>
    </table></div>`;
  }

  function exportAll() {
    const D = compute();
    const range = `${fmt.dayKey(D.from)} – ${fmt.dayKey(D.to)}`;
    const scope = S.tank ? `Bồn ${(KN.store.tank(S.tank) || {}).code || ''}` : S.material ? `Nguyên liệu ${(KN.store.material(S.material) || {}).name || ''}` : 'Tất cả bồn';
    const note = `${scope} · Khoảng: ${range} · Tiêu thụ thực tế = Xuất đã ghi − Chênh lệch đo · Xuất lúc ${fmt.dt(Date.now())}`;
    const num = (h, w = 13, d = 1) => ({ header: h, type: 'number', decimals: d, width: w });
    const cols = matrixCols(D);
    const idx = new Map(D.total.map((d, i) => [d.key, i]));
    KN.ui.exportXlsx(`Tieu_thu_${D.from}_${D.to}.xlsx`, [
      {
        name: 'Theo ngày', title: 'SỔ CÂN ĐỐI NGUYÊN LIỆU THEO NGÀY', note,
        columns: [{ header: 'Ngày', type: 'date', width: 12 }, { header: 'Thứ', type: 'text', width: 6 }, num('Tồn đầu (kg)'), num('Khởi tạo (kg)'), num('Nạp (kg)'), num('Xuất đã ghi (kg)', 15), num('Điều chỉnh (kg)'), num('Chênh lệch đo (kg)', 16), num('Tiêu thụ thực tế (kg)', 18), num('Tồn cuối (kg)'), num('Số lần nạp', 10, 0), num('Số lần xuất', 10, 0)],
        rows: D.total.map((d) => [C.keyToDate(d.key), fmt.weekday(d.key), d.open, d.init, d.refill, d.usage, d.adj, d.measVar, d.consumption, d.close, d.refillCount, d.usageCount]),
      },
      {
        name: 'Theo bồn', title: 'TIÊU THỤ NGUYÊN LIỆU THEO BỒN', note,
        columns: [{ header: 'Bồn', type: 'text', width: 9 }, { header: 'Nguyên liệu', type: 'text', width: 26 }, num('Tồn đầu kỳ (kg)', 15), num('Khởi tạo (kg)'), num('Nạp (kg)'), num('Xuất đã ghi (kg)', 15), num('Điều chỉnh (kg)'), num('Chênh lệch đo (kg)', 16), num('Tiêu thụ thực tế (kg)', 18), num('TB/ngày (kg)'), num('Hao hụt (%)', 11, 2), num('Tồn cuối kỳ (kg)', 15)],
        rows: D.byTank.map((o) => [o.t.code, o.m ? o.m.name : '', o.open, o.init, o.refill, o.usage, o.adj, o.measVar, o.consumption, o.avg, o.lossPct, o.close]),
      },
      {
        name: 'Ma trận', title: 'TIÊU THỤ THỰC TẾ (kg) THEO NGÀY × BỒN', note,
        columns: [{ header: 'Ngày', type: 'date', width: 12 }, ...cols.map((o) => num(o.t.code, 9)), num('Tổng', 12)],
        rows: D.total.map((d) => [C.keyToDate(d.key), ...cols.map((o) => D.per.get(o.t.id)[idx.get(d.key)].consumption), d.consumption]),
      },
    ]);
  }

  KN.pages.consumption = {
    title: 'Tiêu thụ theo ngày',
    render(param, query) {
      if (query && query.tank != null) S.tank = query.tank;
      if (query && query.tab) S.tab = query.tab;
      return html`
        <section class="card filters">
          <div class="toolbar">
            ${KN.ui.rangeControls(S.range, 'cs')}
            <div class="field field-inline"><label for="cs-tank">Bồn</label><select id="cs-tank">${KN.ui.tankOptions(S.tank, { all: true })}</select></div>
            <div class="field field-inline"><label for="cs-mat">Nguyên liệu</label><select id="cs-mat">${KN.ui.materialOptions(S.material, { all: true })}</select></div>
            <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button></div>
          </div>
        </section>
        <section class="tiles" data-slot="tiles" aria-label="Tổng hợp tiêu thụ"></section>
        <section class="card">
          <header class="card-head"><div><h2>Tiêu thụ thực tế</h2><p class="card-sub" data-slot="chart-sub"></p></div></header>
          <div class="chart" data-slot="chart"></div>
        </section>
        <section class="card">
          <div class="tabs" role="tablist" aria-label="Kiểu bảng">
            ${TABS.map(([k, l]) => html`<button type="button" role="tab" class="tab" id="cs-tab-${k}" data-tab="${k}" aria-selected="${String(S.tab === k)}" aria-controls="cs-panel" tabindex="${S.tab === k ? 0 : -1}">${l}</button>`)}
          </div>
          <div id="cs-panel" role="tabpanel" data-slot="table" tabindex="0"></div>
          <p class="muted small formula">Tiêu thụ thực tế = Xuất đã ghi − Chênh lệch đo = Tồn đầu + Khởi tạo + Nạp ± Điều chỉnh − Tồn cuối. Chênh lệch đo âm nghĩa là thực tế ít hơn sổ sách (hao hụt, rò rỉ, xuất chưa ghi hoặc sai số đo).</p>
        </section>`;
    },
    mount(root) {
      let D = null;
      const drawTable = () => {
        const panel = root.querySelector('[data-slot="table"]');
        panel.setAttribute('aria-labelledby', 'cs-tab-' + S.tab);
        panel.innerHTML = S.tab === 'tank' ? tankTable(D) : S.tab === 'matrix' ? matrixTable(D) : dayTable(D);
      };
      const draw = () => {
        D = compute();
        root.querySelector('[data-slot="tiles"]').innerHTML = tiles(D);
        drawChart(root, D);
        drawTable();
      };
      this._draw = draw;
      KN.ui.bindRange(root, S.range, draw);
      root.querySelector('#cs-tank').addEventListener('change', (e) => { S.tank = e.target.value; draw(); });
      root.querySelector('#cs-mat').addEventListener('change', (e) => { S.material = e.target.value; draw(); });
      root.querySelector('[data-act="xlsx"]').addEventListener('click', exportAll);
      const tabs = [...root.querySelectorAll('[data-tab]')];
      const select = (b, focus) => {
        S.tab = b.dataset.tab;
        tabs.forEach((x) => { x.setAttribute('aria-selected', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
        if (focus) b.focus();
        drawTable();
      };
      tabs.forEach((b, i) => {
        b.addEventListener('click', () => select(b));
        b.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            select(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length], true);
          }
        });
      });
      draw();
    },
    update() { if (this._draw) this._draw(); },
  };
})();
