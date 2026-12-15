/* KovaNano — Trang Lịch sử nạp và Nhật ký giao dịch */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, empty, txChip } = KN.ui;
  const PAGE = 200;

  /** Lọc giao dịch theo khoảng ngày sản xuất, loại, bồn, nguyên liệu, từ khóa → mới nhất trước. */
  function query({ types, range, tank, material, q }) {
    const st = KN.store;
    const kf = st.keyOf();
    const { from, to } = KN.ui.resolveRange(range, kf, st.firstKey());
    const idx = st.rowIndex();
    const needle = (q || '').trim().toLowerCase();
    const out = [];
    for (const x of st.txAll()) {
      if (types && !types.includes(x.type)) continue;
      if (tank && x.tankId !== tank) continue;
      const t = st.tank(x.tankId);
      if (!t) continue;
      if (material && (x.materialId || t.materialId) !== material) continue;
      const k = kf(x.ts);
      if (k < from || k > to) continue;
      if (needle) {
        const hay = [t.code, x.lot, x.supplier, x.docNo, x.batchNo, x.product, x.operator, x.note, x.reason, x.materialName].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(needle)) continue;
      }
      out.push({ x, t, r: idx.get(x.id), k });
    }
    out.sort((a, b) => C.txCompare(b.x, a.x));
    return { rows: out, from, to };
  }

  const delBtn = (x) => (KN.canDeleteTx(x) ? html`<button type="button" class="btn btn-sm btn-ghost" data-action="tx-delete" data-id="${x.id}" title="Xóa giao dịch">${icon('trash')}<span class="sr-only">Xóa giao dịch lúc ${fmt.dt(x.ts)}</span></button>` : '');
  const more = (shown, total) => (total > shown
    ? html`<div class="more-row"><span class="muted">Đang hiển thị ${fmt.n(shown, 0)}/${fmt.n(total, 0)} dòng.</span><button type="button" class="btn btn-sm" data-act="more">Hiển thị thêm ${Math.min(PAGE, total - shown)} dòng</button></div>`
    : '');

  /* ================================================================== *
   *  LỊCH SỬ NẠP
   * ================================================================== */
  const R = { range: { preset: '30d' }, tank: '', material: '', q: '', limit: PAGE };

  function refillData() {
    const res = query({ types: ['refill'], range: R.range, tank: R.tank, material: R.material, q: R.q });
    const st = KN.store;
    res.rows.forEach((o) => {
      const dens = o.x.density || st.densityOf(o.t);
      const geo = st.geoOf(o.t);
      o.kg = o.r ? o.r.delta : o.x.qtyKg;
      o.L = o.x.qtyL != null ? o.x.qtyL : o.kg / dens;
      o.pctAfter = geo.valid && o.r ? (o.r.after / dens / geo.capacityL) * 100 : null;
      o.matName = o.x.materialName || (st.material(o.t.materialId) || {}).name || '';
    });
    return res;
  }

  function refillSummary(rows) {
    const by = new Map();
    for (const o of rows) {
      const key = o.matName || '(không rõ)';
      const g = by.get(key) || { name: key, n: 0, kg: 0, L: 0, last: 0, sups: new Set() };
      g.n++; g.kg += o.kg; g.L += o.L;
      g.last = Math.max(g.last, Date.parse(o.x.ts));
      if (o.x.supplier) g.sups.add(o.x.supplier);
      by.set(key, g);
    }
    return [...by.values()].sort((a, b) => b.kg - a.kg);
  }

  function refillChart(root, rows, from, to) {
    const days = C.keyRange(from, to);
    const per = new Map(days.map((k) => [k, { kg: 0, n: 0 }]));
    for (const o of rows) { const d = per.get(o.k); if (d) { d.kg += o.kg; d.n++; } }
    const el = root.querySelector('[data-slot="chart"]');
    if (days.length > 120) { el.innerHTML = html`<p class="muted">Khoảng thời gian dài hơn 120 ngày — xem bảng tổng hợp bên dưới.</p>`; return; }
    const todayKey = KN.store.keyOf()(Date.now());
    KN.charts.barChart(el, {
      height: 200,
      unit: 'kg',
      ariaLabel: 'Lượng nạp theo ngày',
      data: days.map((k) => ({
        label: fmt.dayShort(k),
        value: per.get(k).kg,
        partial: k === todayKey,
        tipTitle: `${fmt.weekday(k)} ${fmt.dayKey(k)}`,
        tip: [{ value: fmt.kg(per.get(k).kg), label: `nạp vào (${per.get(k).n} lần)` }],
      })),
    });
  }

  function refillBody(res) {
    const { rows } = res;
    const kg = rows.reduce((a, o) => a + o.kg, 0);
    const L = rows.reduce((a, o) => a + o.L, 0);
    const lots = new Set(rows.map((o) => o.x.lot).filter(Boolean));
    const sups = new Set(rows.map((o) => o.x.supplier).filter(Boolean));
    const sum = refillSummary(rows);
    const shown = rows.slice(0, R.limit);
    return html`
      <section class="tiles tiles-4" aria-label="Tổng hợp lượng nạp">
        <div class="tile"><div class="tile-label">Số lần nạp</div><div class="tile-value">${fmt.n(rows.length, 0)}</div><div class="tile-sub">${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)}</div></div>
        <div class="tile"><div class="tile-label">Tổng khối lượng nạp</div><div class="tile-value">${fmt.kg(kg, 0)}</div><div class="tile-sub">TB ${fmt.kg(rows.length ? kg / rows.length : 0, 0)}/lần</div></div>
        <div class="tile"><div class="tile-label">Tổng thể tích nạp</div><div class="tile-value">${fmt.L(L, 0)}</div><div class="tile-sub">${fmt.n(L / 1000, 2)} m³</div></div>
        <div class="tile"><div class="tile-label">Lô / nhà cung cấp</div><div class="tile-value">${lots.size} <span class="tile-unit">lô</span></div><div class="tile-sub">${sups.size} nhà cung cấp</div></div>
      </section>
      <div class="grid-2 wide-left">
        <section class="card">
          <header class="card-head"><div><h2>Lượng nạp theo ngày</h2><p class="card-sub">kg · tất cả bồn trong bộ lọc</p></div></header>
          <div class="chart" data-slot="chart"></div>
        </section>
        <section class="card">
          <header class="card-head"><h2>Tổng hợp theo nguyên liệu</h2></header>
          ${sum.length
            ? html`<div class="table-wrap"><table class="data compact">
                <thead><tr><th>Nguyên liệu</th><th class="num">Số lần</th><th class="num">Tổng (kg)</th><th>Lần gần nhất</th></tr></thead>
                <tbody>${sum.map((g) => html`<tr><td>${g.name}</td><td class="num">${g.n}</td><td class="num">${fmt.n(g.kg, 0)}</td><td class="nowrap">${fmt.dtShort(g.last)}</td></tr>`)}</tbody>
              </table></div>`
            : html`<p class="muted">Không có dữ liệu.</p>`}
        </section>
      </div>
      <section class="card">
        <header class="card-head"><h2>Chi tiết các lần nạp</h2><span class="muted small">${fmt.n(rows.length, 0)} dòng · mới nhất trước</span></header>
        ${rows.length
          ? html`<div class="table-wrap scroll-y"><table class="data">
              <thead><tr>
                <th>Thời gian</th><th>Bồn</th><th>Nguyên liệu</th><th class="num">Lượng nạp (kg)</th><th class="num">Thể tích (L)</th>
                <th class="num">Tồn trước (kg)</th><th class="num">Tồn sau (kg)</th><th class="num">Mức sau nạp</th>
                <th>Số lô</th><th>Nhà cung cấp</th><th>Chứng từ</th><th>Người nạp</th><th>Ghi chú</th><th class="actions"><span class="sr-only">Xóa</span></th>
              </tr></thead>
              <tbody>${shown.map((o) => html`<tr>
                <td class="nowrap">${fmt.dt(o.x.ts)}</td>
                <td><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a></td>
                <td>${o.matName}</td>
                <td class="num strong">${fmt.n(o.kg, 1)}</td>
                <td class="num">${fmt.n(o.L, 1)}</td>
                <td class="num">${o.r ? fmt.n(o.r.before, 1) : '—'}</td>
                <td class="num">${o.r ? fmt.n(o.r.after, 1) : '—'}</td>
                <td class="num">${o.pctAfter == null ? '—' : fmt.pct(o.pctAfter)}</td>
                <td>${o.x.lot || ''}</td><td>${o.x.supplier || ''}</td><td>${o.x.docNo || ''}</td><td>${o.x.operator || ''}</td>
                <td class="clip" title="${o.x.note || ''}">${o.x.note || ''}</td>
                <td class="actions">${delBtn(o.x)}</td>
              </tr>`)}</tbody>
              <tfoot><tr><th scope="row" colspan="3">Tổng ${fmt.n(rows.length, 0)} lần nạp</th><td class="num strong">${fmt.n(kg, 1)}</td><td class="num">${fmt.n(L, 1)}</td><td colspan="9"></td></tr></tfoot>
            </table></div>${more(shown.length, rows.length)}`
          : empty('Không có lần nạp nào', 'Không có phiếu nạp trong khoảng thời gian/bộ lọc đã chọn.', html`<button type="button" class="btn btn-primary" data-action="refill">${icon('refill')}Ghi phiếu nạp</button>`)}
      </section>`;
  }

  function exportRefills() {
    const res = refillData();
    const sum = refillSummary(res.rows);
    const range = `${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)}`;
    KN.ui.exportXlsx(`Lich_su_nap_${res.from}_${res.to}.xlsx`, [
      {
        name: 'Lịch sử nạp',
        title: 'LỊCH SỬ NẠP NGUYÊN LIỆU VÀO BỒN',
        note: `Khoảng: ${range} · Xuất lúc ${fmt.dt(Date.now())}`,
        columns: [
          { header: 'Thời gian', type: 'datetime', width: 17 },
          { header: 'Bồn', type: 'text', width: 9 },
          { header: 'Nguyên liệu', type: 'text', width: 26 },
          { header: 'Lượng nạp (kg)', type: 'number', decimals: 1, width: 14 },
          { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 12 },
          { header: 'Tồn trước (kg)', type: 'number', decimals: 1, width: 14 },
          { header: 'Tồn sau (kg)', type: 'number', decimals: 1, width: 13 },
          { header: 'Mức sau nạp (%)', type: 'number', decimals: 1, width: 13 },
          { header: 'Số lô', type: 'text', width: 14 },
          { header: 'Nhà cung cấp', type: 'text', width: 22 },
          { header: 'Chứng từ', type: 'text', width: 14 },
          { header: 'Người nạp', type: 'text', width: 16 },
          { header: 'Ghi chú', type: 'text', width: 30 },
        ],
        rows: res.rows.map((o) => [new Date(o.x.ts), o.t.code, o.matName, o.kg, o.L, o.r ? o.r.before : null, o.r ? o.r.after : null, o.pctAfter, o.x.lot || '', o.x.supplier || '', o.x.docNo || '', o.x.operator || '', o.x.note || '']),
      },
      {
        name: 'Tổng hợp',
        title: 'TỔNG HỢP LƯỢNG NẠP THEO NGUYÊN LIỆU',
        note: `Khoảng: ${range}`,
        columns: [
          { header: 'Nguyên liệu', type: 'text', width: 28 },
          { header: 'Số lần nạp', type: 'number', decimals: 0, width: 11 },
          { header: 'Tổng (kg)', type: 'number', decimals: 1, width: 13 },
          { header: 'Tổng (L)', type: 'number', decimals: 1, width: 13 },
          { header: 'Nhà cung cấp', type: 'text', width: 36 },
          { header: 'Lần gần nhất', type: 'datetime', width: 17 },
        ],
        rows: sum.map((g) => [g.name, g.n, g.kg, g.L, [...g.sups].join(', '), new Date(g.last)]),
      },
    ]);
  }

  KN.pages.refills = {
    title: 'Lịch sử nạp',
    render(param, query) {
      if (query && query.tank != null) R.tank = query.tank;
      R.limit = PAGE;
      return html`
        <section class="card filters">
          <div class="toolbar">
            ${KN.ui.rangeControls(R.range, 'rf')}
            <div class="field field-inline"><label for="rf-tank">Bồn</label><select id="rf-tank">${KN.ui.tankOptions(R.tank, { all: true })}</select></div>
            <div class="field field-inline"><label for="rf-mat">Nguyên liệu</label><select id="rf-mat">${KN.ui.materialOptions(R.material, { all: true })}</select></div>
            <div class="field field-inline grow"><label class="sr-only" for="rf-q">Tìm</label>
              <div class="search">${icon('search')}<input id="rf-q" type="search" placeholder="Số lô, nhà cung cấp, chứng từ, người nạp…" value="${R.q}"></div></div>
            <div class="toolbar-end">
              <button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button>
              <button type="button" class="btn btn-primary" data-action="refill">${icon('refill')}Ghi phiếu nạp</button>
            </div>
          </div>
        </section>
        <div data-slot="body"></div>`;
    },
    mount(root) {
      const draw = () => {
        const res = refillData();
        root.querySelector('[data-slot="body"]').innerHTML = refillBody(res);
        refillChart(root, res.rows, res.from, res.to);
      };
      this._draw = draw;
      KN.ui.bindRange(root, R.range, () => { R.limit = PAGE; draw(); });
      root.querySelector('#rf-tank').addEventListener('change', (e) => { R.tank = e.target.value; R.limit = PAGE; draw(); });
      root.querySelector('#rf-mat').addEventListener('change', (e) => { R.material = e.target.value; R.limit = PAGE; draw(); });
      root.querySelector('#rf-q').addEventListener('input', KN.ui.debounce((e) => { R.q = e.target.value; R.limit = PAGE; draw(); }, 200));
      root.querySelector('[data-act="xlsx"]').addEventListener('click', exportRefills);
      root.addEventListener('click', (e) => { if (e.target.closest('[data-act="more"]')) { R.limit += PAGE; draw(); } });
      draw();
    },
    update() { if (this._draw) this._draw(); },
  };

  /* ================================================================== *
   *  NHẬT KÝ GIAO DỊCH
   * ================================================================== */
  const Lg = { range: { preset: '7d' }, type: '', tank: '', q: '', limit: PAGE };

  function logData() {
    return query({ types: Lg.type ? [Lg.type] : null, range: Lg.range, tank: Lg.tank, q: Lg.q });
  }

  function logBody(res) {
    const { rows } = res;
    const cnt = { refill: 0, usage: 0, measure: 0, adjust: 0 };
    rows.forEach((o) => { cnt[o.x.type] = (cnt[o.x.type] || 0) + 1; });
    const shown = rows.slice(0, Lg.limit);
    return html`
      <section class="card">
        <header class="card-head wrap">
          <div class="type-counts">${Object.keys(cnt).map((k) => html`<span class="count-chip">${txChip(k)}<strong>${fmt.n(cnt[k], 0)}</strong></span>`)}</div>
          <span class="muted small">${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)} · ${fmt.n(rows.length, 0)} giao dịch · mới nhất trước</span>
        </header>
        ${rows.length
          ? html`<div class="table-wrap scroll-y"><table class="data">
              <thead><tr>
                <th>Thời gian</th><th>Loại</th><th>Bồn</th><th>Nguyên liệu</th>
                <th class="num">Số lượng (kg)</th><th class="num">Thể tích (L)</th><th class="num">Tồn trước (kg)</th><th class="num">Tồn sau (kg)</th>
                <th>Chi tiết</th><th>Người thực hiện</th><th class="actions"><span class="sr-only">Xóa</span></th>
              </tr></thead>
              <tbody>${shown.map((o) => {
                const q = o.r ? KN.txQty(o.r) : 0;
                const dens = o.x.density || KN.store.densityOf(o.t);
                const det = KN.txDetail(o.x, o.r);
                return html`<tr>
                  <td class="nowrap">${fmt.dt(o.x.ts)}</td>
                  <td>${txChip(o.x.type)}</td>
                  <td><a href="#/tank/${encodeURIComponent(o.t.id)}">${o.t.code}</a></td>
                  <td>${o.x.materialName || ''}</td>
                  <td class="num strong">${o.x.type === 'measure' && o.r && o.r.opening ? fmt.n(q, 1) : fmt.signed(q, '', 1)}</td>
                  <td class="num">${o.x.type === 'measure' ? fmt.n(o.x.volumeL != null ? o.x.volumeL : (o.r ? o.r.after / dens : null), 1) : fmt.n(Math.abs(q) / dens, 1)}</td>
                  <td class="num">${o.r ? fmt.n(o.r.before, 1) : '—'}</td>
                  <td class="num">${o.r ? fmt.n(o.r.after, 1) : '—'}</td>
                  <td class="clip" title="${det}">${det}</td>
                  <td>${o.x.operator || ''}</td>
                  <td class="actions">${delBtn(o.x)}</td>
                </tr>`;
              })}</tbody>
            </table></div>${more(shown.length, rows.length)}
            <p class="muted small">Với "Đo kiểm": số lượng là chênh lệch so với sổ sách (lần đo đầu tiên = tồn đầu kỳ), thể tích là thể tích đo được.</p>`
          : empty('Không có giao dịch', 'Không có giao dịch trong khoảng thời gian/bộ lọc đã chọn.')}
      </section>`;
  }

  function exportLog() {
    const res = logData();
    KN.ui.exportXlsx(`Nhat_ky_giao_dich_${res.from}_${res.to}.xlsx`, [{
      name: 'Nhật ký',
      title: 'NHẬT KÝ GIAO DỊCH BỒN NGUYÊN LIỆU',
      note: `Khoảng: ${fmt.dayKey(res.from)} – ${fmt.dayKey(res.to)} · Xuất lúc ${fmt.dt(Date.now())}`,
      columns: [
        { header: 'Thời gian', type: 'datetime', width: 17 },
        { header: 'Loại', type: 'text', width: 11 },
        { header: 'Bồn', type: 'text', width: 9 },
        { header: 'Nguyên liệu', type: 'text', width: 26 },
        { header: 'Số lượng (kg)', type: 'number', decimals: 2, width: 13 },
        { header: 'Tồn trước (kg)', type: 'number', decimals: 1, width: 14 },
        { header: 'Tồn sau (kg)', type: 'number', decimals: 1, width: 13 },
        { header: 'Chiều cao đo (mm)', type: 'number', decimals: 0, width: 13 },
        { header: 'Số lô', type: 'text', width: 14 },
        { header: 'Nhà cung cấp', type: 'text', width: 20 },
        { header: 'Chứng từ', type: 'text', width: 12 },
        { header: 'Mẻ / lệnh SX', type: 'text', width: 12 },
        { header: 'Sản phẩm', type: 'text', width: 18 },
        { header: 'Lý do', type: 'text', width: 18 },
        { header: 'Người thực hiện', type: 'text', width: 16 },
        { header: 'Ghi chú', type: 'text', width: 30 },
      ],
      rows: res.rows.map((o) => [
        new Date(o.x.ts), KN.ui.txLabel(o.x.type), o.t.code, o.x.materialName || '', o.r ? KN.txQty(o.r) : null,
        o.r ? o.r.before : null, o.r ? o.r.after : null, o.x.type === 'measure' && o.x.heightMm != null ? o.x.heightMm : null,
        o.x.lot || '', o.x.supplier || '', o.x.docNo || '', o.x.batchNo || '', o.x.product || '', o.x.reason || '', o.x.operator || '', o.x.note || '',
      ]),
    }]);
  }

  KN.pages.log = {
    title: 'Nhật ký giao dịch',
    render(param, query) {
      if (query && query.tank != null) { Lg.tank = query.tank; Lg.range = { preset: 'all' }; }
      if (query && query.type != null) Lg.type = query.type;
      Lg.limit = PAGE;
      return html`
        <section class="card filters">
          <div class="toolbar">
            ${KN.ui.rangeControls(Lg.range, 'lg')}
            <div class="field field-inline"><label for="lg-type">Loại</label>
              <select id="lg-type"><option value="">Tất cả</option>${Object.entries(C.TX_TYPES).map(([k, v]) => html`<option value="${k}" ${Lg.type === k ? 'selected' : ''}>${v.label}</option>`)}</select></div>
            <div class="field field-inline"><label for="lg-tank">Bồn</label><select id="lg-tank">${KN.ui.tankOptions(Lg.tank, { all: true })}</select></div>
            <div class="field field-inline grow"><label class="sr-only" for="lg-q">Tìm</label>
              <div class="search">${icon('search')}<input id="lg-q" type="search" placeholder="Lô, mẻ, sản phẩm, người, ghi chú…" value="${Lg.q}"></div></div>
            <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button></div>
          </div>
        </section>
        <div data-slot="body"></div>`;
    },
    mount(root) {
      const draw = () => { root.querySelector('[data-slot="body"]').innerHTML = logBody(logData()); };
      this._draw = draw;
      KN.ui.bindRange(root, Lg.range, () => { Lg.limit = PAGE; draw(); });
      root.querySelector('#lg-type').addEventListener('change', (e) => { Lg.type = e.target.value; Lg.limit = PAGE; draw(); });
      root.querySelector('#lg-tank').addEventListener('change', (e) => { Lg.tank = e.target.value; Lg.limit = PAGE; draw(); });
      root.querySelector('#lg-q').addEventListener('input', KN.ui.debounce((e) => { Lg.q = e.target.value; Lg.limit = PAGE; draw(); }, 200));
      root.querySelector('[data-act="xlsx"]').addEventListener('click', exportLog);
      root.addEventListener('click', (e) => { if (e.target.closest('[data-act="more"]')) { Lg.limit += PAGE; draw(); } });
      draw();
    },
    update() { if (this._draw) this._draw(); },
  };

  KN.queryTx = query;
})();
