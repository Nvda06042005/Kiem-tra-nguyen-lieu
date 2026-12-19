/*
 * KovaNano — Trang Tiêu thụ theo ngày: chọn bồn + bấm lịch "Từ ngày" – "Đến ngày" → bồn đã dùng bao nhiêu trong
 * khoảng đó (VD bồn 101 từ 01/12 đến 19/12 đã dùng 1.250 kg). Đã dùng = tổng các phiếu Xuất dùng đã ghi.
 * Bảng theo ngày, theo bồn và ma trận ngày × bồn; khoảng dài gộp theo tuần / tháng cho dễ xem.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, empty, tankName } = KN.ui;
  const S = { range: { preset: '30d' }, tank: '', tab: 'day' };
  const TABS = [['day', 'Theo ngày'], ['tank', 'Theo bồn'], ['matrix', 'Ma trận ngày × bồn']];

  function compute() {
    const st = KN.store;
    const kf = st.keyOf();
    const { from, to } = KN.ui.rangeNow(S.range);
    let tanks = st.tanksSorted();
    if (S.tank) tanks = tanks.filter((t) => t.id === S.tank);
    const { per, total } = st.ledgers(tanks.map((t) => t.id), from, to);
    const todayKey = kf(Date.now());
    const sum = (arr, f) => arr.reduce((a, d) => a + d[f], 0);
    const byTank = tanks.map((t) => {
      const L = per.get(t.id);
      const o = {
        t,
        open: L.length ? L[0].open : 0, close: L.length ? L[L.length - 1].close : 0,
        refill: sum(L, 'refill'), usage: sum(L, 'usage'), adj: sum(L, 'adj'),
        meas: sum(L, 'init') + sum(L, 'measVar'),
        refillCount: sum(L, 'refillCount'), usageCount: sum(L, 'usageCount'),
      };
      o.active = L.some((d) => d.usage > 1e-6 || d.refill > 0 || Math.abs(d.adj) > 1e-6 || Math.abs(d.init) > 1e-6 || Math.abs(d.measVar) > 1e-6);
      return o;
    });
    return { from, to, todayKey, tanks, per, total, byTank };
  }

  /** Gộp sổ ngày theo tuần (bắt đầu thứ Hai) hoặc theo tháng khi khoảng thời gian dài. */
  function group(total, by) {
    const out = [];
    for (const d of total) {
      let key;
      if (by === 'month') key = d.key.slice(0, 8) + '01';
      else key = C.addDays(d.key, -((C.keyToDate(d.key).getDay() + 6) % 7));
      let w = out[out.length - 1];
      if (!w || w.key !== key) { w = { key, last: d.key, usage: 0, usageCount: 0, refill: 0, refillCount: 0, n: 0 }; out.push(w); }
      w.usage += d.usage; w.usageCount += d.usageCount; w.refill += d.refill; w.refillCount += d.refillCount; w.n++; w.last = d.key;
    }
    return out;
  }
  const monthDays = (key) => { const d = C.keyToDate(key); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };

  function drawChart(root, D) {
    const el = root.querySelector('[data-slot="chart"]');
    if (!el) return;
    const sub = root.querySelector('[data-slot="chart-sub"]');
    const n = D.total.length;
    if (n > 92) {
      const by = n > 400 ? 'month' : 'week';
      const W = group(D.total, by);
      const fullOf = (w) => (by === 'month' ? w.n === monthDays(w.key) : w.n === 7);
      const unit = by === 'month' ? 'tháng' : 'tuần';
      KN.charts.barChart(el, {
        height: 240, unit: 'kg', ariaLabel: `Đã dùng theo ${unit}`,
        data: W.map((w) => ({
          label: by === 'month' ? `${w.key.slice(5, 7)}/${w.key.slice(2, 4)}` : fmt.dayShort(w.key),
          value: w.usage,
          partial: !fullOf(w) || w.last >= D.todayKey,
          tipTitle: by === 'month'
            ? `Tháng ${w.key.slice(5, 7)}/${w.key.slice(0, 4)}${fullOf(w) ? '' : ' (không trọn tháng)'}`
            : `Tuần ${fmt.dayKey(w.key)} – ${fmt.dayKey(w.last)}${w.n < 7 ? ' (không trọn tuần)' : ''}`,
          tip: [{ value: fmt.kg(w.usage), label: `đã dùng (${w.usageCount} phiếu xuất)` }, { value: fmt.kg(w.refill), label: `nạp vào (${w.refillCount} lần)` }],
        })),
      });
      sub.textContent = by === 'month'
        ? 'kg/tháng · khoảng thời gian dài nên gộp theo tháng · cột nhạt là tháng chưa trọn'
        : 'kg/tuần · khoảng thời gian dài nên gộp theo tuần (bắt đầu thứ Hai) · cột nhạt là tuần chưa trọn';
      return;
    }
    KN.charts.barChart(el, {
      height: 240, unit: 'kg', ariaLabel: 'Đã dùng theo ngày',
      data: D.total.map((d) => ({
        label: fmt.dayShort(d.key), value: d.usage, partial: d.key === D.todayKey,
        tipTitle: `${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === D.todayKey ? ' (đang trong ngày)' : ''}`,
        tip: [
          { value: fmt.kg(d.usage), label: `đã dùng (${d.usageCount} phiếu xuất)` },
          { value: fmt.kg(d.refill), label: `nạp vào (${d.refillCount} lần)` },
        ],
      })),
    });
    sub.textContent = 'kg/ngày · tổng các phiếu xuất dùng · cột nhạt là hôm nay (chưa hết ngày)';
  }

  /** Câu trả lời ngắn: bồn nào, từ ngày nào đến ngày nào, đã dùng bao nhiêu. */
  function answer(D) {
    const used = D.total.reduce((a, d) => a + d.usage, 0);
    const n = D.total.reduce((a, d) => a + d.usageCount, 0);
    const t = S.tank ? KN.store.tank(S.tank) : null;
    return html`
      <div class="cs-answer">
        ${icon('calendar')}
        <p><strong>${t ? `Bồn ${tankName(t)}` : 'Tất cả bồn'}</strong> từ <strong>${fmt.dayKey(D.from)}</strong> đến <strong>${fmt.dayKey(D.to)}</strong>
          đã dùng <strong class="cs-big">${fmt.kg(used, 1)}</strong> <span class="muted">(${fmt.n(used / 1000, 3)} tấn · ${fmt.n(n, 0)} phiếu xuất dùng)</span></p>
      </div>`;
  }

  function tiles(D) {
    const used = D.total.reduce((a, d) => a + d.usage, 0);
    const refill = D.total.reduce((a, d) => a + d.refill, 0);
    const nRef = D.total.reduce((a, d) => a + d.refillCount, 0);
    const peak = D.total.reduce((p, d) => (d.usage > (p ? p.usage : -Infinity) ? d : p), null);
    return html`
      <div class="tile"><div class="tile-label">Tổng đã dùng</div><div class="tile-value">${fmt.kg(used, 0)}</div><div class="tile-sub">${D.total.length} ngày · ${D.tanks.length} bồn</div></div>
      <div class="tile"><div class="tile-label">Ngày dùng nhiều nhất</div><div class="tile-value">${peak && peak.usage > 0 ? fmt.kg(peak.usage, 0) : '—'}</div><div class="tile-sub">${peak && peak.usage > 0 ? `${fmt.weekday(peak.key)} ${fmt.dayKey(peak.key)}` : ''}</div></div>
      <div class="tile"><div class="tile-label">Tổng nạp vào</div><div class="tile-value">${fmt.kg(refill, 0)}</div><div class="tile-sub">${nRef} lần nạp</div></div>`;
  }

  const n1 = (v) => (Math.abs(v) < 1e-9 ? html`<span class="zero">0</span>` : fmt.n(v, 1));
  const s1 = (v) => (Math.abs(v) < 1e-9 ? html`<span class="zero">0</span>` : fmt.signed(v, '', 1));

  function dayTable(D) {
    const rows = [...D.total].reverse();
    const sum = (f) => D.total.reduce((a, d) => a + d[f], 0);
    const meas = (d) => d.init + d.measVar;
    return html`<div class="table-wrap scroll-y"><table class="data">
      <caption class="sr-only">Sổ theo ngày</caption>
      <thead><tr><th>Ngày</th><th class="num">Tồn đầu</th><th class="num">Nạp</th><th class="num">Đã dùng</th><th class="num">Điều chỉnh</th><th class="num" title="Lần đo đầu tiên (ghi tồn đầu) và chênh lệch khi đo lại">Đo mức ±</th><th class="num">Tồn cuối</th></tr></thead>
      <tbody>${rows.map((d) => html`<tr class="${d.key === D.todayKey ? 'row-today' : ''}">
        <td class="nowrap">${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === D.todayKey ? html` <span class="muted small">(hôm nay)</span>` : ''}</td>
        <td class="num">${fmt.n(d.open, 1)}</td><td class="num">${n1(d.refill)}</td><td class="num strong">${n1(d.usage)}</td>
        <td class="num">${s1(d.adj)}</td><td class="num">${s1(meas(d))}</td><td class="num">${fmt.n(d.close, 1)}</td></tr>`)}</tbody>
      <tfoot><tr><th scope="row">Cả kỳ</th><td class="num">${fmt.n(D.total.length ? D.total[0].open : 0, 1)}</td>
        <td class="num">${n1(sum('refill'))}</td><td class="num strong">${n1(sum('usage'))}</td><td class="num">${s1(sum('adj'))}</td>
        <td class="num">${s1(sum('init') + sum('measVar'))}</td><td class="num">${fmt.n(D.total.length ? D.total[D.total.length - 1].close : 0, 1)}</td></tr></tfoot>
    </table></div>`;
  }

  function tankTable(D) {
    const rows = [...D.byTank].sort((a, b) => b.usage - a.usage || a.t.code.localeCompare(b.t.code, 'vi', { numeric: true }));
    const sum = (f) => rows.reduce((a, o) => a + o[f], 0);
    return html`<div class="table-wrap scroll-y"><table class="data">
      <caption class="sr-only">Đã dùng theo bồn trong kỳ</caption>
      <thead><tr><th>Bồn</th><th class="num">Tồn đầu kỳ</th><th class="num">Nạp</th><th class="num">Đã dùng</th><th class="num">Số phiếu xuất</th><th class="num">Điều chỉnh</th><th class="num">Đo mức ±</th><th class="num">Tồn cuối kỳ</th></tr></thead>
      <tbody>${rows.map((o) => html`<tr class="${o.active ? '' : 'row-dim'}">
        <td><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a>${C.tankLabel(o.t) ? html` <span class="muted">${C.tankLabel(o.t)}</span>` : ''}</td>
        <td class="num">${fmt.n(o.open, 1)}</td><td class="num">${n1(o.refill)}</td><td class="num strong">${n1(o.usage)}</td><td class="num">${fmt.n(o.usageCount, 0)}</td>
        <td class="num">${s1(o.adj)}</td><td class="num">${s1(o.meas)}</td><td class="num">${fmt.n(o.close, 1)}</td></tr>`)}</tbody>
      <tfoot><tr><th scope="row">Tổng ${rows.length} bồn</th><td class="num">${fmt.n(sum('open'), 1)}</td>
        <td class="num">${n1(sum('refill'))}</td><td class="num strong">${n1(sum('usage'))}</td><td class="num">${fmt.n(sum('usageCount'), 0)}</td>
        <td class="num">${s1(sum('adj'))}</td><td class="num">${s1(sum('meas'))}</td><td class="num">${fmt.n(sum('close'), 1)}</td></tr></tfoot>
    </table></div>`;
  }

  function matrixCols(D) {
    return D.byTank.filter((o) => D.per.get(o.t.id).some((d) => d.usage > 1e-6));
  }

  function matrixTable(D) {
    const cols = matrixCols(D);
    if (!cols.length) return empty('Chưa dùng', 'Không bồn nào có phiếu xuất dùng trong khoảng thời gian này.');
    const idx = new Map(D.total.map((d, i) => [d.key, i]));
    const days = [...D.total].reverse();
    return html`<div class="table-wrap matrix scroll-y"><table class="data compact">
      <caption class="sr-only">Đã dùng (kg) theo ngày và theo bồn</caption>
      <thead><tr><th class="sticky-col">Ngày</th>${cols.map((o) => html`<th class="num"><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a></th>`)}<th class="num">Tổng</th></tr></thead>
      <tbody>${days.map((d) => {
        const i = idx.get(d.key);
        return html`<tr class="${d.key === D.todayKey ? 'row-today' : ''}"><th scope="row" class="sticky-col nowrap">${fmt.weekday(d.key)} ${fmt.dayShort(d.key)}</th>${cols.map((o) => {
          const v = D.per.get(o.t.id)[i].usage;
          return html`<td class="num">${v < 0.05 ? '' : fmt.n(v, 1)}</td>`;
        })}<td class="num strong">${fmt.n(d.usage, 1)}</td></tr>`;
      })}</tbody>
      <tfoot><tr><th scope="row" class="sticky-col">Tổng</th>${cols.map((o) => html`<td class="num">${fmt.n(o.usage, 1)}</td>`)}<td class="num strong">${fmt.n(D.total.reduce((a, d) => a + d.usage, 0), 1)}</td></tr></tfoot>
    </table></div>`;
  }

  function exportAll() {
    const D = compute();
    const range = `${fmt.dayKey(D.from)} – ${fmt.dayKey(D.to)}`;
    const t = S.tank ? KN.store.tank(S.tank) : null;
    const scope = t ? `Bồn ${tankName(t)}` : 'Tất cả bồn';
    const note = `${scope} · Khoảng: ${range} · Đã dùng = tổng phiếu xuất dùng · Xuất lúc ${fmt.dt(Date.now())}`;
    const num = (h, w = 13, d = 1) => ({ header: h, type: 'number', decimals: d, width: w });
    const cols = matrixCols(D);
    const idx = new Map(D.total.map((d, i) => [d.key, i]));
    KN.ui.exportXlsx(`Tieu_thu_${D.from}_${D.to}.xlsx`, [
      {
        name: 'Theo ngày', title: 'ĐÃ DÙNG THEO NGÀY', note,
        columns: [{ header: 'Ngày', type: 'date', width: 12 }, { header: 'Thứ', type: 'text', width: 6 }, num('Tồn đầu (kg)'), num('Nạp (kg)'), num('Đã dùng (kg)'), num('Điều chỉnh (kg)'), num('Đo mức ± (kg)', 14), num('Tồn cuối (kg)'), num('Số lần nạp', 10, 0), num('Số phiếu xuất', 11, 0)],
        rows: D.total.map((d) => [C.keyToDate(d.key), fmt.weekday(d.key), d.open, d.refill, d.usage, d.adj, d.init + d.measVar, d.close, d.refillCount, d.usageCount]),
      },
      {
        name: 'Theo bồn', title: 'ĐÃ DÙNG THEO BỒN', note,
        columns: [{ header: 'Bồn', type: 'text', width: 9 }, { header: 'Tên gọi', type: 'text', width: 9 }, num('Tồn đầu kỳ (kg)', 15), num('Nạp (kg)'), num('Đã dùng (kg)'), num('Số phiếu xuất', 11, 0), num('Điều chỉnh (kg)'), num('Đo mức ± (kg)', 14), num('Tồn cuối kỳ (kg)', 15)],
        rows: D.byTank.map((o) => [o.t.code, C.tankLabel(o.t), o.open, o.refill, o.usage, o.usageCount, o.adj, o.meas, o.close]),
      },
      {
        name: 'Ma trận', title: 'ĐÃ DÙNG (kg) THEO NGÀY × BỒN', note,
        columns: [{ header: 'Ngày', type: 'date', width: 12 }, ...cols.map((o) => num(o.t.code, 9)), num('Tổng', 12)],
        rows: D.total.map((d) => [C.keyToDate(d.key), ...cols.map((o) => D.per.get(o.t.id)[idx.get(d.key)].usage), d.usage]),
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
            <div class="field field-inline"><label for="cs-tank">Bồn</label><select id="cs-tank">${KN.ui.tankOptions(S.tank, { all: true })}</select></div>
            ${KN.ui.rangeControls(S.range, 'cs')}
            <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button></div>
          </div>
          <div data-slot="answer" aria-live="polite"></div>
        </section>
        <section class="tiles" data-slot="tiles" aria-label="Tổng hợp đã dùng"></section>
        <section class="card">
          <header class="card-head"><div><h2>Đã dùng</h2><p class="card-sub" data-slot="chart-sub"></p></div></header>
          <div class="chart" data-slot="chart"></div>
        </section>
        <section class="card">
          <div class="tabs" role="tablist" aria-label="Kiểu bảng">
            ${TABS.map(([k, l]) => html`<button type="button" role="tab" class="tab" id="cs-tab-${k}" data-tab="${k}" aria-selected="${String(S.tab === k)}" aria-controls="cs-panel" tabindex="${S.tab === k ? 0 : -1}">${l}</button>`)}
          </div>
          <div id="cs-panel" role="tabpanel" data-slot="table" tabindex="0"></div>
          <p class="muted small formula">Đã dùng = tổng các phiếu Xuất dùng. Tồn cuối = Tồn đầu + Nạp − Đã dùng ± Điều chỉnh ± Đo mức
            (Đo mức ±: lần đo đầu tiên ghi tồn đầu của bồn và phần chênh lệch khi đo lại so với sổ).</p>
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
        root.querySelector('[data-slot="answer"]').innerHTML = answer(D);
        root.querySelector('[data-slot="tiles"]').innerHTML = tiles(D);
        drawChart(root, D);
        drawTable();
      };
      this._draw = draw;
      KN.ui.bindRange(root, S.range, draw);
      root.querySelector('#cs-tank').addEventListener('change', (e) => { S.tank = e.target.value; draw(); });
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
