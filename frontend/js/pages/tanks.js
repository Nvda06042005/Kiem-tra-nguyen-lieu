/* KovaNano — Trang Bồn chứa (danh sách) và Chi tiết bồn */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, badge, meter, empty, txChip } = KN.ui;
  const ATTN = new Set(['reorder', 'low', 'critical', 'empty', 'over']);

  /* ================================================================== *
   *  DANH SÁCH BỒN
   * ================================================================== */
  const list = { q: '', status: 'all', material: '', sort: 'code', dir: 1 };

  const COLS = [
    { k: 'code', label: 'Bồn', get: (m) => m.tank.code, text: true },
    { k: 'mat', label: 'Nguyên liệu', get: (m) => (m.material ? m.material.name : ''), text: true },
    { k: 'status', label: 'Trạng thái', get: (m) => m.info.rank },
    { k: 'pct', label: 'Mức', title: 'Mức hiện tại, % dung tích toàn phần', get: (m) => (m.hasData ? m.pct : -1), num: true },
    { k: 'h', label: 'Cao (mm)', title: 'Chiều cao chất lỏng tính từ đáy bồn', get: (m) => (m.hasData ? m.heightMm : -1), num: true },
    { k: 'kg', label: 'Tồn (kg)', get: (m) => (m.hasData ? m.balanceKg : -1), num: true },
    { k: 'L', label: 'Thể tích (L)', get: (m) => (m.hasData ? m.volL : -1), num: true },
    { k: 'cap', label: 'Dung tích (L)', get: (m) => m.capL, num: true },
    { k: 'ull', label: 'Còn nạp (kg)', title: 'Còn nạp được tới mức nạp tối đa an toàn', get: (m) => (m.hasData ? m.ullageKg : -1), num: true },
    { k: 'adu', label: 'TB/ngày (kg)', title: 'Trung bình tiêu thụ thực tế mỗi ngày', get: (m) => (m.adu == null ? -1 : m.adu), num: true },
    { k: 'days', label: 'Đủ dùng', title: 'Số ngày còn đủ dùng theo trung bình tiêu thụ', get: (m) => (m.daysLeft == null ? 1e12 : Number.isFinite(m.daysLeft) ? m.daysLeft : 1e11), num: true, asc: true },
    { k: 'refill', label: 'Nạp gần nhất', get: (m) => (m.lastRefill ? Date.parse(m.lastRefill.tx.ts) : 0) },
  ];

  function filtered() {
    const st = KN.store;
    const q = list.q.trim().toLowerCase();
    let rows = st.tanksSorted().map((t) => st.metrics(t.id));
    if (list.status === 'attention') rows = rows.filter((m) => ATTN.has(m.status));
    else if (list.status !== 'all') rows = rows.filter((m) => m.status === list.status);
    if (list.material) rows = rows.filter((m) => m.tank.materialId === list.material);
    if (q) rows = rows.filter((m) => [m.tank.code, m.tank.name, m.tank.location, m.material && m.material.name, m.material && m.material.code].some((s) => s && String(s).toLowerCase().includes(q)));
    const col = COLS.find((c) => c.k === list.sort) || COLS[0];
    rows.sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      const r = col.text ? String(x).localeCompare(String(y), 'vi', { numeric: true }) : x - y;
      return r * list.dir || a.tank.code.localeCompare(b.tank.code, 'vi', { numeric: true });
    });
    return rows;
  }

  function tableHtml(rows) {
    if (!rows.length) return empty('Không có bồn phù hợp', 'Thử bỏ bớt bộ lọc hoặc từ khóa tìm kiếm.');
    const withData = rows.filter((m) => m.hasData);
    const sum = (f) => withData.reduce((a, m) => a + f(m), 0);
    const th = (c) => {
      const active = list.sort === c.k;
      return html`<th class="${c.num ? 'num' : ''}" aria-sort="${active ? (list.dir > 0 ? 'ascending' : 'descending') : 'none'}">
        <button type="button" class="sort" data-sort="${c.k}" title="${c.title || ''}">${c.label}<span class="sort-ic" aria-hidden="true">${active ? (list.dir > 0 ? '▲' : '▼') : ''}</span></button></th>`;
    };
    return html`
      <div class="table-wrap">
        <table class="data tanks-table">
          <caption class="sr-only">Danh sách bồn chứa và mức hiện tại</caption>
          <thead><tr>${COLS.map(th)}<th class="actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>${rows.map((m) => {
            const t = m.tank;
            return html`<tr class="${m.status === 'critical' || m.status === 'empty' || m.status === 'over' ? 'row-alert' : ''}">
              <td><a class="strong-link" href="#/tank/${encodeURIComponent(t.id)}" title="${t.location || ''}">${t.code}</a></td>
              <td>${m.material ? m.material.name : html`<span class="muted">Chưa gán</span>`}</td>
              <td>${badge(m.status)}</td>
              <td class="num"><div class="meter-cell">${meter(m.pct, m.status)}<span>${m.hasData ? fmt.pct(m.pct) : '—'}</span></div></td>
              <td class="num">${m.hasData ? fmt.n(m.heightMm, 0) : '—'}</td>
              <td class="num strong">${m.hasData ? fmt.n(m.balanceKg, 1) : '—'}</td>
              <td class="num">${m.hasData ? fmt.n(m.volL, 1) : '—'}</td>
              <td class="num">${fmt.n(m.capL, 0)}</td>
              <td class="num">${m.hasData ? fmt.n(m.ullageKg, 0) : '—'}</td>
              <td class="num">${m.adu == null ? '—' : fmt.n(m.adu, 1)}</td>
              <td class="num">${fmt.days(m.daysLeft)}</td>
              <td>${m.lastRefill ? fmt.dtShort(m.lastRefill.tx.ts) : html`<span class="muted">—</span>`}</td>
              <td class="actions">
                <button type="button" class="btn btn-sm btn-ghost" data-action="refill" data-tank="${t.id}" title="Nạp vào bồn ${t.code}">${icon('refill')}<span class="sr-only">Nạp vào bồn ${t.code}</span></button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="usage" data-tank="${t.id}" title="Xuất dùng từ bồn ${t.code}">${icon('usage')}<span class="sr-only">Xuất dùng từ bồn ${t.code}</span></button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="measure" data-tank="${t.id}" title="Đo kiểm bồn ${t.code}">${icon('measure')}<span class="sr-only">Đo kiểm bồn ${t.code}</span></button>
              </td>
            </tr>`;
          })}</tbody>
          <tfoot><tr>
            <th scope="row" colspan="5">Tổng ${rows.length} bồn (${withData.length} có dữ liệu)</th>
            <td class="num strong">${fmt.n(sum((m) => m.balanceKg), 0)}</td>
            <td class="num">${fmt.n(sum((m) => m.volL), 0)}</td>
            <td class="num">${fmt.n(rows.reduce((a, m) => a + m.capL, 0), 0)}</td>
            <td class="num">${fmt.n(sum((m) => m.ullageKg), 0)}</td>
            <td class="num">${fmt.n(sum((m) => m.adu || 0), 0)}</td>
            <td colspan="2"></td><td class="actions"></td>
          </tr></tfoot>
        </table>
      </div>`;
  }

  function exportTanks() {
    const rows = filtered();
    const now = Date.now();
    KN.ui.exportXlsx(`Muc_bon_${KN.ui.stamp()}.xlsx`, [{
      name: 'Mức bồn',
      title: `MỨC BỒN NGUYÊN LIỆU — ${KN.store.settings.plantName || ''}`.trim(),
      note: `Thời điểm: ${fmt.dt(now)} · TB tiêu thụ tính trên ${KN.store.settings.avgWindowDays} ngày gần nhất`,
      columns: [
        { header: 'Mã bồn', width: 10, type: 'text' },
        { header: 'Tên bồn', width: 16, type: 'text' },
        { header: 'Loại bồn', width: 20, type: 'text' },
        { header: 'Vị trí', width: 20, type: 'text' },
        { header: 'Nguyên liệu', width: 26, type: 'text' },
        { header: 'KLR (kg/L)', width: 10, type: 'number', decimals: 3 },
        { header: 'Trạng thái', width: 16, type: 'text' },
        { header: '% dung tích', width: 11, type: 'number', decimals: 1 },
        { header: 'Chiều cao (mm)', width: 13, type: 'number', decimals: 0 },
        { header: 'Tồn (kg)', width: 12, type: 'number', decimals: 1 },
        { header: 'Thể tích (L)', width: 12, type: 'number', decimals: 1 },
        { header: 'Dung tích (L)', width: 12, type: 'number', decimals: 0 },
        { header: 'Mức nạp tối đa (%)', width: 12, type: 'number', decimals: 0 },
        { header: 'Còn nạp được (kg)', width: 14, type: 'number', decimals: 1 },
        { header: 'Thể tích chết (L)', width: 12, type: 'number', decimals: 0 },
        { header: 'TB tiêu thụ/ngày (kg)', width: 14, type: 'number', decimals: 1 },
        { header: 'Đủ dùng (ngày)', width: 12, type: 'number', decimals: 1 },
        { header: 'Dự kiến hết', width: 17, type: 'datetime' },
        { header: 'Điểm cần nạp (kg)', width: 14, type: 'number', decimals: 1 },
        { header: 'Nạp gần nhất', width: 17, type: 'datetime' },
        { header: 'Đo gần nhất', width: 17, type: 'datetime' },
      ],
      rows: rows.map((m) => [
        m.tank.code, m.tank.name, C.tankModelText(m.tank), m.tank.location || '', m.material ? m.material.name : '', m.density,
        m.info.label, m.hasData ? m.pct : null, m.hasData ? m.heightMm : null, m.hasData ? m.balanceKg : null,
        m.hasData ? m.volL : null, m.capL, m.maxFillPct, m.hasData ? m.ullageKg : null, m.deadL,
        m.adu, m.daysLeft != null && Number.isFinite(m.daysLeft) ? m.daysLeft : null, m.emptyAt ? new Date(m.emptyAt) : null,
        m.ropKg, m.lastRefill ? new Date(m.lastRefill.tx.ts) : null, m.lastMeasure ? new Date(m.lastMeasure.tx.ts) : null,
      ]),
    }]);
  }

  KN.pages.tanks = {
    title: 'Bồn chứa',
    render(param, query) {
      if (query && query.f) list.status = query.f;
      if (query && query.m != null) list.material = query.m;
      const opts = [['all', 'Tất cả trạng thái'], ['attention', 'Cần chú ý'], ...Object.entries(C.STATUS).map(([k, v]) => [k, v.label])];
      return html`
        <section class="card">
          <div class="toolbar">
            <div class="field field-inline grow">
              <label class="sr-only" for="tk-q">Tìm bồn</label>
              <div class="search">${icon('search')}<input id="tk-q" type="search" placeholder="Tìm mã bồn, tên, nguyên liệu, vị trí…" value="${list.q}"></div>
            </div>
            <div class="field field-inline"><label for="tk-st">Trạng thái</label>
              <select id="tk-st">${opts.map(([v, l]) => html`<option value="${v}" ${list.status === v ? 'selected' : ''}>${l}</option>`)}</select></div>
            <div class="field field-inline"><label for="tk-mat">Nguyên liệu</label>
              <select id="tk-mat">${KN.ui.materialOptions(list.material, { all: true })}</select></div>
            <div class="toolbar-end">
              <button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button>
              <button type="button" class="btn btn-primary" data-action="tank-new">${icon('plus')}Thêm bồn</button>
            </div>
          </div>
          <div data-slot="table"></div>
        </section>`;
    },
    mount(root) {
      const draw = () => { root.querySelector('[data-slot="table"]').innerHTML = tableHtml(filtered()); };
      root.querySelector('#tk-q').addEventListener('input', KN.ui.debounce((e) => { list.q = e.target.value; draw(); }, 150));
      root.querySelector('#tk-st').addEventListener('change', (e) => { list.status = e.target.value; draw(); });
      root.querySelector('#tk-mat').addEventListener('change', (e) => { list.material = e.target.value; draw(); });
      root.querySelector('[data-act="xlsx"]').addEventListener('click', exportTanks);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sort]');
        if (!b) return;
        const k = b.dataset.sort;
        if (list.sort === k) list.dir = -list.dir;
        else { const c = COLS.find((x) => x.k === k); list.sort = k; list.dir = c.text || c.asc ? 1 : -1; }
        draw();
        const again = root.querySelector(`[data-sort="${k}"]`);
        if (again) again.focus();
      });
      draw();
    },
    update(root) {
      root.querySelector('[data-slot="table"]').innerHTML = tableHtml(filtered());
    },
  };

  /* ================================================================== *
   *  CHI TIẾT BỒN
   * ================================================================== */
  const detail = { days: 30 };

  function geoText(t, geo) {
    const p = geo.parts || {};
    if (p.kind === 'vcyl') {
      const b = (C.BOTTOM_TYPES[p.bottom] || {}).label || '';
      let s = `Trụ đứng D ${fmt.n(p.D, 0)} × H ${fmt.n(p.H, 0)} mm · ${b.toLowerCase()}`;
      if (p.bottom === 'cone') s += ` cao ${fmt.n(p.bottomH, 0)} mm` + (p.outletD > 0 ? `, cửa xả Ø${fmt.n(p.outletD, 0)} mm` : '');
      else if (p.bottomH > 0) s += ` sâu ${fmt.n(p.bottomH, 0)} mm`;
      return s;
    }
    if (p.kind === 'hcyl') return `Trụ nằm ngang D ${fmt.n(p.D, 0)} × L ${fmt.n(p.L, 0)} mm · đầu ${((C.HEAD_TYPES[p.heads] || {}).label || '').toLowerCase()}${p.headDepth > 0 ? ` (sâu ${fmt.n(p.headDepth, 0)} mm/đầu)` : ''}`;
    if (p.kind === 'rect') return `Hộp chữ nhật ${fmt.n(p.L, 0)} × ${fmt.n(p.W, 0)} × ${fmt.n(p.H, 0)} mm`;
    if (p.kind === 'table') return `Theo barem ${(t.table || []).length} điểm, cao tối đa ${fmt.n(p.H, 0)} mm`;
    return 'Chưa cấu hình kích thước';
  }

  /** Số lô, nhà cung cấp, chứng từ, số mẻ, sản phẩm, lý do điều chỉnh, ghi chú: phiếu mới không còn ô nhập — chỉ giao dịch cũ có. */
  function txDetail(x, r) {
    const bits = [];
    if (x.type === 'refill') {
      if (x.lot) bits.push('Lô ' + x.lot);
      if (x.supplier) bits.push(x.supplier);
      if (x.docNo) bits.push('CT ' + x.docNo);
    } else if (x.type === 'usage') {
      if (x.batchNo) bits.push('Mẻ ' + x.batchNo);
      if (x.product) bits.push(x.product);
    } else if (x.type === 'adjust') {
      if (x.reason) bits.push(x.reason);
    } else if (x.type === 'measure') {
      if (x.heightMm != null) bits.push('Cao ' + fmt.mm(x.heightMm));
      if (r && r.opening) bits.push('Tồn đầu kỳ');
      else if (r && r.before > 0) bits.push(`Chênh lệch ${fmt.signed((r.variance / r.before) * 100, '%', 2)}`);
    }
    if (x.note) bits.push(x.note);
    return bits.join(' · ');
  }
  KN.txDetail = txDetail;

  /** Số lượng hiển thị cho 1 dòng sổ (kg, có dấu). */
  const txQty = (r) => (r.tx.type === 'measure' ? (r.opening ? r.after : r.variance) : r.delta);
  KN.txQty = txQty;

  function detailCharts(root, t, m) {
    const st = KN.store;
    const now = Date.now();
    const kf = st.keyOf();
    const todayKey = kf(now);
    const fromKey = C.addDays(todayKey, -(detail.days - 1));
    const x0 = C.dayStartMs(fromKey, st.settings.dayStartHour);
    const rows = st.replayOf(t.id).rows;
    const dens = m.density;
    const kgAt = (pct) => (m.capL * pct * dens) / 100;
    const refs = [];
    if (m.capL > 0) {
      refs.push({ value: m.maxFillKg, label: `Mức nạp tối đa ${fmt.n(m.maxFillPct, 0)}%` });
      refs.push({ value: kgAt(t.lowPct), label: `Ngưỡng thấp ${fmt.n(t.lowPct, 0)}%` });
    }
    if (m.ropKg != null && m.ropKg > kgAt(t.lowPct) * 1.08) refs.push({ value: m.ropKg, label: `Điểm cần nạp ${fmt.kg(m.ropKg, 0)}` });
    KN.charts.lineChart(root.querySelector('[data-slot="stock"]'), {
      height: 240,
      unit: 'kg',
      x0, x1: now,
      yMax: m.capKg,
      refLines: refs,
      ariaLabel: `Tồn kho bồn ${t.code} trong ${detail.days} ngày`,
      emptyText: 'Chưa có giao dịch trong khoảng này',
      points: rows.map((r) => ({
        t: Date.parse(r.tx.ts),
        v: Math.max(0, r.after),
        title: `${fmt.dt(r.tx.ts)} · ${KN.ui.txLabel(r.tx.type)}`,
        tip: [{ value: fmt.signed(txQty(r), 'kg'), label: r.tx.type === 'measure' ? (r.opening ? 'tồn đầu kỳ' : 'chênh lệch đo') : 'thay đổi' }],
      })),
    });
    const L = C.dailyLedger(rows, fromKey, todayKey, kf);
    const done = L.filter((d) => d.key !== todayKey);
    const avg = m.adu;
    KN.charts.barChart(root.querySelector('[data-slot="cons"]'), {
      height: 220,
      unit: 'kg',
      ariaLabel: `Tiêu thụ theo ngày của bồn ${t.code}`,
      refLine: avg != null ? { value: avg, label: `TB ${m.avg ? m.avg.days : ''} ngày: ${fmt.kg(avg, 1)}` } : null,
      data: L.map((d) => ({
        label: fmt.dayShort(d.key),
        value: d.consumption,
        partial: d.key === todayKey,
        tipTitle: `${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === todayKey ? ' (đang trong ngày)' : ''}`,
        tip: [
          { value: fmt.kg(d.consumption), label: 'tiêu thụ thực tế' },
          { value: fmt.kg(d.usage), label: `xuất đã ghi (${d.usageCount} lần)` },
          { value: fmt.kg(d.refill), label: `nạp vào (${d.refillCount} lần)` },
          ...(Math.abs(d.measVar) > 1e-6 ? [{ value: fmt.signed(d.measVar, 'kg'), label: 'chênh lệch đo' }] : []),
          { value: fmt.kg(d.close), label: 'tồn cuối ngày' },
        ],
      })),
    });
    root.querySelector('[data-slot="cons-sum"]').textContent = done.length
      ? `Tổng ${detail.days} ngày: ${fmt.kg(L.reduce((a, d) => a + d.consumption, 0), 0)} · nạp ${fmt.kg(L.reduce((a, d) => a + d.refill, 0), 0)} (${L.reduce((a, d) => a + d.refillCount, 0)} lần)`
      : '';
  }

  function detailBody(t, m) {
    const st = KN.store;
    const geo = m.geo;
    const rows = st.replayOf(t.id).rows;
    const lots = C.fifoLots(rows).reverse();
    const recent = rows.slice(-40).reverse();
    const s = st.settings;
    const kv = (label, value, sub) => html`<div><dt>${label}</dt><dd>${value}${sub ? html` <span class="muted">${sub}</span>` : ''}</dd></div>`;
    return html`
      <div class="detail-top">
        <section class="card tank-visual">
          <h2 class="sr-only">Hình bồn và mức hiện tại</h2>
          ${KN.charts.tankSvg(m, { size: 'lg', w: 340, h: 280 })}
          <div class="tv-figs">
            <div class="tv-pct">${m.hasData ? fmt.pct(m.pct) : '—'}</div>
            <div class="muted">${m.hasData ? html`${fmt.L(m.volL)} · cao ${fmt.mm(m.heightMm)}` : 'Chưa có dữ liệu — hãy đo kiểm để ghi tồn đầu kỳ'}</div>
          </div>
        </section>
        <section class="card">
          <h2 class="card-title">Số liệu hiện tại</h2>
          <div class="mini-tiles">
            <div class="mini"><span>Tồn hiện tại</span><strong>${m.hasData ? fmt.kg(m.balanceKg) : '—'}</strong><em>${m.hasData ? fmt.L(m.volL) : ''}</em></div>
            <div class="mini"><span>Còn nạp được</span><strong>${m.hasData ? fmt.kg(m.ullageKg, 0) : '—'}</strong><em>tới mức an toàn ${fmt.n(m.maxFillPct, 0)}% · ${fmt.L(m.ullageL, 0)}</em></div>
            <div class="mini"><span>TB tiêu thụ/ngày</span><strong>${m.adu == null ? '—' : fmt.kg(m.adu, 1)}</strong><em>${m.avg ? `${m.avg.days} ngày gần nhất` : 'chưa đủ dữ liệu'}</em></div>
            <div class="mini"><span>Đủ dùng</span><strong>${fmt.days(m.daysLeft)}</strong><em>${m.emptyAt ? 'hết khoảng ' + fmt.dtShort(m.emptyAt) : ''}</em></div>
            <div class="mini"><span>Điểm cần nạp</span><strong>${m.ropKg == null ? '—' : fmt.kg(m.ropKg, 0)}</strong><em>${m.material ? `chờ hàng ${fmt.n(m.leadTimeDays)} + dự phòng ${fmt.n(m.safetyDays)} ngày` : 'chưa gán nguyên liệu'}</em></div>
            <div class="mini"><span>Hôm nay</span><strong>${fmt.kg(m.todayConsumption, 0)}</strong><em>đã dùng · nạp ${fmt.kg(m.todayRefill, 0)}</em></div>
          </div>
          <dl class="kv cols-2">
            ${kv('Nguyên liệu', m.material ? `${m.material.code} — ${m.material.name}` : 'Chưa gán', m.material ? `KLR ${fmt.n(m.density, 3)} kg/L` : '')}
            ${kv('Hình dạng', geoText(t, geo))}
            ${kv('Loại bồn', C.tankModelText(t) || 'Chưa chọn')}
            ${kv('Dung tích', geo.valid ? `${fmt.L(geo.capacityL)} · ${fmt.kg(m.capKg, 0)} khi đầy` : 'Chưa hợp lệ')}
            ${kv('Thể tích chết', m.deadL > 0 ? `${fmt.L(m.deadL)} · ${fmt.kg(m.deadKg)}` : 'Không khai báo')}
            ${kv('Ngưỡng cảnh báo', `Thấp ${fmt.n(t.lowPct, 0)}% · rất thấp ${fmt.n(t.critPct, 0)}% · tối đa ${fmt.n(t.maxFillPct, 0)}%`)}
            ${kv('Lần đo gần nhất', m.lastMeasure ? fmt.dt(m.lastMeasure.tx.ts) : '—', m.lastMeasure && !m.lastMeasure.opening && m.lastMeasure.before > 0 ? `chênh lệch ${fmt.signed((m.lastMeasure.variance / m.lastMeasure.before) * 100, '%', 2)}` : '')}
            ${kv('Lần nạp gần nhất', m.lastRefill ? fmt.dt(m.lastRefill.tx.ts) : '—', m.lastRefill ? fmt.kg(m.lastRefill.delta, 0) : '')}
            ${t.location ? kv('Vị trí', t.location) : ''}
          </dl>
        </section>
      </div>

      <section class="card">
        <header class="card-head wrap">
          <div><h2>Tồn kho theo thời gian</h2><p class="card-sub">kg · bậc thang theo từng giao dịch; đường nét đứt là các ngưỡng</p></div>
          <div class="field field-inline"><label for="td-days">Khoảng</label>
            <select id="td-days">${[7, 14, 30, 60, 90].map((d) => html`<option value="${d}" ${detail.days === d ? 'selected' : ''}>${d} ngày</option>`)}</select></div>
        </header>
        <div class="chart" data-slot="stock"></div>
      </section>

      <section class="card">
        <header class="card-head wrap"><div><h2>Tiêu thụ theo ngày</h2><p class="card-sub">kg/ngày · tiêu thụ thực tế = xuất đã ghi − chênh lệch đo · cột nhạt là hôm nay (chưa hết ngày)</p></div><span class="muted small" data-slot="cons-sum"></span></header>
        <div class="chart" data-slot="cons"></div>
      </section>

      <div class="grid-2 wide-right">
        <section class="card">
          <header class="card-head"><div><h2>Lần nạp còn trong bồn</h2><p class="card-sub">Ước tính theo nguyên tắc nhập trước – xuất trước (FIFO)</p></div></header>
          ${lots.length
            ? html`<div class="table-wrap"><table class="data">
                <thead><tr><th>Ngày nạp</th><th class="num">Còn lại (kg)</th></tr></thead>
                <tbody>${lots.map((l) => html`<tr><td>${fmt.dt(l.ts)}${l.origin === 'refill' ? '' : html` <span class="muted">· ${l.origin === 'opening' ? 'tồn đầu kỳ' : 'điều chỉnh'}</span>`}</td><td class="num">${fmt.n(l.kg, 1)}</td></tr>`)}</tbody>
              </table></div>
              <p class="muted small">Chất lỏng trong bồn trộn lẫn nhau; bảng này chỉ ước tính lượng còn lại của từng lần nạp theo quy ước FIFO, không phản ánh vị trí vật lý.</p>`
            : empty('Chưa có lần nạp nào', 'Ghi phiếu nạp hoặc đo mức để theo dõi lượng còn trong bồn.')}
        </section>
        <section class="card">
          <header class="card-head"><h2>Giao dịch gần đây</h2><a class="link" href="#/log?tank=${encodeURIComponent(t.id)}">Xem tất cả ${icon('chevronRight')}</a></header>
          ${recent.length
            ? html`<div class="table-wrap tall"><table class="data compact">
                <thead><tr><th>Thời gian</th><th>Loại</th><th class="num">Số lượng (kg)</th><th class="num">Tồn sau (kg)</th><th>Chi tiết</th><th class="actions"><span class="sr-only">Xóa</span></th></tr></thead>
                <tbody>${recent.map((r) => html`<tr>
                  <td class="nowrap">${fmt.dtShort(r.tx.ts)}</td><td>${txChip(r.tx.type)}</td>
                  <td class="num">${fmt.signed(txQty(r), '', 1)}</td><td class="num">${fmt.n(r.after, 1)}</td>
                  <td class="clip" title="${txDetail(r.tx, r)}">${txDetail(r.tx, r)}</td>
                  <td class="actions"><button type="button" class="btn btn-sm btn-ghost" data-action="tx-delete" data-id="${r.tx.id}" title="Xóa giao dịch">${icon('trash')}<span class="sr-only">Xóa giao dịch ${fmt.dt(r.tx.ts)}</span></button></td>
                </tr>`)}</tbody></table></div>`
            : empty('Chưa có giao dịch', 'Bắt đầu bằng "Đo kiểm" để ghi tồn đầu kỳ của bồn.', html`<button type="button" class="btn btn-primary" data-action="measure" data-tank="${t.id}">${icon('measure')}Đo kiểm</button>`)}
        </section>
      </div>
      <p class="muted small">Cảnh báo khi chênh lệch đo vượt ${fmt.n(s.varianceTolPct, 1)}% · TB tiêu thụ tính trên ${s.avgWindowDays} ngày đã kết thúc.</p>`;
  }

  KN.pages.tank = {
    title: 'Chi tiết bồn',
    titleFor(param) {
      const t = KN.store.tank(param);
      return t ? `Bồn ${t.code}` : 'Không tìm thấy bồn';
    },
    render(param) {
      const st = KN.store;
      const t = st.tank(param);
      if (!t) return html`<section class="card">${empty('Không tìm thấy bồn', 'Bồn có thể đã bị xóa.', html`<a class="btn" href="#/tanks">${icon('arrowLeft')}Về danh sách bồn</a>`)}</section>`;
      const m = st.metrics(t.id);
      const valid = m.geo.valid;
      return html`
        <div class="page-head">
          <a class="back" href="#/tanks">${icon('arrowLeft')}Bồn chứa</a>
          <div class="ph-main">
            <h2 class="ph-title">${t.name && t.name !== 'Bồn ' + t.code ? html`${t.code} <span class="muted">· ${t.name}</span>` : `Bồn ${t.code}`}</h2>
            ${badge(m.status)}
            <span class="muted">${m.material ? m.material.name : 'Chưa gán nguyên liệu'}</span>
          </div>
          <div class="ph-actions">
            <button type="button" class="btn btn-primary" data-action="refill" data-tank="${t.id}" ${valid ? '' : 'disabled'}>${icon('refill')}Nạp</button>
            <button type="button" class="btn" data-action="usage" data-tank="${t.id}" ${valid ? '' : 'disabled'}>${icon('usage')}Xuất dùng</button>
            <button type="button" class="btn" data-action="measure" data-tank="${t.id}" ${valid ? '' : 'disabled'}>${icon('measure')}Đo kiểm</button>
            <button type="button" class="btn" data-action="adjust" data-tank="${t.id}" ${valid ? '' : 'disabled'}>${icon('adjust')}Điều chỉnh</button>
            <button type="button" class="btn btn-ghost" data-action="barem" data-tank="${t.id}" ${valid ? '' : 'disabled'}>${icon('table')}Barem</button>
            <button type="button" class="btn btn-ghost" data-action="tank-edit" data-tank="${t.id}">${icon('pencil')}Sửa cấu hình</button>
          </div>
        </div>
        ${valid ? '' : html`<div class="banner tone-warning">${icon('alert')}<div>Bồn chưa có kích thước hợp lệ nên chưa tính được thể tích. Bấm <strong>Sửa cấu hình</strong> để nhập kích thước hoặc barem.</div></div>`}
        <div data-slot="body">${detailBody(t, m)}</div>`;
    },
    mount(root, param) {
      const t = KN.store.tank(param);
      if (!t) return;
      root.addEventListener('change', (e) => {
        if (e.target.id !== 'td-days') return;
        detail.days = +e.target.value;
        detailCharts(root, KN.store.tank(param), KN.store.metrics(param));
      });
      detailCharts(root, t, KN.store.metrics(t.id));
    },
    // Thay đổi dữ liệu → vẽ lại toàn trang (đơn giản, nhanh với vài nghìn giao dịch)
  };
})();
