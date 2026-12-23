/*
 * KovaNano — Trang Tiêu thụ theo ngày: chọn bồn trước (hàng nút 101, 102, …), rồi bấm lịch "Từ ngày" – "Đến ngày"
 * → bồn đó đã dùng bao nhiêu mỗi ngày và cả khoảng (VD bồn 101 từ 01/12 đến 19/12 đã dùng 1.250 kg).
 * Đã dùng = tổng các phiếu Xuất dùng đã ghi. Khoảng dài thì biểu đồ gộp theo tuần / tháng cho dễ xem.
 * Bảng theo ngày bấm tên cột để sắp xếp tăng dần / giảm dần. Cuối trang là bảng lịch sử tiêu thụ tất cả bồn (mọi phiếu Xuất dùng của
 * mọi bồn, khoảng ngày riêng), xem được cả khi chưa chọn bồn.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, tankName, empty } = KN.ui;
  const S = { range: { preset: '30d' }, tank: '', sort: { k: 'day', dir: -1 } };
  const COLS = [
    { k: 'day', label: 'Ngày' },
    { k: 'open', label: 'Tồn đầu', num: true },
    { k: 'refill', label: 'Nạp', num: true },
    { k: 'usage', label: 'Đã dùng', num: true },
    { k: 'adj', label: 'Điều chỉnh', num: true },
    { k: 'meas', label: 'Đo mức ±', num: true, title: 'Lần đo đầu tiên (ghi tồn đầu) và chênh lệch khi đo lại — bấm để sắp xếp' },
    { k: 'close', label: 'Tồn cuối', num: true },
  ];
  const WORDS = { day: ['cũ → mới', 'mới → cũ'], ts: ['cũ → mới', 'mới → cũ'], tank: ['A → Z', 'Z → A'] };
  const dayGet = (d, k) => (k === 'day' ? d.key : k === 'meas' ? d.init + d.measVar : d[k]);
  const headActions = (t) => html`<button type="button" class="btn" data-action="usage" data-tank="${t.id}">${icon('usage')}Xuất dùng</button>`;

  /** Sổ theo ngày của bồn đang chọn trong khoảng đang chọn. */
  function compute(t) {
    const st = KN.store;
    const { from, to } = KN.ui.rangeNow(S.range);
    const { total } = st.ledgers([t.id], from, to);
    return { t, from, to, todayKey: st.keyOf()(Date.now()), total };
  }

  /** Gộp sổ ngày theo tuần (bắt đầu thứ Hai) hoặc theo tháng khi khoảng thời gian dài. */
  function group(total, by) {
    const out = [];
    for (const d of total) {
      const key = by === 'month' ? d.key.slice(0, 8) + '01' : C.addDays(d.key, -((C.keyWeekday(d.key) + 6) % 7));
      let w = out[out.length - 1];
      if (!w || w.key !== key) { w = { key, last: d.key, usage: 0, usageCount: 0, refill: 0, refillCount: 0, n: 0 }; out.push(w); }
      w.usage += d.usage; w.usageCount += d.usageCount; w.refill += d.refill; w.refillCount += d.refillCount; w.n++; w.last = d.key;
    }
    return out;
  }

  function drawChart(root, D) {
    const el = root.querySelector('[data-slot="chart"]');
    if (!el) return;
    const sub = root.querySelector('[data-slot="chart-sub"]');
    const n = D.total.length;
    if (n > 92) {
      const by = n > 400 ? 'month' : 'week';
      const W = group(D.total, by);
      const fullOf = (w) => (by === 'month' ? w.n === C.daysInMonth(w.key) : w.n === 7);
      const unit = by === 'month' ? 'tháng' : 'tuần';
      KN.charts.barChart(el, {
        height: 240, unit: 'kg', ariaLabel: `Bồn ${C.tankRef(D.t)} đã dùng theo ${unit}`,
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
      height: 240, unit: 'kg', ariaLabel: `Bồn ${C.tankRef(D.t)} đã dùng theo ngày`,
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
    return html`
      <div class="cs-answer">
        ${icon('calendar')}
        <p><strong>Bồn ${tankName(D.t)}</strong> từ <strong>${fmt.dayKey(D.from)}</strong> đến <strong>${fmt.dayKey(D.to)}</strong>
          đã dùng <strong class="cs-big">${fmt.kg(used, 1)}</strong> <span class="muted">(${fmt.n(used / 1000, 3)} tấn · ${fmt.n(n, 0)} phiếu xuất dùng)</span></p>
      </div>`;
  }

  function tiles(D) {
    const used = D.total.reduce((a, d) => a + d.usage, 0);
    const nUse = D.total.reduce((a, d) => a + d.usageCount, 0);
    const refill = D.total.reduce((a, d) => a + d.refill, 0);
    const nRef = D.total.reduce((a, d) => a + d.refillCount, 0);
    const peak = D.total.reduce((p, d) => (d.usage > (p ? p.usage : -Infinity) ? d : p), null);
    return html`
      <div class="tile"><div class="tile-label">Tổng đã dùng</div><div class="tile-value">${fmt.kg(used, 0)}</div><div class="tile-sub">${D.total.length} ngày · ${fmt.n(nUse, 0)} phiếu xuất</div></div>
      <div class="tile"><div class="tile-label">Ngày dùng nhiều nhất</div><div class="tile-value">${peak && peak.usage > 0 ? fmt.kg(peak.usage, 0) : '—'}</div><div class="tile-sub">${peak && peak.usage > 0 ? `${fmt.weekday(peak.key)} ${fmt.dayKey(peak.key)}` : 'chưa có phiếu xuất dùng'}</div></div>
      <div class="tile"><div class="tile-label">Tổng nạp vào</div><div class="tile-value">${fmt.kg(refill, 0)}</div><div class="tile-sub">${nRef} lần nạp</div></div>`;
  }

  const n1 = (v) => (Math.abs(v) < 1e-9 ? html`<span class="zero">0</span>` : fmt.n(v, 1));
  const s1 = (v) => (Math.abs(v) < 1e-9 ? html`<span class="zero">0</span>` : fmt.signed(v, '', 1));

  function dayTable(D) {
    const rows = KN.ui.sortBy(D.total, S.sort, dayGet);
    const sum = (f) => D.total.reduce((a, d) => a + d[f], 0);
    return html`<div class="table-wrap scroll-y"><table class="data">
      <caption class="sr-only">Bồn ${C.tankRef(D.t)}: sổ theo ngày — bấm tên cột để sắp xếp</caption>
      <thead><tr>${COLS.map((c) => KN.ui.sortTh(c, S.sort))}</tr></thead>
      <tbody>${rows.map((d) => html`<tr class="${d.key === D.todayKey ? 'row-today' : ''}">
        <td class="nowrap">${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === D.todayKey ? html` <span class="muted small">(hôm nay)</span>` : ''}</td>
        <td class="num">${fmt.n(d.open, 1)}</td><td class="num">${n1(d.refill)}</td><td class="num strong">${n1(d.usage)}</td>
        <td class="num">${s1(d.adj)}</td><td class="num">${s1(dayGet(d, 'meas'))}</td><td class="num">${fmt.n(d.close, 1)}</td></tr>`)}</tbody>
      <tfoot><tr><th scope="row">Cả kỳ</th><td class="num">${fmt.n(D.total.length ? D.total[0].open : 0, 1)}</td>
        <td class="num">${n1(sum('refill'))}</td><td class="num strong">${n1(sum('usage'))}</td><td class="num">${s1(sum('adj'))}</td>
        <td class="num">${s1(sum('init') + sum('measVar'))}</td><td class="num">${fmt.n(D.total.length ? D.total[D.total.length - 1].close : 0, 1)}</td></tr></tfoot>
    </table></div>`;
  }

  /** Excel: đúng các cột của bảng "Theo ngày" (cùng thứ tự đang sắp xếp), các ô chỉ số ở phần đầu, dòng "Cả kỳ". */
  function exportDays() {
    const t = KN.store.tank(S.tank);
    if (!t) return;
    const D = compute(t);
    const sum = (k) => D.total.reduce((a, d) => a + d[k], 0);
    const used = sum('usage');
    const peak = D.total.reduce((p, d) => (d.usage > (p ? p.usage : -Infinity) ? d : p), null);
    const num = (h, extra) => ({ header: h, type: 'number', decimals: 1, width: 13, ...extra });
    KN.ui.exportXlsx(`Tieu_thu_bon_${KN.ui.tankFile(t)}_${D.from}_${D.to}.xlsx`, {
      title: 'Báo cáo tiêu thụ theo ngày',
      subtitle: `Bồn ${tankName(t)} · từ ngày ${fmt.dayKey(D.from)} đến ngày ${fmt.dayKey(D.to)}`,
      meta: [
        ['Bồn', tankName(t)],
        ['Kỳ báo cáo', `${fmt.dayKey(D.from)} – ${fmt.dayKey(D.to)} (${D.total.length} ngày)`],
        ['Tổng đã dùng', `${fmt.kg(used, 0)} · ${fmt.n(sum('usageCount'), 0)} phiếu xuất`],
        ['Ngày dùng nhiều nhất', peak && peak.usage > 0 ? `${fmt.weekday(peak.key)} ${fmt.dayKey(peak.key)} · ${fmt.kg(peak.usage, 0)}` : 'Chưa có phiếu xuất dùng'],
        ['Tổng nạp vào', `${fmt.kg(sum('refill'), 0)} · ${fmt.n(sum('refillCount'), 0)} lần nạp`],
      ],
    }, [{
      name: 'Theo ngày',
      section: 'Sổ theo ngày (kg)',
      note: `Đơn vị kg. Đã dùng = tổng các phiếu xuất dùng trong ngày. Sắp xếp: ${KN.ui.sortText(COLS, S.sort, WORDS)}.`,
      columns: [{ header: 'Ngày', type: 'text', width: 19 }, num('Tồn đầu'), num('Nạp'), num('Đã dùng'), num('Điều chỉnh', { signed: true }), num('Đo mức ±', { signed: true }), num('Tồn cuối')],
      rows: KN.ui.sortBy(D.total, S.sort, dayGet).map((d) => [
        `${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === D.todayKey ? ' (hôm nay)' : ''}`, d.open, d.refill, d.usage, d.adj, d.init + d.measVar, d.close,
      ]),
      totals: ['Cả kỳ', D.total.length ? D.total[0].open : 0, sum('refill'), used, sum('adj'), sum('init') + sum('measVar'),
        D.total.length ? D.total[D.total.length - 1].close : 0],
    }]);
  }

  /* ---------------- Lịch sử tiêu thụ tất cả bồn — mọi phiếu Xuất dùng của mọi bồn, khoảng ngày riêng ---------------- */
  const PAGE = 200;
  const SA = { range: { preset: '30d' }, limit: PAGE, sort: { k: 'ts', dir: -1 } };
  const SA_COLS = [
    { k: 'ts', label: 'Thời gian' },
    { k: 'tank', label: 'Bồn' },
    { k: 'kg', label: 'Đã dùng (kg)', num: true },
    { k: 'L', label: 'Thể tích (L)', num: true },
    { k: 'before', label: 'Tồn trước (kg)', num: true },
    { k: 'after', label: 'Tồn sau (kg)', num: true },
    { k: 'pct', label: 'Mức sau xuất', num: true },
  ];
  const saGet = (o, k) => (k === 'ts' ? Date.parse(o.x.ts) : k === 'tank' ? C.tankRef(o.t) : k === 'kg' ? o.kg : k === 'L' ? o.L
    : k === 'before' ? (o.r ? o.r.before : null) : k === 'after' ? (o.r ? o.r.after : null) : o.pctAfter);
  const tankText = (t) => [t.code, t.partName].filter(Boolean).join(' ');
  const tankCount = (rows) => new Set(rows.map((o) => o.t.id)).size;
  const sumOf = (rows, k) => rows.reduce((a, o) => a + o[k], 0);
  const delBtn = (x) => html`<button type="button" class="btn btn-sm btn-ghost" data-action="tx-delete" data-id="${x.id}" title="Xóa giao dịch">${icon('trash')}<span class="sr-only">Xóa giao dịch lúc ${fmt.dt(x.ts)}</span></button>`;

  /** Mọi phiếu Xuất dùng của mọi bồn trong khoảng đang chọn: kg đã dùng, lít, tồn trước / sau, mức sau xuất; xếp theo cột đang chọn. */
  function usageRows() {
    const st = KN.store;
    const res = KN.queryTx({ types: ['usage'], range: SA.range });
    res.rows.forEach((o) => {
      const dens = o.x.density || st.densityOf(o.t);
      const geo = st.geoOf(o.t);
      o.kg = o.r ? -o.r.delta : Math.abs(+o.x.qtyKg || 0);
      o.L = o.x.qtyL != null ? Math.abs(o.x.qtyL) : o.kg / dens;
      const capL = geo.valid ? geo.capacityL : 0;
      o.pctAfter = capL > 0 && o.r ? (o.r.after / dens / capL) * 100 : null;
    });
    res.rows = KN.ui.sortBy(res.rows, SA.sort, saGet, (a, b) => C.txCompare(b.x, a.x));
    return res;
  }

  function allCard() {
    return html`
      <section class="card all-card" data-slot="all" aria-labelledby="csa-title">
        <header class="card-head wrap"><div><h2 id="csa-title">Lịch sử tiêu thụ tất cả bồn</h2>
          <p class="card-sub">Mọi phiếu Xuất dùng của mọi bồn, mới nhất trước · khoảng ngày của bảng này chọn riêng ở đây</p></div></header>
        <div class="toolbar">
          ${KN.ui.rangeControls(SA.range, 'csa')}
          <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx-all">${icon('sheet')}Xuất Excel</button></div>
        </div>
        <div data-slot="all-body" aria-live="polite"></div>
      </section>`;
  }

  function allBody(res) {
    const { rows } = res;
    const kg = sumOf(rows, 'kg'), L = sumOf(rows, 'L');
    const shown = rows.slice(0, SA.limit);
    return html`
      <p class="log-sum">${icon('calendar')}<span><strong>Tất cả bồn</strong> từ <strong>${fmt.dayKey(res.from)}</strong> đến <strong>${fmt.dayKey(res.to)}</strong>:
        đã dùng <strong>${fmt.kg(kg, 1)}</strong> <span class="muted">(${fmt.n(kg / 1000, 3)} tấn)</span> · ${fmt.n(rows.length, 0)} phiếu xuất dùng${rows.length ? ` từ ${fmt.n(tankCount(rows), 0)} bồn` : ''}</span></p>
      ${rows.length
        ? html`<p class="muted small all-sort">${KN.ui.sortNote(SA_COLS, SA.sort, WORDS)}</p>
          <div class="table-wrap scroll-y"><table class="data">
            <caption class="sr-only">Lịch sử tiêu thụ tất cả bồn — bấm tên cột để sắp xếp</caption>
            <thead><tr>${SA_COLS.map((c) => KN.ui.sortTh(c, SA.sort))}<th class="actions"><span class="sr-only">Xóa</span></th></tr></thead>
            <tbody>${shown.map((o) => html`<tr>
              <td class="nowrap">${fmt.dt(o.x.ts)}</td>
              <td class="nowrap"><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a>${o.t.partName ? html` <span class="muted">${o.t.partName}</span>` : ''}</td>
              <td class="num strong">${fmt.n(o.kg, 1)}</td>
              <td class="num">${fmt.n(o.L, 1)}</td>
              <td class="num">${o.r ? fmt.n(o.r.before, 1) : '—'}</td>
              <td class="num">${o.r ? fmt.n(o.r.after, 1) : '—'}</td>
              <td class="num">${o.pctAfter == null ? '—' : fmt.pct(o.pctAfter)}</td>
              <td class="actions">${delBtn(o.x)}</td>
            </tr>`)}</tbody>
            <tfoot><tr><th scope="row" colspan="2">Tổng ${fmt.n(rows.length, 0)} phiếu · ${fmt.n(tankCount(rows), 0)} bồn</th><td class="num strong">${fmt.n(kg, 1)}</td><td class="num">${fmt.n(L, 1)}</td><td colspan="4"></td></tr></tfoot>
          </table></div>${shown.length < rows.length
            ? html`<div class="more-row"><span class="muted">Đang hiển thị ${fmt.n(shown.length, 0)}/${fmt.n(rows.length, 0)} dòng.</span><button type="button" class="btn btn-sm" data-act="more-all">Hiển thị thêm ${Math.min(PAGE, rows.length - shown.length)} dòng</button></div>`
            : ''}`
        : empty('Không có phiếu xuất dùng nào', 'Không bồn nào có phiếu xuất dùng trong khoảng thời gian đã chọn.')}`;
  }

  /** Excel: đúng các cột của bảng "Lịch sử tiêu thụ tất cả bồn" (cùng khoảng ngày, thứ tự đang sắp xếp), dòng tổng. */
  function exportAll() {
    const res = usageRows();
    const kg = sumOf(res.rows, 'kg'), L = sumOf(res.rows, 'L');
    KN.ui.exportXlsx(`Tieu_thu_tat_ca_bon_${res.from}_${res.to}.xlsx`, {
      title: 'Báo cáo tiêu thụ tất cả bồn',
      subtitle: `Tất cả bồn · từ ngày ${fmt.dayKey(res.from)} đến ngày ${fmt.dayKey(res.to)}`,
      meta: [
        ['Bồn', 'Tất cả bồn'],
        ['Kỳ báo cáo', `${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)}`],
        ['Số phiếu xuất dùng', `${fmt.n(res.rows.length, 0)} phiếu · ${fmt.n(tankCount(res.rows), 0)} bồn`],
        ['Tổng đã dùng', `${fmt.kg(kg, 1)} (${fmt.n(kg / 1000, 3)} tấn)`],
        ['Tổng thể tích', `${fmt.L(L, 0)} (${fmt.n(L / 1000, 2)} m³)`],
      ],
    }, [{
      name: 'Tiêu thụ',
      section: 'Các phiếu xuất dùng của mọi bồn',
      note: `Đã dùng = khối lượng ghi trên phiếu Xuất dùng. Sắp xếp: ${KN.ui.sortText(SA_COLS, SA.sort, WORDS)}.`,
      columns: [
        { header: 'Thời gian', type: 'datetime', width: 17 },
        { header: 'Bồn', type: 'text', width: 12 },
        { header: 'Đã dùng (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 13 },
        { header: 'Tồn trước (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Tồn sau (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Mức sau xuất', type: 'number', decimals: 1, pct: true, width: 12 },
      ],
      rows: res.rows.map((o) => [new Date(o.x.ts), tankText(o.t), o.kg, o.L, o.r ? o.r.before : null, o.r ? o.r.after : null, o.pctAfter]),
      totals: [`Tổng ${fmt.n(res.rows.length, 0)} phiếu`, `${fmt.n(tankCount(res.rows), 0)} bồn`, kg, L, null, null, null],
      empty: 'Không bồn nào có phiếu xuất dùng trong khoảng thời gian đã chọn.',
    }]);
  }

  KN.pages.consumption = {
    title: 'Tiêu thụ theo ngày',
    render(param, query) {
      const t = query && query.tank ? KN.store.unit(query.tank) : null;
      S.tank = t ? t.id : '';
      SA.limit = PAGE;
      return html`
        <section class="card pick-card">
          <header class="card-head"><div><h2>Chọn bồn</h2><p class="card-sub">${t ? 'Đang xem bồn được tô đậm · bấm bồn khác để đổi' : 'Bấm một bồn để xem bồn đó đã dùng bao nhiêu mỗi ngày'}</p></div></header>
          ${KN.ui.tankPicker(S.tank, (x) => '#/consumption?tank=' + encodeURIComponent(x.id))}
        </section>
        ${t ? html`
          ${KN.ui.tankHeadSlot(t, headActions(t))}
          <section class="card filters">
            <div class="toolbar">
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
            <header class="card-head wrap"><h2>Theo ngày</h2><span class="muted small" data-slot="sort-note"></span></header>
            <div data-slot="table"></div>
            <p class="muted small formula">Đã dùng = tổng các phiếu Xuất dùng. Tồn cuối = Tồn đầu + Nạp − Đã dùng ± Điều chỉnh ± Đo mức
              (Đo mức ±: lần đo đầu tiên ghi tồn đầu của bồn và phần chênh lệch khi đo lại so với sổ).</p>
          </section>` : ''}
        ${allCard()}`;
    },
    mount(root) {
      // Bảng tất cả bồn: khoảng ngày, sắp xếp, "Hiển thị thêm", Excel riêng (không lẫn với phần của bồn đang chọn)
      const card = root.querySelector('[data-slot="all"]');
      const allBox = card.querySelector('[data-slot="all-body"]');
      const drawAll = () => KN.ui.keepFocus(allBox, () => { allBox.innerHTML = allBody(usageRows()); });
      this._drawAll = drawAll;
      KN.ui.bindRange(card, SA.range, () => { SA.limit = PAGE; drawAll(); });
      card.querySelector('[data-act="xlsx-all"]').addEventListener('click', exportAll);
      allBox.addEventListener('click', (e) => {
        if (e.target.closest('[data-act="more-all"]')) { SA.limit += PAGE; drawAll(); return; }
        const b = e.target.closest('[data-sort]');
        if (!b) return;
        KN.ui.toggleSort(SA.sort, b.dataset.sort);
        drawAll();
      });
      drawAll();

      if (!KN.store.tank(S.tank)) return;
      const filters = root.querySelector('section.filters');
      const tableBox = root.querySelector('[data-slot="table"]');
      let D = null;
      const drawTable = () => {
        root.querySelector('[data-slot="sort-note"]').textContent = KN.ui.sortNote(COLS, S.sort, WORDS);
        tableBox.innerHTML = dayTable(D);
      };
      const draw = () => {
        const t = KN.store.tank(S.tank);
        if (!t) return;
        D = compute(t);
        KN.ui.refreshTankHead(root, t, headActions(t));
        root.querySelector('[data-slot="answer"]').innerHTML = answer(D);
        root.querySelector('[data-slot="tiles"]').innerHTML = tiles(D);
        drawChart(root, D);
        drawTable();
      };
      this._draw = draw;
      KN.ui.bindRange(filters, S.range, draw);
      filters.querySelector('[data-act="xlsx"]').addEventListener('click', exportDays);
      tableBox.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sort]');
        if (!b || !D) return;
        KN.ui.toggleSort(S.sort, b.dataset.sort);
        KN.ui.keepFocus(tableBox, drawTable);
      });
      draw();
    },
    update() {
      if (this._drawAll) this._drawAll();
      const t = KN.store.unit(S.tank); // mã vừa được thêm / xóa bồn ở máy khác thì id của bồn đổi theo
      if (!this._draw || !t) return;
      S.tank = t.id;
      this._draw();
    },
    unmount() { this._draw = null; this._drawAll = null; },
  };
})();
