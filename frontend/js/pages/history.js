/*
 * KovaNano — Trang Lịch sử nạp (chọn bồn trước → các lần nạp của riêng bồn đó, có lịch từ ngày – đến ngày; cuối trang là bảng
 * lịch sử nạp tất cả bồn, có khoảng ngày riêng) và Nhật ký giao dịch (mọi bồn, có bộ lọc). Bấm tên cột để sắp xếp tăng dần,
 * bấm lần nữa để giảm dần.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, empty, txChip, tankName } = KN.ui;
  const PAGE = 200;
  /** Chữ chỉ chiều sắp xếp theo kiểu cột (thời gian / chữ / số). */
  const WORDS = { ts: ['cũ → mới', 'mới → cũ'], type: ['A → Z', 'Z → A'], tank: ['A → Z', 'Z → A'] };
  const newestFirst = (a, b) => C.txCompare(b.x, a.x);

  /** Lọc giao dịch theo khoảng ngày sản xuất, loại, bồn, từ khóa → mới nhất trước. */
  function query({ types, range, tank, q }) {
    const st = KN.store;
    const kf = st.keyOf();
    const { from, to } = KN.ui.resolveRange(range, kf, st.firstKey());
    const idx = st.rowIndex();
    const needle = (q || '').trim().toLowerCase();
    const out = [];
    for (const x of st.txAll()) {
      if (types && !types.includes(x.type)) continue;
      const t = st.tankOf(x);
      if (!t || (tank && t.id !== tank)) continue;
      const k = kf(x.ts);
      if (k < from || k > to) continue;
      if (needle) {
        // Số mẻ, sản phẩm, lý do, số lô, nhà cung cấp, chứng từ, ghi chú: phiếu mới không còn ô nhập, chỉ giao dịch cũ có (hiện ở cột "Chi tiết")
        const hay = [t.code, C.tankLabel(t), x.batchNo, x.product, x.reason, x.lot, x.supplier, x.docNo, x.note].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(needle)) continue;
      }
      out.push({ x, t, r: idx.get(x), k });
    }
    out.sort(newestFirst);
    return { rows: out, from, to };
  }

  const delBtn = (x) => html`<button type="button" class="btn btn-sm btn-ghost" data-action="tx-delete" data-id="${x.id}" title="Xóa giao dịch">${icon('trash')}<span class="sr-only">Xóa giao dịch lúc ${fmt.dt(x.ts)}</span></button>`;
  const more = (shown, total, act = 'more') => (total > shown
    ? html`<div class="more-row"><span class="muted">Đang hiển thị ${fmt.n(shown, 0)}/${fmt.n(total, 0)} dòng.</span><button type="button" class="btn btn-sm" data-act="${act}">Hiển thị thêm ${Math.min(PAGE, total - shown)} dòng</button></div>`
    : '');
  /** Ô Bồn trong bảng nhiều bồn: mã bồn (bấm để mở bồn) + tên bồn của mã gồm nhiều bồn (VD "117 6m3"). */
  const tankCell = (t) => html`<td class="nowrap"><a href="#/tank/${encodeURIComponent(t.id)}">${t.code}</a>${t.partName ? html` <span class="muted">${t.partName}</span>` : ''}</td>`;
  const tankText = (t) => [t.code, t.partName].filter(Boolean).join(' ');

  /** Bấm tên cột (nút data-sort) → đổi cách sắp xếp rồi vẽ lại, giữ tiêu điểm trên nút vừa bấm. */
  function bindSort(root, s, draw) {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sort]');
      if (!b || !root.contains(b)) return;
      KN.ui.toggleSort(s, b.dataset.sort);
      KN.ui.keepFocus(root, draw);
    });
  }

  /* ================================================================== *
   *  LỊCH SỬ NẠP — chọn bồn trước
   * ================================================================== */
  const R = { range: { preset: '30d' }, tank: '', limit: PAGE, sort: { k: 'ts', dir: -1 } };
  const rfActions = (t) => html`<button type="button" class="btn btn-primary" data-action="refill" data-tank="${t.id}">${icon('refill')}Ghi phiếu nạp</button>`;
  const RF_COLS = [
    { k: 'ts', label: 'Thời gian' },
    { k: 'kg', label: 'Lượng nạp (kg)', num: true },
    { k: 'pack', label: 'Quy cách', name: 'Quy cách nạp', title: 'Nạp theo quy cách (phuy, tote, bao jumbo) — bấm để xếp theo số phuy / tote / bao' },
    { k: 'L', label: 'Thể tích (L)', num: true },
    { k: 'before', label: 'Tồn trước (kg)', num: true },
    { k: 'after', label: 'Tồn sau (kg)', num: true },
    { k: 'pct', label: 'Mức sau nạp', num: true },
  ];
  const rfGet = (o, k) => (k === 'ts' ? Date.parse(o.x.ts) : k === 'kg' ? o.kg : k === 'L' ? o.L : k === 'pack' ? (o.pk ? o.pk.items : null)
    : k === 'before' ? (o.r ? o.r.before : null) : k === 'after' ? (o.r ? o.r.after : null) : o.pctAfter);

  /** Các lần nạp trong khoảng range của một bồn (tank) hoặc mọi bồn (tank = ''), kèm kg, lít, quy cách, mức sau nạp; xếp theo sort. */
  function refillRows(range, tank, sort, get) {
    const res = query({ types: ['refill'], range, tank });
    const st = KN.store;
    res.rows.forEach((o) => {
      const dens = o.x.density || st.densityOf(o.t);
      const geo = st.geoOf(o.t);
      o.kg = o.r ? o.r.delta : o.x.qtyKg;
      o.L = o.x.qtyL != null ? o.x.qtyL : o.kg / dens;
      o.pk = C.txPack(o.x); // nạp theo quy cách: số phuy / tote đã nhập
      o.packText = KN.ui.txPackText(o.x);
      const capL = geo.valid ? geo.capacityL : 0;
      o.pctAfter = capL > 0 && o.r ? (o.r.after / dens / capL) * 100 : null;
    });
    res.last = res.rows[0] || null; // mới nhất (trước khi xếp theo cột)
    res.rows = KN.ui.sortBy(res.rows, sort, get, newestFirst);
    return res;
  }
  const refillData = () => refillRows(R.range, R.tank, R.sort, rfGet);

  /** Lượng nạp theo ngày; khoảng dài gộp theo tuần (> 92 ngày) hoặc theo tháng (> 400 ngày). */
  function refillChart(root, rows, from, to) {
    const el = root.querySelector('[data-slot="chart"]');
    if (!el) return;
    const days = C.keyRange(from, to);
    const by = days.length > 400 ? 'month' : days.length > 92 ? 'week' : 'day';
    const keyOfDay = (k) => (by === 'month' ? k.slice(0, 8) + '01' : by === 'week' ? C.addDays(k, -((C.keyWeekday(k) + 6) % 7)) : k);
    const buckets = [];
    const per = new Map();
    for (const k of days) {
      const b = keyOfDay(k);
      if (!per.has(b)) { const o = { key: b, last: k, kg: 0, n: 0 }; per.set(b, o); buckets.push(o); }
      per.get(b).last = k;
    }
    for (const o of rows) { const d = per.get(keyOfDay(o.k)); if (d) { d.kg += o.kg; d.n++; } }
    const todayKey = KN.store.keyOf()(Date.now());
    root.querySelector('[data-slot="chart-sub"]').textContent = by === 'month'
      ? 'kg/tháng · khoảng dài nên gộp theo tháng'
      : by === 'week' ? 'kg/tuần · khoảng dài nên gộp theo tuần (bắt đầu thứ Hai)' : 'kg/ngày';
    KN.charts.barChart(el, {
      height: 200,
      unit: 'kg',
      ariaLabel: `Lượng nạp theo ${by === 'month' ? 'tháng' : by === 'week' ? 'tuần' : 'ngày'}`,
      data: buckets.map((b) => ({
        label: by === 'month' ? `${b.key.slice(5, 7)}/${b.key.slice(2, 4)}` : fmt.dayShort(b.key),
        value: b.kg,
        partial: b.last >= todayKey,
        tipTitle: by === 'month' ? `Tháng ${b.key.slice(5, 7)}/${b.key.slice(0, 4)}` : by === 'week' ? `Tuần ${fmt.dayKey(b.key)} – ${fmt.dayKey(b.last)}` : `${fmt.weekday(b.key)} ${fmt.dayKey(b.key)}`,
        tip: [{ value: fmt.kg(b.kg), label: `nạp vào (${b.n} lần)` }],
      })),
    });
  }

  /** Câu trả lời ngắn: bồn nào, từ ngày nào đến ngày nào, nạp mấy lần, bao nhiêu kg. */
  function refillAnswer(t, res) {
    const kg = res.rows.reduce((a, o) => a + o.kg, 0);
    return html`
      <div class="cs-answer">
        ${icon('calendar')}
        <p><strong>Bồn ${tankName(t)}</strong> từ <strong>${fmt.dayKey(res.from)}</strong> đến <strong>${fmt.dayKey(res.to)}</strong>
          nạp <strong>${fmt.n(res.rows.length, 0)} lần</strong>, tổng <strong class="cs-big">${fmt.kg(kg, 1)}</strong> <span class="muted">(${fmt.n(kg / 1000, 3)} tấn)</span></p>
      </div>`;
  }

  /** Tổng số phuy / tote / bao jumbo của các phiếu nạp theo quy cách (VD "48 phuy"); không có phiếu nào, hoặc lẫn nhiều loại → ''. */
  function packTotal(rows) {
    const pks = rows.map((o) => o.pk).filter(Boolean);
    if (!pks.length || pks.some((p) => p.type !== pks[0].type)) return '';
    return `${fmt.n(pks.reduce((a, p) => a + p.items, 0), 3)} ${C.packWord(pks[0].type)}`;
  }

  function refillBody(t, res) {
    const { rows } = res;
    const kg = rows.reduce((a, o) => a + o.kg, 0);
    const L = rows.reduce((a, o) => a + o.L, 0);
    const shown = rows.slice(0, R.limit);
    return html`
      <section class="tiles" aria-label="Tổng hợp lượng nạp">
        <div class="tile"><div class="tile-label">Số lần nạp</div><div class="tile-value">${fmt.n(rows.length, 0)}</div><div class="tile-sub">${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)}</div></div>
        <div class="tile"><div class="tile-label">Tổng khối lượng nạp</div><div class="tile-value">${fmt.kg(kg, 0)}</div><div class="tile-sub">TB ${fmt.kg(rows.length ? kg / rows.length : 0, 0)}/lần</div></div>
        <div class="tile"><div class="tile-label">Tổng thể tích nạp</div><div class="tile-value">${fmt.L(L, 0)}</div><div class="tile-sub">${fmt.n(L / 1000, 2)} m³</div></div>
        <div class="tile"><div class="tile-label">Lần nạp gần nhất</div><div class="tile-value tile-value-sm">${res.last ? html`<span class="nowrap">${fmt.date(res.last.x.ts)}</span> <span class="nowrap">${fmt.time(res.last.x.ts)}</span>` : '—'}</div><div class="tile-sub">${res.last ? fmt.kg(res.last.kg, 0) : 'không có trong khoảng này'}</div></div>
      </section>
      <section class="card">
        <header class="card-head"><div><h2>Lượng nạp</h2><p class="card-sub" data-slot="chart-sub"></p></div></header>
        <div class="chart" data-slot="chart"></div>
      </section>
      <section class="card">
        <header class="card-head wrap"><h2>Các lần nạp</h2><span class="muted small">${KN.ui.sortNote(RF_COLS, R.sort, WORDS)}</span></header>
        ${rows.length
          ? html`<div class="table-wrap scroll-y"><table class="data">
              <caption class="sr-only">Các lần nạp bồn ${C.tankRef(t)}</caption>
              <thead><tr>${RF_COLS.map((c) => KN.ui.sortTh(c, R.sort))}<th class="actions"><span class="sr-only">Xóa</span></th></tr></thead>
              <tbody>${shown.map((o) => html`<tr>
                <td class="nowrap">${fmt.dt(o.x.ts)}</td>
                <td class="num strong">${fmt.n(o.kg, 1)}</td>
                <td class="nowrap">${o.packText || html`<span class="muted">—</span>`}</td>
                <td class="num">${fmt.n(o.L, 1)}</td>
                <td class="num">${o.r ? fmt.n(o.r.before, 1) : '—'}</td>
                <td class="num">${o.r ? fmt.n(o.r.after, 1) : '—'}</td>
                <td class="num">${o.pctAfter == null ? '—' : fmt.pct(o.pctAfter)}</td>
                <td class="actions">${delBtn(o.x)}</td>
              </tr>`)}</tbody>
              <tfoot><tr><th scope="row">Tổng ${fmt.n(rows.length, 0)} lần nạp</th><td class="num strong">${fmt.n(kg, 1)}</td><td class="nowrap">${packTotal(rows)}</td><td class="num">${fmt.n(L, 1)}</td><td colspan="4"></td></tr></tfoot>
            </table></div>${more(shown.length, rows.length)}`
          : empty('Không có lần nạp nào', `Bồn ${C.tankRef(t)} không có phiếu nạp trong khoảng thời gian đã chọn.`, html`<button type="button" class="btn btn-primary" data-action="refill" data-tank="${t.id}">${icon('refill')}Ghi phiếu nạp</button>`)}
      </section>`;
  }

  /** Excel: đúng các cột của bảng "Các lần nạp" (cùng thứ tự đang sắp xếp), các ô chỉ số ở phần đầu, dòng tổng. */
  function exportRefills() {
    const t = KN.store.tank(R.tank);
    if (!t) return;
    const res = refillData();
    const kg = res.rows.reduce((a, o) => a + o.kg, 0);
    const L = res.rows.reduce((a, o) => a + o.L, 0);
    KN.ui.exportXlsx(`Lich_su_nap_bon_${KN.ui.tankFile(t)}_${res.from}_${res.to}.xlsx`, {
      title: 'Báo cáo lịch sử nạp bồn',
      subtitle: `Bồn ${tankName(t)} · từ ngày ${fmt.dayKey(res.from)} đến ngày ${fmt.dayKey(res.to)}`,
      meta: [
        ['Bồn', tankName(t)],
        ['Kỳ báo cáo', `${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)}`],
        ['Số lần nạp', fmt.n(res.rows.length, 0)],
        ['Tổng khối lượng nạp', `${fmt.kg(kg, 1)} (${fmt.n(kg / 1000, 3)} tấn)`],
        ['Tổng thể tích nạp', `${fmt.L(L, 0)} (${fmt.n(L / 1000, 2)} m³)`],
        ['Lần nạp gần nhất', res.last ? `${fmt.dt(res.last.x.ts)} · ${fmt.kg(res.last.kg, 0)}` : 'Không có trong khoảng này'],
      ],
    }, [{
      name: 'Lịch sử nạp',
      section: 'Các lần nạp',
      note: `Sắp xếp: ${KN.ui.sortText(RF_COLS, R.sort, WORDS)}.`,
      columns: [
        { header: 'Thời gian', type: 'datetime', width: 17 },
        { header: 'Lượng nạp (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Quy cách', type: 'text', width: 26 },
        { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 13 },
        { header: 'Tồn trước (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Tồn sau (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Mức sau nạp', type: 'number', decimals: 1, pct: true, width: 12 },
      ],
      rows: res.rows.map((o) => [new Date(o.x.ts), o.kg, o.packText, o.L, o.r ? o.r.before : null, o.r ? o.r.after : null, o.pctAfter]),
      totals: [`Tổng ${fmt.n(res.rows.length, 0)} lần nạp`, kg, packTotal(res.rows), L, null, null, null],
      empty: `Bồn ${C.tankRef(t)} không có phiếu nạp trong khoảng thời gian đã chọn.`,
    }]);
  }

  /* ---------------- Lịch sử nạp tất cả bồn — bảng cuối trang, có khoảng ngày riêng, xem được cả khi chưa chọn bồn ---------------- */
  const RA = { range: { preset: '30d' }, limit: PAGE, sort: { k: 'ts', dir: -1 } };
  const RA_COLS = [RF_COLS[0], { k: 'tank', label: 'Bồn' }, ...RF_COLS.slice(1)];
  const raGet = (o, k) => (k === 'tank' ? C.tankRef(o.t) : rfGet(o, k));
  const allRefills = () => refillRows(RA.range, '', RA.sort, raGet);
  const sumOf = (rows, k) => rows.reduce((a, o) => a + o[k], 0);
  const tankCount = (rows) => new Set(rows.map((o) => o.t.id)).size;

  function allRefillCard() {
    return html`
      <section class="card all-card" data-slot="all" aria-labelledby="rfa-title">
        <header class="card-head wrap"><div><h2 id="rfa-title">Lịch sử nạp tất cả bồn</h2>
          <p class="card-sub">Mọi lần nạp của mọi bồn, mới nhất trước · khoảng ngày của bảng này chọn riêng ở đây</p></div></header>
        <div class="toolbar">
          ${KN.ui.rangeControls(RA.range, 'rfa')}
          <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx-all">${icon('sheet')}Xuất Excel</button></div>
        </div>
        <div data-slot="all-body" aria-live="polite"></div>
      </section>`;
  }

  function allRefillBody(res) {
    const { rows } = res;
    const kg = sumOf(rows, 'kg'), L = sumOf(rows, 'L');
    const shown = rows.slice(0, RA.limit);
    return html`
      <p class="log-sum">${icon('calendar')}<span><strong>Tất cả bồn</strong> từ <strong>${fmt.dayKey(res.from)}</strong> đến <strong>${fmt.dayKey(res.to)}</strong>:
        nạp <strong>${fmt.n(rows.length, 0)} lần</strong>${rows.length ? ` vào ${fmt.n(tankCount(rows), 0)} bồn` : ''}, tổng <strong>${fmt.kg(kg, 1)}</strong> <span class="muted">(${fmt.n(kg / 1000, 3)} tấn)</span></span></p>
      ${rows.length
        ? html`<p class="muted small all-sort">${KN.ui.sortNote(RA_COLS, RA.sort, WORDS)}</p>
          <div class="table-wrap scroll-y"><table class="data">
            <caption class="sr-only">Lịch sử nạp tất cả bồn — bấm tên cột để sắp xếp</caption>
            <thead><tr>${RA_COLS.map((c) => KN.ui.sortTh(c, RA.sort))}<th class="actions"><span class="sr-only">Xóa</span></th></tr></thead>
            <tbody>${shown.map((o) => html`<tr>
              <td class="nowrap">${fmt.dt(o.x.ts)}</td>
              ${tankCell(o.t)}
              <td class="num strong">${fmt.n(o.kg, 1)}</td>
              <td class="nowrap">${o.packText || html`<span class="muted">—</span>`}</td>
              <td class="num">${fmt.n(o.L, 1)}</td>
              <td class="num">${o.r ? fmt.n(o.r.before, 1) : '—'}</td>
              <td class="num">${o.r ? fmt.n(o.r.after, 1) : '—'}</td>
              <td class="num">${o.pctAfter == null ? '—' : fmt.pct(o.pctAfter)}</td>
              <td class="actions">${delBtn(o.x)}</td>
            </tr>`)}</tbody>
            <tfoot><tr><th scope="row" colspan="2">Tổng ${fmt.n(rows.length, 0)} lần nạp · ${fmt.n(tankCount(rows), 0)} bồn</th><td class="num strong">${fmt.n(kg, 1)}</td><td class="nowrap">${packTotal(rows)}</td><td class="num">${fmt.n(L, 1)}</td><td colspan="4"></td></tr></tfoot>
          </table></div>${more(shown.length, rows.length, 'more-all')}`
        : empty('Không có lần nạp nào', 'Không bồn nào có phiếu nạp trong khoảng thời gian đã chọn.')}`;
  }

  /** Excel: đúng các cột của bảng "Lịch sử nạp tất cả bồn" (cùng khoảng ngày, thứ tự đang sắp xếp), dòng tổng. */
  function exportAllRefills() {
    const res = allRefills();
    const kg = sumOf(res.rows, 'kg'), L = sumOf(res.rows, 'L');
    KN.ui.exportXlsx(`Lich_su_nap_tat_ca_bon_${res.from}_${res.to}.xlsx`, {
      title: 'Báo cáo lịch sử nạp tất cả bồn',
      subtitle: `Tất cả bồn · từ ngày ${fmt.dayKey(res.from)} đến ngày ${fmt.dayKey(res.to)}`,
      meta: [
        ['Bồn', 'Tất cả bồn'],
        ['Kỳ báo cáo', `${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)}`],
        ['Số lần nạp', `${fmt.n(res.rows.length, 0)} lần · ${fmt.n(tankCount(res.rows), 0)} bồn`],
        ['Tổng khối lượng nạp', `${fmt.kg(kg, 1)} (${fmt.n(kg / 1000, 3)} tấn)`],
        ['Tổng thể tích nạp', `${fmt.L(L, 0)} (${fmt.n(L / 1000, 2)} m³)`],
      ],
    }, [{
      name: 'Lịch sử nạp',
      section: 'Các lần nạp của mọi bồn',
      note: `Sắp xếp: ${KN.ui.sortText(RA_COLS, RA.sort, WORDS)}.`,
      columns: [
        { header: 'Thời gian', type: 'datetime', width: 17 },
        { header: 'Bồn', type: 'text', width: 12 },
        { header: 'Lượng nạp (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Quy cách', type: 'text', width: 26 },
        { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 13 },
        { header: 'Tồn trước (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Tồn sau (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Mức sau nạp', type: 'number', decimals: 1, pct: true, width: 12 },
      ],
      rows: res.rows.map((o) => [new Date(o.x.ts), tankText(o.t), o.kg, o.packText, o.L, o.r ? o.r.before : null, o.r ? o.r.after : null, o.pctAfter]),
      totals: [`Tổng ${fmt.n(res.rows.length, 0)} lần nạp`, `${fmt.n(tankCount(res.rows), 0)} bồn`, kg, packTotal(res.rows), L, null, null, null],
      empty: 'Không bồn nào có phiếu nạp trong khoảng thời gian đã chọn.',
    }]);
  }

  KN.pages.refills = {
    title: 'Lịch sử nạp',
    render(param, query) {
      const t = query && query.tank ? KN.store.unit(query.tank) : null;
      R.tank = t ? t.id : '';
      R.limit = PAGE;
      RA.limit = PAGE;
      return html`
        <section class="card pick-card">
          <header class="card-head"><div><h2>Chọn bồn</h2><p class="card-sub">${t ? 'Đang xem các lần nạp của bồn được tô đậm · bấm bồn khác để đổi' : 'Bấm một bồn để xem bồn đó đã được nạp những lần nào, bao nhiêu kg'}</p></div></header>
          ${KN.ui.tankPicker(R.tank, (x) => '#/refills?tank=' + encodeURIComponent(x.id))}
        </section>
        ${t ? html`
          ${KN.ui.tankHeadSlot(t, rfActions(t))}
          <section class="card filters">
            <div class="toolbar">
              ${KN.ui.rangeControls(R.range, 'rf')}
              <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button></div>
            </div>
            <div data-slot="answer" aria-live="polite"></div>
          </section>
          <div class="page-stack" data-slot="body"></div>` : ''}
        ${allRefillCard()}`;
    },
    mount(root) {
      // Bảng tất cả bồn: khoảng ngày, sắp xếp, "Hiển thị thêm", Excel riêng (không lẫn với phần của bồn đang chọn)
      const card = root.querySelector('[data-slot="all"]');
      const allBox = card.querySelector('[data-slot="all-body"]');
      const drawAll = () => KN.ui.keepFocus(allBox, () => { allBox.innerHTML = allRefillBody(allRefills()); });
      this._drawAll = drawAll;
      KN.ui.bindRange(card, RA.range, () => { RA.limit = PAGE; drawAll(); });
      bindSort(allBox, RA.sort, drawAll);
      card.querySelector('[data-act="xlsx-all"]').addEventListener('click', exportAllRefills);
      allBox.addEventListener('click', (e) => { if (e.target.closest('[data-act="more-all"]')) { RA.limit += PAGE; drawAll(); } });
      drawAll();

      const t = KN.store.tank(R.tank);
      if (!t) return;
      const filters = root.querySelector('section.filters');
      const body = root.querySelector('[data-slot="body"]');
      const draw = () => {
        const tank = KN.store.tank(R.tank);
        if (!tank) return;
        const res = refillData();
        KN.ui.refreshTankHead(root, tank, rfActions(tank));
        root.querySelector('[data-slot="answer"]').innerHTML = refillAnswer(tank, res);
        body.innerHTML = refillBody(tank, res);
        refillChart(root, res.rows, res.from, res.to);
      };
      this._draw = draw;
      KN.ui.bindRange(filters, R.range, () => { R.limit = PAGE; draw(); });
      bindSort(body, R.sort, draw);
      filters.querySelector('[data-act="xlsx"]').addEventListener('click', exportRefills);
      body.addEventListener('click', (e) => { if (e.target.closest('[data-act="more"]')) { R.limit += PAGE; draw(); } });
      draw();
    },
    update() {
      if (this._drawAll) this._drawAll();
      const t = KN.store.unit(R.tank); // mã vừa được thêm / xóa bồn ở máy khác thì id của bồn đổi theo
      if (!this._draw || !t) return;
      R.tank = t.id;
      this._draw();
    },
    unmount() { this._draw = null; this._drawAll = null; },
  };

  /* ================================================================== *
   *  NHẬT KÝ GIAO DỊCH — bấm tên cột để sắp xếp
   * ================================================================== */
  const Lg = { range: { preset: '7d' }, type: '', tank: '', q: '', limit: PAGE, sort: { k: 'ts', dir: -1 } };
  const LG_COLS = [
    { k: 'ts', label: 'Thời gian' },
    { k: 'type', label: 'Loại' },
    { k: 'tank', label: 'Bồn' },
    { k: 'qty', label: 'Số lượng (kg)', num: true },
    { k: 'L', label: 'Thể tích (L)', num: true },
    { k: 'before', label: 'Tồn trước (kg)', num: true },
    { k: 'after', label: 'Tồn sau (kg)', num: true },
    { k: '', label: 'Chi tiết' },
  ];
  const lgGet = (o, k) => (k === 'ts' ? Date.parse(o.x.ts) : k === 'type' ? KN.ui.txLabel(o.x.type, o.x.qtyKg) : k === 'tank' ? C.tankRef(o.t)
    : k === 'qty' ? o.qty : k === 'L' ? o.L : k === 'before' ? (o.r ? o.r.before : null) : k === 'after' ? (o.r ? o.r.after : null) : null);

  function logData() {
    const res = query({ types: Lg.type ? [Lg.type] : null, range: Lg.range, tank: Lg.tank, q: Lg.q });
    res.rows.forEach((o) => {
      const dens = o.x.density || KN.store.densityOf(o.t);
      o.qty = o.r ? KN.txQty(o.r) : null;
      o.L = o.x.type === 'measure'
        ? (o.x.volumeL != null ? o.x.volumeL : o.r ? o.r.after / dens : null)
        : o.qty == null ? null : Math.abs(o.qty) / dens;
    });
    res.rows = KN.ui.sortBy(res.rows, Lg.sort, lgGet, newestFirst);
    return res;
  }

  function logBody(res) {
    const { rows } = res;
    const cnt = { refill: 0, usage: 0, measure: 0, adjust: 0 };
    const kg = { refill: 0, usage: 0 };
    rows.forEach((o) => {
      cnt[o.x.type] = (cnt[o.x.type] || 0) + 1;
      if (o.r && o.x.type === 'refill') kg.refill += o.r.delta;
      if (o.r && o.x.type === 'usage') kg.usage += -o.r.delta;
    });
    const shown = rows.slice(0, Lg.limit);
    const t = Lg.tank ? KN.store.tank(Lg.tank) : null;
    return html`
      <section class="card">
        <p class="log-sum">${icon('calendar')}<span><strong>${t ? `Bồn ${tankName(t)}` : 'Tất cả bồn'}</strong> từ <strong>${fmt.dayKey(res.from)}</strong> đến <strong>${fmt.dayKey(res.to)}</strong>:
          ${fmt.n(rows.length, 0)} giao dịch · nạp <strong>${fmt.kg(kg.refill, 1)}</strong> · đã dùng <strong>${fmt.kg(kg.usage, 1)}</strong></span></p>
        <header class="card-head wrap">
          <div class="type-counts">${Object.keys(cnt).map((k) => html`<span class="count-chip">${txChip(k)}<strong>${fmt.n(cnt[k], 0)}</strong></span>`)}</div>
          <span class="muted small" data-slot="sort-note">${KN.ui.sortNote(LG_COLS, Lg.sort, WORDS)}</span>
        </header>
        ${rows.length
          ? html`<div class="table-wrap scroll-y"><table class="data">
              <caption class="sr-only">Nhật ký giao dịch — bấm tên cột để sắp xếp</caption>
              <thead><tr>${LG_COLS.map((c) => KN.ui.sortTh(c, Lg.sort))}<th class="actions"><span class="sr-only">Xóa</span></th></tr></thead>
              <tbody>${shown.map((o) => {
                const det = KN.txDetail(o.x, o.r);
                return html`<tr>
                  <td class="nowrap">${fmt.dt(o.x.ts)}</td>
                  <td>${txChip(o.x.type, o.x.qtyKg)}</td>
                  <td class="nowrap"><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a>${o.t.partName ? html` <span class="muted">${o.t.partName}</span>` : ''}</td>
                  <td class="num strong">${o.qty == null ? '—' : o.x.type === 'measure' && o.r && o.r.opening ? fmt.n(o.qty, 1) : fmt.signed(o.qty, '', 1)}</td>
                  <td class="num">${fmt.n(o.L, 1)}</td>
                  <td class="num">${o.r ? fmt.n(o.r.before, 1) : '—'}</td>
                  <td class="num">${o.r ? fmt.n(o.r.after, 1) : '—'}</td>
                  <td class="clip" title="${det}">${det}</td>
                  <td class="actions">${delBtn(o.x)}</td>
                </tr>`;
              })}</tbody>
            </table></div>${more(shown.length, rows.length)}
            <p class="muted small">Với "Đo mức": số lượng là chênh lệch so với sổ sách (lần đo đầu tiên = tồn đầu kỳ), thể tích là thể tích đo được.</p>`
          : empty('Không có giao dịch', 'Không có giao dịch trong khoảng thời gian/bộ lọc đã chọn.')}
      </section>`;
  }

  /** Excel: đúng các cột của bảng Nhật ký (cùng bộ lọc, thứ tự đang sắp xếp), tóm tắt ở phần đầu. */
  function exportLog() {
    const res = logData();
    const t = Lg.tank ? KN.store.tank(Lg.tank) : null;
    const kg = { refill: 0, usage: 0 };
    res.rows.forEach((o) => {
      if (o.r && o.x.type === 'refill') kg.refill += o.r.delta;
      if (o.r && o.x.type === 'usage') kg.usage += -o.r.delta;
    });
    KN.ui.exportXlsx(`Nhat_ky_giao_dich_${res.from}_${res.to}.xlsx`, {
      title: 'Nhật ký giao dịch bồn',
      subtitle: `${t ? `Bồn ${tankName(t)}` : 'Tất cả bồn'} · từ ngày ${fmt.dayKey(res.from)} đến ngày ${fmt.dayKey(res.to)}`,
      meta: [
        ['Bồn', t ? tankName(t) : 'Tất cả bồn'],
        ['Kỳ báo cáo', `${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)}`],
        ['Loại giao dịch', Lg.type ? KN.ui.txLabel(Lg.type) : 'Tất cả'],
        ...(Lg.q.trim() ? [['Tìm', `"${Lg.q.trim()}"`]] : []),
        ['Số giao dịch', fmt.n(res.rows.length, 0)],
        ['Tổng nạp · đã dùng', `${fmt.kg(kg.refill, 1)} · ${fmt.kg(kg.usage, 1)}`],
      ],
    }, [{
      name: 'Nhật ký',
      section: 'Các giao dịch',
      note: `Với “Đo mức”: số lượng là chênh lệch so với sổ sách (lần đo đầu tiên = tồn đầu kỳ), thể tích là thể tích đo được. Sắp xếp: ${KN.ui.sortText(LG_COLS, Lg.sort, WORDS)}.`,
      columns: [
        { header: 'Thời gian', type: 'datetime', width: 17 },
        { header: 'Loại', type: 'text', width: 16 },
        { header: 'Bồn', type: 'text', width: 11 },
        { header: 'Số lượng (kg)', type: 'number', decimals: 1, signed: true, width: 13 },
        { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 12 },
        { header: 'Tồn trước (kg)', type: 'number', decimals: 1, width: 13 },
        { header: 'Tồn sau (kg)', type: 'number', decimals: 1, width: 13 },
        { header: 'Chi tiết', type: 'text', width: 34 },
      ],
      rows: res.rows.map((o) => [
        new Date(o.x.ts), KN.ui.txLabel(o.x.type, o.x.qtyKg), [o.t.code, o.t.partName].filter(Boolean).join(' '), o.qty, o.L,
        o.r ? o.r.before : null, o.r ? o.r.after : null, KN.txDetail(o.x, o.r) || null,
      ]),
      empty: 'Không có giao dịch trong khoảng thời gian / bộ lọc đã chọn.',
    }]);
  }

  KN.pages.log = {
    title: 'Nhật ký giao dịch',
    render(param, query) {
      if (query && query.tank != null) { Lg.tank = query.tank; Lg.range = { preset: 'all' }; }
      const one = Lg.tank ? KN.store.unit(Lg.tank) : null; // bồn vừa bị xóa khỏi danh sách → xem tất cả
      Lg.tank = one ? one.id : '';
      if (query && query.type != null) Lg.type = query.type;
      Lg.limit = PAGE;
      return html`
        <section class="card filters">
          <div class="toolbar">
            <div class="field field-inline"><label for="lg-tank">Bồn</label><select id="lg-tank">${KN.ui.tankOptions(Lg.tank, { all: true })}</select></div>
            ${KN.ui.rangeControls(Lg.range, 'lg')}
            <div class="field field-inline"><label for="lg-type">Loại</label>
              <select id="lg-type"><option value="">Tất cả</option>${Object.entries(C.TX_TYPES).map(([k, v]) => html`<option value="${k}" ${Lg.type === k ? 'selected' : ''}>${v.label}</option>`)}</select></div>
            <div class="field field-inline grow"><label class="sr-only" for="lg-q">Tìm</label>
              <div class="search">${icon('search')}<input id="lg-q" type="search" placeholder="Tìm mã bồn…" value="${Lg.q}"></div></div>
            <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button></div>
          </div>
        </section>
        <div data-slot="body"></div>`;
    },
    mount(root) {
      const body = root.querySelector('[data-slot="body"]');
      const draw = () => { body.innerHTML = logBody(logData()); };
      this._draw = draw;
      KN.ui.bindRange(root, Lg.range, () => { Lg.limit = PAGE; draw(); });
      bindSort(root, Lg.sort, draw);
      root.querySelector('#lg-type').addEventListener('change', (e) => { Lg.type = e.target.value; Lg.limit = PAGE; draw(); });
      root.querySelector('#lg-tank').addEventListener('change', (e) => { Lg.tank = e.target.value; Lg.limit = PAGE; draw(); });
      root.querySelector('#lg-q').addEventListener('input', KN.ui.debounce((e) => { Lg.q = e.target.value; Lg.limit = PAGE; draw(); }, 200));
      root.querySelector('[data-act="xlsx"]').addEventListener('click', exportLog);
      root.addEventListener('click', (e) => { if (e.target.closest('[data-act="more"]')) { Lg.limit += PAGE; draw(); } });
      draw();
    },
    update(root) {
      if (!this._draw) return;
      const t = Lg.tank ? KN.store.unit(Lg.tank) : null; // bồn đang lọc vừa bị xóa → xem tất cả
      Lg.tank = t ? t.id : '';
      KN.ui.keepFocus(root, () => { root.querySelector('#lg-tank').innerHTML = String(KN.ui.tankOptions(Lg.tank, { all: true })); });
      this._draw();
    },
  };

  KN.queryTx = query;
})();
