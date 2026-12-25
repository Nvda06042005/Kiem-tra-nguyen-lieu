/* KovaNano — Trang Bồn chứa (danh sách) và Chi tiết bồn */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, badge, meter, empty, txChip, tankName, useSwitch, listText } = KN.ui;

  /* ================================================================== *
   *  DANH SÁCH BỒN — mỗi cột có nút ▾ để lọc / sắp xếp kiểu Excel
   * ================================================================== */
  /**
   * f: bộ lọc đang bật theo cột — cột chọn giá trị: [giá trị…]; cột số: { min, max }; cột ngày: { from, to } ('YYYY-MM-DD').
   */
  const list = { q: '', sort: 'code', dir: 1, f: {} };

  const has = (m) => m.hasData;
  const canFill = (m) => m.hasData && m.active; // bồn không dùng thì không tính "Còn nạp"
  const dataOr = (v) => (m) => (has(m) ? v(m) : null);
  /**
   * kind: 'set' chọn giá trị · 'num' lọc theo khoảng số · 'date' lọc theo khoảng ngày.
   * get: giá trị để sắp xếp; val: giá trị để lọc (null = không có số liệu → bị loại khi cột đang lọc theo khoảng);
   * dec: số chữ số thập phân hiển thị (lọc theo đúng số đang thấy trên bảng).
   */
  const COLS = [
    { k: 'code', label: 'Bồn', name: 'Bồn', kind: 'set', text: true, get: (m) => m.tank.code, val: (m) => m.tank.id },
    { k: 'status', label: 'Trạng thái', name: 'Trạng thái', title: 'Nút gạt: xanh ✓ đang dùng, đỏ ✕ không dùng', kind: 'set', get: (m) => m.info.rank, val: (m) => m.status },
    { k: 'pct', label: 'Mức', name: 'Mức', unit: '%', dec: 1, title: 'Mức hiện tại, % dung tích bồn', kind: 'num', num: true, val: dataOr((m) => m.pct) },
    { k: 'h', label: 'Cao (mm)', name: 'Cao', unit: 'mm', dec: 0, title: 'Mặt hàng trong bồn cao bao nhiêu, tính từ đáy (không phải chiều cao bồn)', kind: 'num', num: true, val: dataOr((m) => m.heightMm) },
    { k: 'kg', label: 'Tồn (kg)', name: 'Tồn', unit: 'kg', dec: 1, kind: 'num', num: true, val: dataOr((m) => m.balanceKg) },
    { k: 'L', label: 'Thể tích (L)', name: 'Thể tích', unit: 'L', dec: 1, kind: 'num', num: true, val: dataOr((m) => m.volL) },
    { k: 'cap', label: 'Dung tích (L)', name: 'Dung tích', unit: 'L', dec: 0, kind: 'num', num: true, val: (m) => m.capL },
    { k: 'dia', label: 'Đường kính (m)', lines: ['Đường', 'kính (m)'], name: 'Đường kính', unit: 'm', dec: 3, kind: 'num', num: true,
      title: 'Đường kính bồn xưởng đã nhập (nút Sửa của bồn, hoặc phiếu Đo mức)', val: (m) => diaM(m.tank) },
    { k: 'tall', label: 'Chiều cao bồn (m)', lines: ['Chiều cao', 'bồn (m)'], name: 'Chiều cao bồn', unit: 'm', dec: 3, kind: 'num', num: true,
      title: 'Chiều cao bồn từ miệng tới đáy: theo loại bồn, hoặc số đã nhập ở nút Sửa của bồn', val: (m) => tallM(m.tank) },
    { k: 'ull', label: 'Còn nạp (kg)', name: 'Còn nạp', unit: 'kg', dec: 0, title: 'Còn nạp được tới mức nạp tối đa an toàn', kind: 'num', num: true, val: (m) => (canFill(m) ? m.ullageKg : null) },
    { k: 'refill', label: 'Nạp gần nhất', lines: ['Nạp', 'gần nhất'], name: 'Nạp gần nhất', kind: 'date', get: (m) => (m.lastRefill ? Date.parse(m.lastRefill.tx.ts) : 0) },
    { k: 'alert', label: 'Cảnh báo', lines: ['Cảnh', 'báo'], name: 'Cảnh báo', kind: 'set', title: 'Nút gạt bật / tắt cảnh báo của từng bồn — bấm số ngưỡng để sửa',
      get: (m) => alertRank(m.tank), val: (m) => (alertOn(m.tank) ? 'on' : 'off') },
  ];
  /**
   * Kích thước bồn (m) như xưởng đã cho: đường kính chỉ bồn trụ có, chưa nhập (extra.noD — số trong cấu hình chỉ là số tạm) thì null;
   * chiều cao bồn trụ đứng theo số đã nhập hoặc theo loại bồn (tankHeight), chưa có thì null. Không tự tính hay gợi ý số.
   */
  const usesD = (t) => t.shape === 'vcyl' || t.shape === 'hcyl';
  const usesH = (t) => t.shape === 'vcyl';
  const diaM = (t) => (usesD(t) && !t.noD && +t.D > 0 ? +t.D / 1000 : null);
  const tallM = (t) => (usesH(t) && C.tankHeight(t) > 0 ? C.tankHeight(t) / 1000 : null);
  const NO_DATA = 'chưa có dữ liệu';
  /** Ô kích thước: số (m) · "chưa có dữ liệu" (hai hàng khi cột hẹp) · "—" khi kiểu bồn không có số này. */
  function sizeCell(v, applies) {
    if (!applies) return html`<span class="muted" title="Không áp dụng cho kiểu bồn này">—</span>`;
    return v == null ? html`<span class="muted td-nodata"><span>chưa có</span> <span>dữ liệu</span></span>` : fmt.n(v, 3);
  }
  /** Ô kích thước trong file Excel: số (m) · "chưa có dữ liệu" · trống khi kiểu bồn không có số này. */
  const xlSize = (v, applies) => (!applies ? null : v == null ? NO_DATA : v);
  /** Cảnh báo của bồn: bật? · thứ tự sắp xếp (tắt → chỉ báo gần hết → ngưỡng nhỏ → lớn) · chữ ngắn dưới nút gạt. */
  const alertOn = (t) => !!(t.alert && t.alert.on === true);
  const alertKg = (t) => (alertOn(t) && +t.alert.kg > 0 ? +t.alert.kg : null);
  const alertRank = (t) => (!alertOn(t) ? -1 : alertKg(t) == null ? 0 : alertKg(t));
  function alertShort(t) {
    if (!alertOn(t)) return 'Tắt';
    const kg = alertKg(t);
    if (kg == null) return `≤ ${C.NEAR_EMPTY_PCT}%`;
    return `≤ ${fmt.n(kg, kg >= 100 ? 0 : 1)} kg`;
  }
  /** Chữ ngưỡng trong ô: số và "kg" tách hai phần — cột hẹp (VD màn hình 1280px, ngưỡng 5 chữ số) thì "kg" xuống dòng. */
  function alertShortHtml(t) {
    const s = alertShort(t);
    return s.endsWith(' kg') ? html`<span>${s.slice(0, -3)}</span> <span>kg</span>` : s;
  }
  const ALERT_SET = { on: 'Đang bật', off: 'Đang tắt' };
  /** Ô "Cảnh báo": nút gạt (role="switch") + ngưỡng; tài khoản chỉ xem thấy nút gạt bị khóa. */
  function alertCell(t) {
    const on = alertOn(t);
    const edit = KN.api.can.write();
    const what = on ? KN.ui.alertText(t.alert, KN.store.metrics(t.id)).toLowerCase() : 'đang tắt';
    return html`<div class="al-cell">
      <button type="button" class="al-sw" role="switch" aria-checked="${on ? 'true' : 'false'}" data-alert-sw="${t.id}" ${edit ? '' : 'disabled'}
        aria-label="Cảnh báo bồn ${C.tankRef(t)}" title="${on ? `Đang bật (${what}) — bấm để tắt` : 'Đang tắt — bấm để bật và đặt ngưỡng'}"><span class="al-knob" aria-hidden="true"></span></button>
      ${on && edit
        ? html`<button type="button" class="al-lim" data-alert-edit="${t.id}" aria-label="Sửa ngưỡng cảnh báo bồn ${C.tankRef(t)} (${what})" title="Sửa ngưỡng cảnh báo">${alertShortHtml(t)}</button>`
        : html`<span class="al-lim${on ? '' : ' is-off'}">${alertShortHtml(t)}</span>`}
    </div>`;
  }
  /**
   * Dòng nhỏ dưới mã bồn ở bảng Bồn chứa: bồn là loại nào — "2m3", "14m3", "Tote", "Phuy", cỡ tự nhập "10m3"; bồn của mã gồm nhiều bồn:
   * tên bồn đó (VD "14m3"); bồn pasti thêm tên gọi ở xưởng ("P5 · 2m3"). Chưa chọn loại bồn thì '' (ô ghi "chưa chọn loại bồn").
   */
  const typeLine = (t) => (t.partName ? C.tankLabel(t) : [C.tankLabel(t), C.tankModelText(t)].filter(Boolean).join(' · '));
  const NO_TYPE = 'chưa chọn loại bồn';
  const colOf = (k) => COLS.find((c) => c.k === k);
  const sortVal = (c, m) => (c.get ? c.get(m) : (() => { const v = c.val(m); return v == null ? -1 : v; })());
  const roundTo = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

  function passes(c, f, m, kf) {
    if (c.kind === 'set') return f.includes(c.val(m));
    if (c.kind === 'date') {
      if (!m.lastRefill) return false;
      const k = kf(Date.parse(m.lastRefill.tx.ts));
      return (!f.from || k >= f.from) && (!f.to || k <= f.to);
    }
    const raw = c.val(m);
    if (raw == null || !Number.isFinite(raw)) return false;
    const v = roundTo(raw, c.dec);
    return (f.min == null || v >= f.min) && (f.max == null || v <= f.max);
  }

  function filtered() {
    const st = KN.store;
    const kf = st.keyOf();
    const q = list.q.trim().toLowerCase();
    let rows = st.tanksSorted().map((t) => st.metrics(t.id));
    for (const c of COLS) {
      const f = list.f[c.k];
      if (f) rows = rows.filter((m) => passes(c, f, m, kf));
    }
    if (q) rows = rows.filter((m) => [m.tank.code, typeLine(m.tank), C.TANK_KINDS[C.tankKind(m.tank)].label].some((s) => s && String(s).toLowerCase().includes(q)));
    const col = colOf(list.sort) || COLS[0];
    rows.sort((a, b) => {
      const x = sortVal(col, a), y = sortVal(col, b);
      const r = col.text ? String(x).localeCompare(String(y), 'vi', { numeric: true }) : x - y;
      return r * list.dir || a.tank.code.localeCompare(b.tank.code, 'vi', { numeric: true });
    });
    return rows;
  }

  /** Mô tả ngắn một bộ lọc (chip phía trên bảng, ghi chú khi xuất Excel). */
  function filterText(c, f) {
    if (c.kind === 'set') {
      const names = c.k === 'status'
        ? f.map((s) => (C.STATUS[s] || {}).label || s)
        : c.k === 'alert' ? f.map((v) => ALERT_SET[v] || v)
          : f.map((id) => { const t = KN.store.tank(id); return t ? tankName(t) : '?'; });
      return `${c.name}: ${names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ')}`;
    }
    if (c.kind === 'date') {
      const a = f.from ? fmt.dayKey(f.from) : '', b = f.to ? fmt.dayKey(f.to) : '';
      return `${c.name}: ${a && b ? `${a} – ${b}` : a ? `từ ${a}` : `đến ${b}`}`;
    }
    const u = c.unit === '%' ? '%' : ` ${c.unit}`;
    const a = f.min != null ? fmt.n(f.min, 3) + u : '', b = f.max != null ? fmt.n(f.max, 3) + u : '';
    return `${c.name}: ${a && b ? `${a} – ${b}` : a ? `từ ${a}` : `đến ${b}`}`;
  }

  function chipsHtml() {
    const on = COLS.filter((c) => list.f[c.k]);
    if (!on.length) return '';
    return html`<div class="filter-chips" role="group" aria-label="Bộ lọc đang bật">
      ${on.map((c) => html`<button type="button" class="fchip" data-unf="${c.k}" aria-label="Bỏ lọc ${filterText(c, list.f[c.k])}">${filterText(c, list.f[c.k])}${icon('x')}</button>`)}
      ${on.length > 1 ? html`<button type="button" class="btn btn-sm btn-ghost" data-unf="*">Bỏ hết lọc</button>` : ''}
    </div>`;
  }

  /** Tên cột: bảng chật thì xuống dòng giữa chữ và đơn vị ("Dung tích" / "(L)") hoặc theo c.lines ("Nạp" / "gần nhất"), không ngắt giữa một cụm. */
  function thLabel(c) {
    const m = /^(.*\S)\s+(\([^)]*\))$/.exec(c.label);
    const parts = c.lines || (m ? [m[1], m[2]] : [c.label]);
    return html`<span class="th-lab">${parts.map((p, i) => html`${i ? ' ' : ''}<span>${p}</span>`)}</span>`;
  }

  function tableHtml(rows) {
    const anyFilter = COLS.some((c) => list.f[c.k]) || list.q.trim();
    const withData = rows.filter(has);
    const offN = rows.filter((m) => !m.active).length;
    const sum = (f) => withData.reduce((a, m) => a + f(m), 0);
    const th = (c) => {
      const active = list.sort === c.k;
      const on = !!list.f[c.k];
      return html`<th scope="col" class="${c.num ? 'num' : ''}" aria-sort="${active ? (list.dir > 0 ? 'ascending' : 'descending') : 'none'}">
        <div class="th-in">
          <button type="button" class="sort" data-sort="${c.k}" title="${c.title || 'Bấm để sắp xếp'}">${thLabel(c)}<span class="sort-ic" aria-hidden="true">${active ? (list.dir > 0 ? '▲' : '▼') : ''}</span></button>
          <button type="button" class="colf-btn${on ? ' is-on' : ''}" data-colf="${c.k}" aria-haspopup="dialog" aria-expanded="${pop && pop.k === c.k ? 'true' : 'false'}"
            aria-label="Lọc, sắp xếp cột ${c.name}${on ? ' (đang lọc)' : ''}" title="${on ? 'Đang lọc — bấm để sửa' : 'Lọc / sắp xếp'}">${icon(on ? 'filter' : 'chevronDown')}</button>
        </div></th>`;
    };
    return html`
      <div class="table-wrap">
        <table class="data tanks-table">
          <caption class="sr-only">Danh sách bồn chứa và mức hiện tại</caption>
          <thead><tr>${COLS.map(th)}<th class="actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>${rows.length ? rows.map((m) => {
            const t = m.tank;
            const sub = typeLine(t);
            const name = C.tankRef(t);
            return html`<tr class="${m.active ? (m.status === 'critical' || m.status === 'empty' || m.status === 'over' ? 'row-alert' : '') : 'row-off'}">
              <td class="tk-cell"><a class="strong-link" href="#/tank/${encodeURIComponent(t.id)}">${t.code}</a>${sub
                ? html` <span class="tk-sub">${sub.replace(/số /g, 'số\u00a0')}</span>`
                : html` <span class="tk-sub is-none">${NO_TYPE}</span>`}</td>
              <td><div class="use-cell">${useSwitch(t)}${badge(m.status)}</div></td>
              <td class="num"><div class="meter-cell">${meter(m.pct, m.status)}<span>${has(m) ? fmt.pct(m.pct) : '—'}</span></div></td>
              <td class="num">${has(m) ? fmt.n(m.heightMm, 0) : '—'}</td>
              <td class="num strong">${has(m) ? fmt.n(m.balanceKg, 1) : '—'}</td>
              <td class="num">${has(m) ? fmt.n(m.volL, 1) : '—'}</td>
              <td class="num">${fmt.n(m.capL, 0)}</td>
              <td class="num">${sizeCell(diaM(t), usesD(t))}</td>
              <td class="num">${sizeCell(tallM(t), usesH(t))}</td>
              <td class="num">${canFill(m) ? fmt.n(m.ullageKg, 0) : '—'}</td>
              <td class="td-when">${m.lastRefill ? fmt.dtShort(m.lastRefill.tx.ts) : html`<span class="muted">—</span>`}</td>
              <td>${alertCell(t)}</td>
              <td class="actions"><div class="row-acts">
                <button type="button" class="btn btn-sm btn-ghost" data-action="refill" data-tank="${t.id}" title="Nạp vào bồn ${name}">${icon('refill')}<span class="sr-only">Nạp vào bồn ${name}</span></button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="usage" data-tank="${t.id}" title="Xuất dùng từ bồn ${name}">${icon('usage')}<span class="sr-only">Xuất dùng từ bồn ${name}</span></button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="measure" data-tank="${t.id}" title="Đo mức bồn ${name}">${icon('measure')}<span class="sr-only">Đo mức bồn ${name}</span></button>
              </div></td>
            </tr>`;
          }) : html`<tr><td colspan="${COLS.length + 1}" class="empty-row">${anyFilter ? 'Không có bồn phù hợp — bỏ bớt bộ lọc hoặc từ khóa tìm kiếm.' : 'Chưa có bồn nào.'}</td></tr>`}</tbody>
          ${rows.length ? html`<tfoot><tr>
            <th scope="row" colspan="4">Tổng ${rows.length} bồn (${withData.length} có dữ liệu${offN ? `, ${offN} không dùng` : ''})</th>
            <td class="num strong">${fmt.n(sum((m) => m.balanceKg), 0)}</td>
            <td class="num">${fmt.n(sum((m) => m.volL), 0)}</td>
            <td class="num">${fmt.n(rows.reduce((a, m) => a + m.capL, 0), 0)}</td>
            <td></td><td></td>
            <td class="num">${fmt.n(sum((m) => (canFill(m) ? m.ullageKg : 0)), 0)}</td>
            <td></td><td class="nowrap">${fmt.n(rows.filter((m) => alertOn(m.tank)).length, 0)} bật</td><td class="actions"></td>
          </tr></tfoot>` : ''}
        </table>
      </div>`;
  }

  /* ---------------- Ô lọc từng cột (bật ra dưới nút ▾) ---------------- */
  let pop = null; // { el, k, redraw }

  function setOpts(c) {
    const st = KN.store;
    if (c.k === 'status') {
      const ms = st.tanksSorted().map((t) => st.metrics(t.id));
      return Object.keys(C.STATUS).map((k) => ({ v: k, label: badge(k), n: ms.filter((m) => m.status === k).length }));
    }
    if (c.k === 'alert') {
      const ts = st.tanksSorted();
      return Object.keys(ALERT_SET).map((k) => ({ v: k, label: ALERT_SET[k], n: ts.filter((t) => (alertOn(t) ? 'on' : 'off') === k).length }));
    }
    return st.tanksSorted().map((t) => ({ v: t.id, label: tankName(t), n: null }));
  }

  function popHtml(c) {
    const f = list.f[c.k];
    const words = c.kind === 'date' ? ['cũ → mới', 'mới → cũ'] : c.text ? ['A → Z', 'Z → A'] : c.k === 'status' ? ['nhẹ → nặng', 'nặng → nhẹ']
      : c.k === 'alert' ? ['tắt → ngưỡng lớn', 'ngưỡng lớn → tắt'] : ['nhỏ → lớn', 'lớn → nhỏ'];
    const active = list.sort === c.k;
    let mid;
    if (c.kind === 'set') {
      const chosen = f ? new Set(f) : null;
      mid = html`
        ${c.k === 'code' ? html`<div class="search colf-find">${icon('search')}<input type="search" data-cf="find" placeholder="Tìm mã bồn…" aria-label="Tìm mã bồn trong danh sách"></div>` : ''}
        <label class="colf-opt colf-all"><input type="checkbox" data-cf="all" ${!chosen ? 'checked' : ''}><span>(Chọn tất cả)</span></label>
        <div class="colf-list" role="group" aria-label="Các giá trị của cột ${c.name}">
          ${setOpts(c).map((o) => html`<label class="colf-opt" data-find="${c.k === 'code' ? String(o.label).toLowerCase() : ''}"><input type="checkbox" data-cf="opt" value="${o.v}" ${!chosen || chosen.has(o.v) ? 'checked' : ''}><span>${o.label}</span>${o.n != null ? html`<em>${o.n}</em>` : ''}</label>`)}
        </div>`;
    } else if (c.kind === 'num') {
      const v = (x) => (f && f[x] != null ? KN.forms.fnum(f[x]) : '');
      mid = html`
        <fieldset class="colf-range"><legend>Lọc theo khoảng (${c.unit})</legend>
          <label>Từ<input type="text" inputmode="decimal" autocomplete="off" data-cf="min" value="${v('min')}" placeholder="nhỏ nhất"></label>
          <label>Đến<input type="text" inputmode="decimal" autocomplete="off" data-cf="max" value="${v('max')}" placeholder="lớn nhất"></label>
        </fieldset>`;
    } else {
      const today = KN.store.keyOf()(Date.now());
      mid = html`
        <fieldset class="colf-range"><legend>Lọc theo ngày nạp</legend>
          <label>Từ ngày<input type="date" data-cf="from" value="${f && f.from ? f.from : ''}" max="${today}"></label>
          <label>Đến ngày<input type="date" data-cf="to" value="${f && f.to ? f.to : ''}" max="${today}"></label>
        </fieldset>`;
    }
    return html`
      <div class="colf-sort" role="group" aria-label="Sắp xếp">
        <button type="button" class="colf-act${active && list.dir > 0 ? ' is-on' : ''}" data-cf="asc">${icon('sortAsc')}<span>Sắp xếp ${words[0]}</span></button>
        <button type="button" class="colf-act${active && list.dir < 0 ? ' is-on' : ''}" data-cf="desc">${icon('sortDesc')}<span>Sắp xếp ${words[1]}</span></button>
      </div>
      <div class="colf-mid">${mid}<div class="field-error" data-cf="err" role="alert"></div></div>
      <div class="colf-foot">
        <button type="button" class="btn btn-sm" data-cf="clear" ${f ? '' : 'disabled'}>Xóa lọc</button>
        <button type="button" class="btn btn-sm btn-primary" data-cf="apply">Áp dụng</button>
      </div>`;
  }

  function placePop() {
    if (!pop) return;
    const b = document.querySelector(`[data-colf="${pop.k}"]`);
    if (!b) { closePop(false); return; }
    const r = b.getBoundingClientRect();
    const w = pop.el.offsetWidth;
    const th = b.closest('th');
    const left0 = th && th.classList.contains('num') ? r.right - w : (th ? th.getBoundingClientRect().left : r.left);
    const left = Math.max(8, Math.min(left0, document.documentElement.clientWidth - w - 8));
    pop.el.style.left = `${Math.round(left + window.scrollX)}px`;
    pop.el.style.top = `${Math.round(r.bottom + 6 + window.scrollY)}px`;
  }
  function onDocDown(e) {
    if (pop && !pop.el.contains(e.target) && !e.target.closest(`[data-colf="${pop.k}"]`)) closePop(false);
  }
  function closePop(refocus) {
    if (!pop) return;
    const k = pop.k;
    pop.el.remove();
    pop = null;
    document.removeEventListener('pointerdown', onDocDown, true);
    window.removeEventListener('resize', placePop);
    const b = document.querySelector(`[data-colf="${k}"]`);
    if (b) {
      b.setAttribute('aria-expanded', 'false');
      if (refocus) b.focus();
    }
  }

  function openPop(btn, redraw) {
    const k = btn.dataset.colf;
    if (pop && pop.k === k) { closePop(true); return; }
    closePop(false);
    const c = colOf(k);
    const el = document.createElement('div');
    el.className = 'colf';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `Lọc và sắp xếp cột ${c.name}`);
    el.innerHTML = popHtml(c);
    document.body.appendChild(el);
    pop = { el, k, redraw };
    btn.setAttribute('aria-expanded', 'true');
    placePop();
    document.addEventListener('pointerdown', onDocDown, true);
    window.addEventListener('resize', placePop);

    const q = (sel) => el.querySelector(sel);
    const opts = () => [...el.querySelectorAll('[data-cf="opt"]')];
    const err = (msg) => { q('[data-cf="err"]').textContent = msg || ''; };
    const syncAll = () => {
      const all = q('[data-cf="all"]');
      if (!all) return;
      const vis = opts().filter((o) => !o.closest('label').hidden);
      const n = vis.filter((o) => o.checked).length;
      all.checked = vis.length > 0 && n === vis.length;
      all.indeterminate = n > 0 && n < vis.length;
    };
    const finish = (fn) => { fn(); closePop(true); redraw(); };
    const apply = () => {
      if (c.kind === 'set') {
        const os = opts();
        // Như Excel: đang gõ tìm thì chỉ lấy các giá trị khớp (đang hiện) và được chọn
        const on = os.filter((o) => o.checked && !o.closest('label').hidden).map((o) => o.value);
        if (!on.length) { err('Chọn ít nhất một giá trị.'); return; }
        finish(() => { if (on.length === os.length) delete list.f[k]; else list.f[k] = on; });
      } else if (c.kind === 'num') {
        const read = (n) => { const s = q(`[data-cf="${n}"]`).value.trim(); return s ? C.parseNumber(s) : null; };
        let a = read('min'), b = read('max');
        if (Number.isNaN(a) || Number.isNaN(b)) { err('Nhập số hợp lệ (VD 20 hoặc 12,5).'); return; }
        if (a != null && b != null && a > b) [a, b] = [b, a];
        finish(() => { if (a == null && b == null) delete list.f[k]; else list.f[k] = { min: a, max: b }; });
      } else {
        let a = q('[data-cf="from"]').value || null, b = q('[data-cf="to"]').value || null;
        if (a && b && a > b) [a, b] = [b, a];
        finish(() => { if (!a && !b) delete list.f[k]; else list.f[k] = { from: a, to: b }; });
      }
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cf]');
      if (!b) return;
      const act = b.dataset.cf;
      if (act === 'asc' || act === 'desc') finish(() => { list.sort = k; list.dir = act === 'asc' ? 1 : -1; });
      else if (act === 'clear') finish(() => { delete list.f[k]; });
      else if (act === 'apply') apply();
    });
    el.addEventListener('change', (e) => {
      const act = e.target.dataset.cf;
      if (act === 'all') opts().forEach((o) => { if (!o.closest('label').hidden) o.checked = e.target.checked; });
      if (act === 'all' || act === 'opt') { err(''); syncAll(); }
    });
    el.addEventListener('input', (e) => {
      if (e.target.dataset.cf !== 'find') return;
      const s = e.target.value.trim().toLowerCase();
      el.querySelectorAll('.colf-list .colf-opt').forEach((lab) => { lab.hidden = !!s && !lab.dataset.find.includes(s); });
      syncAll();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); }
      else if (e.key === 'Enter' && e.target.matches('input[type="text"], input[type="date"], input[type="search"]')) { e.preventDefault(); apply(); }
    });
    // Rời khỏi ô lọc bằng phím Tab → đóng lại
    el.addEventListener('focusout', (e) => {
      if (pop && pop.el === el && e.relatedTarget && !el.contains(e.relatedTarget)) closePop(false);
    });
    syncAll();
    const first = q('[data-cf="find"], [data-cf="min"], [data-cf="from"], [data-cf="opt"]');
    (first || q('[data-cf="asc"]')).focus();
  }

  /** Excel: đúng các cột của bảng trên web (Bồn … Cảnh báo), cùng thứ tự sắp xếp / bộ lọc đang xem, dòng tổng như chân bảng. */
  function exportTanks() {
    const rows = filtered();
    const withData = rows.filter(has);
    const offN = rows.filter((m) => !m.active).length;
    const sum = (fn) => withData.reduce((a, m) => a + fn(m), 0);
    const filters = COLS.filter((c) => list.f[c.k]).map((c) => filterText(c, list.f[c.k]));
    const col = colOf(list.sort) || COLS[0];
    KN.ui.exportXlsx(`Muc_bon_${KN.ui.stamp()}.xlsx`, {
      title: 'Danh sách bồn chứa và mức hiện tại',
      subtitle: `Mức tồn tại thời điểm ${fmt.dt(Date.now())}`,
      meta: [
        ['Số bồn', `${rows.length} bồn (${withData.length} có dữ liệu${offN ? `, ${offN} không dùng` : ''})`],
        ['Bộ lọc', [...filters, list.q.trim() ? `Tìm: "${list.q.trim()}"` : ''].filter(Boolean).join('; ') || 'Không lọc — mọi bồn'],
        ['Sắp xếp', `${col.name}, ${list.dir > 0 ? 'tăng dần' : 'giảm dần'}`],
      ],
    }, [{
      name: 'Bồn chứa',
      section: 'Mức bồn hiện tại',
      note: 'Mức: % dung tích bồn. Cao: mặt hàng trong bồn cao bao nhiêu, tính từ đáy. Đường kính, Chiều cao bồn: số xưởng đã cho. Còn nạp: còn nạp được tới mức nạp tối đa an toàn. Cảnh báo: ngưỡng báo “Dưới ngưỡng” (≤ 5% là “Gần hết”).',
      columns: [
        { header: 'Bồn', width: 14, type: 'text' },
        { header: 'Trạng thái', width: 16, type: 'text' },
        { header: 'Mức (%)', width: 9, type: 'number', decimals: 1, pct: true },
        { header: 'Cao (mm)', width: 10, type: 'number', decimals: 0 },
        { header: 'Tồn (kg)', width: 12, type: 'number', decimals: 1 },
        { header: 'Thể tích (L)', width: 12, type: 'number', decimals: 1 },
        { header: 'Dung tích (L)', width: 12, type: 'number', decimals: 0 },
        { header: 'Đường kính (m)', width: 12, type: 'number', decimals: 3 },
        { header: 'Chiều cao bồn (m)', width: 12, type: 'number', decimals: 3 },
        { header: 'Còn nạp (kg)', width: 12, type: 'number', decimals: 0 },
        { header: 'Nạp gần nhất', width: 17, type: 'datetime' },
        { header: 'Cảnh báo', width: 13, type: 'text' },
      ],
      rows: rows.map((m) => [
        [m.tank.code, typeLine(m.tank)].filter(Boolean).join(' '), m.info.label,
        has(m) ? m.pct : null, has(m) ? m.heightMm : null, has(m) ? m.balanceKg : null, has(m) ? m.volL : null,
        m.capL, xlSize(diaM(m.tank), usesD(m.tank)), xlSize(tallM(m.tank), usesH(m.tank)),
        canFill(m) ? m.ullageKg : null, m.lastRefill ? new Date(m.lastRefill.tx.ts) : null, alertShort(m.tank),
      ]),
      totals: [`Tổng ${rows.length} bồn`, `${withData.length} có dữ liệu`, null, null, sum((m) => m.balanceKg), sum((m) => m.volL),
        rows.reduce((a, m) => a + m.capL, 0), null, null, sum((m) => (canFill(m) ? m.ullageKg : 0)), null, `${rows.filter((m) => alertOn(m.tank)).length} bật`],
      empty: 'Không có bồn phù hợp với bộ lọc.',
    }]);
  }

  /** Mã vừa được thêm hoặc xóa bồn thì id các bồn của mã đổi theo → bộ lọc cột Bồn trỏ lại đúng các bồn của mã đó. */
  function syncCodeFilter() {
    if (!list.f.code) return;
    const st = KN.store;
    const ids = new Set(st.tanksSorted().map((t) => t.id));
    const on = new Set(list.f.code.flatMap((id) => (ids.has(id) ? [id] : st.unitsOf(st.codeOf(id)).map((t) => t.id))));
    if (on.size) list.f.code = [...on];
    else delete list.f.code;
  }

  function drawList(root) {
    syncCodeFilter();
    root.querySelector('[data-slot="chips"]').innerHTML = chipsHtml();
    root.querySelector('[data-slot="table"]').innerHTML = tableHtml(filtered());
  }

  KN.pages.tanks = {
    title: 'Bồn chứa',
    render(param, query) {
      // Liên kết "#/tanks?f=attention" (số bồn cần chú ý ở thanh bên) hoặc "?f=<trạng thái>" → lọc cột Trạng thái
      if (query && query.f) {
        if (query.f === 'attention') list.f.status = C.ATTENTION.slice();
        else if (C.STATUS[query.f]) list.f.status = [query.f];
        else if (query.f === 'all') delete list.f.status;
      }
      return html`
        <section class="card">
          <div class="toolbar">
            <div class="field field-inline grow">
              <label class="sr-only" for="tk-q">Tìm bồn</label>
              <div class="search">${icon('search')}<input id="tk-q" type="search" placeholder="Tìm mã bồn, tên gọi (P5, PC…) hoặc loại (Tote, Phuy…)" value="${list.q}"></div>
            </div>
            <div class="toolbar-end">
              <button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button>
              <button type="button" class="btn btn-primary" data-action="tank-new">${icon('plus')}Thêm bồn</button>
            </div>
          </div>
          <p class="muted small tk-hint">Nút gạt ở cột Trạng thái: <span class="use-key is-on">${icon('tick')}</span> đang dùng, <span class="use-key">${icon('cross')}</span> không dùng — bấm để đổi.
            Bấm ${icon('chevronDown')} ở đầu mỗi cột để lọc hoặc sắp xếp như Excel.</p>
          <div data-slot="chips"></div>
          <div data-slot="table"></div>
        </section>`;
    },
    mount(root) {
      const draw = () => drawList(root);
      root.querySelector('#tk-q').addEventListener('input', KN.ui.debounce((e) => { list.q = e.target.value; draw(); }, 150));
      root.querySelector('[data-act="xlsx"]').addEventListener('click', exportTanks);
      root.addEventListener('click', async (e) => {
        // Cột Cảnh báo: gạt bật → hộp thoại đặt ngưỡng; gạt tắt → lưu ngay; bấm số ngưỡng → sửa ngưỡng
        const sw = e.target.closest('[data-alert-sw]');
        const ed = e.target.closest('[data-alert-edit]');
        if (sw || ed) {
          const el = sw || ed;
          if (el.disabled || el.getAttribute('aria-busy') === 'true') return;
          const id = el.dataset.alertSw || el.dataset.alertEdit;
          const t = KN.store.tank(id);
          if (!t) return;
          if (!KN.api.can.write()) { KN.ui.toast('info', 'Tài khoản chỉ xem: không đổi được cảnh báo.'); return; }
          if (sw && alertOn(t)) {
            sw.setAttribute('aria-busy', 'true');
            await KN.forms.alertOff(id);
          } else {
            await KN.forms.openAlert(id, { on: true });
          }
          // Bảng vẽ lại (ở khung hình kế tiếp) sau khi lưu → đưa con trỏ về nút gạt của bồn vừa đổi
          await new Promise((r) => requestAnimationFrame(() => r()));
          if (sw && sw.isConnected) sw.removeAttribute('aria-busy');
          const back = root.querySelector(`[data-alert-sw="${CSS.escape(id)}"]`);
          if (back) back.focus();
          return;
        }
        const fb = e.target.closest('[data-colf]');
        if (fb) { openPop(fb, draw); return; }
        const un = e.target.closest('[data-unf]');
        if (un) {
          if (un.dataset.unf === '*') list.f = {};
          else delete list.f[un.dataset.unf];
          draw();
          const next = root.querySelector('[data-unf]') || root.querySelector('#tk-q');
          if (next) next.focus();
          return;
        }
        const b = e.target.closest('[data-sort]');
        if (!b) return;
        const k = b.dataset.sort;
        if (list.sort === k) list.dir = -list.dir;
        else { const c = colOf(k); list.sort = k; list.dir = c.text || c.kind === 'date' ? 1 : -1; }
        draw();
        const again = root.querySelector(`[data-sort="${k}"]`);
        if (again) again.focus();
      });
      draw();
    },
    update(root) {
      KN.ui.keepFocus(root, () => drawList(root));
      placePop();
    },
    unmount() { closePop(false); },
  };

  /* ================================================================== *
   *  CHI TIẾT BỒN
   * ================================================================== */
  const detail = { days: 30 };

  /** Hình dạng + kích thước bồn, viết theo mét như form bồn và bảng đo mức. */
  function geoText(t, geo) {
    const p = geo.parts || {};
    const m = (mm) => fmt.n(mm / 1000, 3);
    if (p.kind === 'vcyl') {
      return ['Trụ đứng', !t.noD && `đường kính ${m(p.D)} m`, C.heightKnown(t) && `cao ${m(geo.maxH)} m${C.tankHeight(t) ? '' : ' (tính ra)'}`,
        p.bottom && p.bottom !== 'flat' && ((C.BOTTOM_TYPES[p.bottom] || {}).label || '').toLowerCase()].filter(Boolean).join(' · ');
    }
    if (p.kind === 'hcyl') return `Trụ nằm ngang · đường kính ${m(p.D)} m · dài ${m(p.L)} m`;
    if (p.kind === 'rect') return `Hộp chữ nhật ${m(p.L)} × ${m(p.W)} × ${m(p.H)} m`;
    if (p.kind === 'table') return `Theo bảng hiệu chuẩn ${(t.table || []).length} điểm, cao tối đa ${m(p.H)} m`;
    return 'Chưa cấu hình kích thước';
  }

  /** Số lô, nhà cung cấp, chứng từ, số mẻ, sản phẩm, lý do điều chỉnh, ghi chú: phiếu mới không còn ô nhập — chỉ giao dịch cũ có. */
  function txDetail(x, r) {
    const bits = [];
    if (x.type === 'refill') {
      const byPack = KN.ui.txPackText(x); // nhập theo quy cách nạp, VD "3 phuy × 200 kg"
      if (byPack) bits.push(byPack);
      if (x.lot) bits.push('Lô ' + x.lot);
      if (x.supplier) bits.push(x.supplier);
      if (x.docNo) bits.push('CT ' + x.docNo);
    } else if (x.type === 'usage') {
      if (x.batchNo) bits.push('Mẻ ' + x.batchNo);
      if (x.product) bits.push(x.product);
    } else if (x.type === 'adjust') {
      if (x.reason) bits.push(x.reason);
    } else if (x.type === 'measure') {
      const bags = KN.ui.txBagsText(x); // đếm bao jumbo, VD "3 bao × 1.000 kg + 250 kg bao dở"
      if (bags) bits.push('Đếm bao: ' + bags);
      else if (x.heightMm != null) bits.push('Cao ' + fmt.mm(x.heightMm));
      if (r && r.opening) bits.push('Tồn đầu kỳ');
      else if (r && r.before > 0) bits.push(`Chênh lệch ${fmt.signed((r.variance / r.before) * 100, '%', 2)}`);
    }
    if (x.note) bits.push(x.note);
    if (x.shared) bits.push('Phiếu cũ ghi chung cho cả mã'); // mã 117, 125: ghi trước khi tách riêng từng bồn
    return bits.join(' · ');
  }
  KN.txDetail = txDetail;

  /** Số lượng hiển thị cho 1 dòng sổ (kg, có dấu). */
  const txQty = (r) => (r.tx.type === 'measure' ? (r.opening ? r.after : r.variance) : r.delta);
  KN.txQty = txQty;

  /** Hai biểu đồ của một bồn; root: khối data-unit của bồn đó. */
  function detailCharts(root, m) {
    const st = KN.store;
    const t = m.tank;
    const now = Date.now();
    const kf = st.keyOf();
    const todayKey = kf(now);
    const fromKey = C.addDays(todayKey, -(detail.days - 1));
    const x0 = C.dayStartMs(fromKey, st.settings.dayStartHour);
    const rows = st.replayOf(t.id).rows;
    const kgAt = (pct) => (m.capL * pct * m.density) / 100;
    // Đường nét đứt: mức nạp tối đa; khi bật cảnh báo thêm ngưỡng khối lượng và mức gần hết 5%
    const refs = [];
    if (m.capL > 0) refs.push({ value: m.maxFillKg, label: `Mức nạp tối đa ${fmt.n(m.maxFillPct, 0)}%` });
    if (m.alert && m.alert.kg > 0) refs.push({ value: m.alert.kg, label: KN.ui.alertText(m.alert).split(' · ')[0] });
    if (m.alert && m.capL > 0) refs.push({ value: kgAt(C.NEAR_EMPTY_PCT), label: `Gần hết ${C.NEAR_EMPTY_PCT}%` });
    KN.charts.lineChart(root.querySelector('[data-slot="stock"]'), {
      height: 240,
      unit: 'kg',
      x0, x1: now,
      yMax: m.capKg,
      refLines: refs,
      ariaLabel: `Tồn kho bồn ${C.tankRef(t)} trong ${detail.days} ngày`,
      emptyText: 'Chưa có giao dịch trong khoảng này',
      points: rows.map((r) => ({
        t: Date.parse(r.tx.ts),
        v: Math.max(0, r.after),
        title: `${fmt.dt(r.tx.ts)} · ${KN.ui.txLabel(r.tx.type, r.tx.qtyKg)}`,
        tip: [{ value: fmt.signed(txQty(r), 'kg'), label: r.tx.type === 'measure' ? (r.opening ? 'tồn đầu kỳ' : 'chênh lệch đo') : 'thay đổi' }],
      })),
    });
    const L = C.dailyLedger(rows, fromKey, todayKey, kf);
    const done = L.filter((d) => d.key !== todayKey);
    KN.charts.barChart(root.querySelector('[data-slot="cons"]'), {
      height: 220,
      unit: 'kg',
      ariaLabel: `Tiêu thụ theo ngày của bồn ${C.tankRef(t)}`,
      data: L.map((d) => ({
        label: fmt.dayShort(d.key),
        value: d.usage,
        partial: d.key === todayKey,
        tipTitle: `${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === todayKey ? ' (đang trong ngày)' : ''}`,
        tip: [
          { value: fmt.kg(d.usage), label: `đã dùng (${d.usageCount} phiếu xuất)` },
          { value: fmt.kg(d.refill), label: `nạp vào (${d.refillCount} lần)` },
          { value: fmt.kg(d.close), label: 'tồn cuối ngày' },
        ],
      })),
    });
    root.querySelector('[data-slot="cons-sum"]').textContent = done.length
      ? `Tổng ${detail.days} ngày: đã dùng ${fmt.kg(L.reduce((a, d) => a + d.usage, 0), 0)} · nạp ${fmt.kg(L.reduce((a, d) => a + d.refill, 0), 0)} (${L.reduce((a, d) => a + d.refillCount, 0)} lần)`
      : '';
  }

  /* ---------------- Các phần của trang, mỗi phần là số liệu của MỘT bồn ---------------- */
  const kv = (label, value, sub) => html`<div><dt>${label}</dt><dd>${value}${sub ? html` <span class="muted">${sub}</span>` : ''}</dd></div>`;

  /** Hình bồn + mức hiện tại. */
  const visual = (m, w, h) => html`
          ${KN.charts.tankSvg(m, { size: 'lg', w, h })}
          <div class="tv-figs">
            <div class="tv-pct">${m.hasData ? fmt.pct(m.pct) : '—'}</div>
            <div class="muted">${m.hasData ? html`${fmt.L(m.volL)}${m.heightMm == null ? '' : ` · cao ${fmt.mm(m.heightMm)}`}` : 'Chưa có dữ liệu — hãy đo mức để ghi tồn đầu kỳ'}</div>
          </div>`;

  /** 4 ô: tồn, còn nạp được, hôm nay, cảnh báo. */
  function miniTiles(m) {
    const hit = m.status === 'low' || m.status === 'critical';
    return html`<div class="mini-tiles">
            <div class="mini"><span>Tồn hiện tại</span><strong>${m.hasData ? fmt.kg(m.balanceKg) : '—'}</strong><em>${m.hasData ? fmt.L(m.volL) : 'chưa có số liệu'}</em></div>
            <div class="mini"><span>Còn nạp được</span><strong>${canFill(m) ? fmt.kg(m.ullageKg, 0) : '—'}</strong><em>${m.active ? `tới mức an toàn ${fmt.n(m.maxFillPct, 0)}% · ${fmt.L(m.ullageL, 0)}` : 'bồn đang tắt'}</em></div>
            <div class="mini"><span>Hôm nay</span><strong>${fmt.kg(m.todayUsage, 0)}</strong><em>đã xuất dùng · nạp ${fmt.kg(m.todayRefill, 0)}</em></div>
            <div class="mini${hit ? ' is-hit' : ''}"><span>${icon('bell')} Cảnh báo</span><strong>${!m.active ? 'Tạm ngưng' : m.alert ? 'Đang bật' : 'Đang tắt'}</strong><em>${!m.active ? 'bồn không dùng nên không báo' : m.alert ? KN.ui.alertText(m.alert, m).replace('≤ ', '≤\u00a0') : 'bật ở phiếu Đo mức hoặc nút Sửa'}</em></div>
          </div>`;
  }

  /** Thông tin bồn. Bồn của mã gồm nhiều bồn: nhóm giám sát và tên gọi đã có ở đầu trang. */
  function facts(t, m) {
    const geo = m.geo;
    const last = m.lastMeasure;
    return html`<dl class="kv${t.part ? '' : ' cols-2'}">
            ${t.part ? '' : kv('Nhóm giám sát', C.TANK_GROUPS[C.tankGroup(t)].label, C.tankLabel(t) ? `tên gọi ${C.tankLabel(t)}` : '')}
            ${kv('Loại', C.TANK_KINDS[C.tankKind(t)].label, t.kind || t.part ? '' : 'tự theo hình bồn / nhóm — đổi ở nút Sửa')}
            ${kv('Hình dạng', geoText(t, geo), t.noD ? 'chưa có đường kính — nhập ở nút Sửa hoặc phiếu Đo mức' : '')}
            ${kv('Dung tích', geo.valid ? `${fmt.n(geo.capacityL / 1000, 3)} m³ · ${fmt.L(geo.capacityL)}` : 'Chưa hợp lệ')}
            ${kv('Tỉ trọng', fmt.n(m.density, 3), last ? 'theo lần đo mức gần nhất' : 'chưa đo — tạm tính 1')}
            ${t.part ? '' : kv('Hình bồn', C.tankModelText(t) || 'Vẽ theo hình dạng')}
            ${kv('Lần đo gần nhất', last ? fmt.dt(last.tx.ts) : '—', last && !last.opening && last.before > 0 ? `chênh lệch ${fmt.signed((last.variance / last.before) * 100, '%', 2)}` : '')}
            ${kv('Lần nạp gần nhất', m.lastRefill ? fmt.dt(m.lastRefill.tx.ts) : '—', m.lastRefill ? fmt.kg(m.lastRefill.delta, 0) : '')}
            ${kv('Quy cách nạp', KN.ui.packText(C.packOf(t)) || 'Chưa khai báo',
              html`${C.packOf(t) && t.part ? 'chung cho cả mã · ' : ''}<a href="#/packs?tank=${encodeURIComponent(t.id)}">${C.packOf(t) ? 'sửa' : 'khai báo'} ở trang Quy cách nạp</a>`)}
          </dl>`;
  }

  const stockCard = (daysId) => html`<section class="card">
        <header class="card-head wrap stock-head">
          <div><h2>Tồn kho theo thời gian</h2><p class="card-sub">kg · bậc thang theo từng giao dịch; đường nét đứt là mức nạp tối đa và ngưỡng cảnh báo</p></div>
          <div class="field field-inline"><label for="${daysId}">Khoảng</label>
            <select id="${daysId}" data-days>${[7, 14, 30, 60, 90].map((d) => html`<option value="${d}" ${detail.days === d ? 'selected' : ''}>${d} ngày</option>`)}</select></div>
        </header>
        <div class="chart" data-slot="stock"></div>
      </section>`;
  const consCard = () => html`<section class="card">
        <header class="card-head wrap"><div><h2>Tiêu thụ theo ngày</h2><p class="card-sub">kg/ngày · tổng các phiếu xuất dùng · cột nhạt là hôm nay (chưa hết ngày)</p></div><span class="muted small" data-slot="cons-sum"></span></header>
        <div class="chart" data-slot="cons"></div>
      </section>`;

  function lotsCard(rows) {
    const lots = C.fifoLots(rows).reverse();
    return html`<section class="card">
          <header class="card-head"><div><h2>Lần nạp còn trong bồn</h2><p class="card-sub">Ước tính theo nguyên tắc nhập trước – xuất trước (FIFO)</p></div></header>
          ${lots.length
            ? html`<div class="table-wrap"><table class="data">
                <thead><tr><th>Ngày nạp</th><th class="num">Còn lại (kg)</th></tr></thead>
                <tbody>${lots.map((l) => html`<tr><td>${fmt.dt(l.ts)}${l.origin === 'refill' ? '' : html` <span class="muted">· ${l.origin === 'opening' ? 'tồn đầu kỳ' : 'điều chỉnh'}</span>`}</td><td class="num">${fmt.n(l.kg, 1)}</td></tr>`)}</tbody>
              </table></div>
              <p class="muted small">Chất lỏng trong bồn trộn lẫn nhau; bảng này chỉ ước tính lượng còn lại của từng lần nạp theo quy ước FIFO, không phản ánh vị trí vật lý.</p>`
            : empty('Chưa có lần nạp nào', 'Ghi phiếu nạp hoặc đo mức để theo dõi lượng còn trong bồn.')}
        </section>`;
  }

  /** Bồn của mã gồm nhiều bồn: cột chỉ rộng nửa trang nên chi tiết nằm ngay dưới loại giao dịch, không có cột riêng. */
  function recentCard(t, rows) {
    const recent = rows.slice(-40).reverse();
    const under = (d) => (t.part && d ? html`<div class="tx-sub">${d}</div>` : '');
    return html`<section class="card">
          <header class="card-head"><h2>Giao dịch gần đây</h2><a class="link" href="#/log?tank=${encodeURIComponent(t.id)}">Xem tất cả ${icon('chevronRight')}</a></header>
          ${recent.length
            ? html`<div class="table-wrap tall"><table class="data compact">
                <thead><tr><th>Thời gian</th><th>Loại</th><th class="num">Số lượng (kg)</th><th class="num">Tồn sau (kg)</th>${t.part ? '' : html`<th>Chi tiết</th>`}<th class="actions"><span class="sr-only">Xóa</span></th></tr></thead>
                <tbody>${recent.map((r) => html`<tr>
                  <td class="nowrap">${fmt.dtShort(r.tx.ts)}</td><td>${txChip(r.tx.type, r.tx.qtyKg)}${under(txDetail(r.tx, r))}</td>
                  <td class="num">${fmt.signed(txQty(r), '', 1)}</td><td class="num">${fmt.n(r.after, 1)}</td>
                  ${t.part ? '' : html`<td class="clip" title="${txDetail(r.tx, r)}">${txDetail(r.tx, r)}</td>`}
                  <td class="actions"><button type="button" class="btn btn-sm btn-ghost" data-action="tx-delete" data-id="${r.tx.id}" title="Xóa giao dịch">${icon('trash')}<span class="sr-only">Xóa giao dịch ${fmt.dt(r.tx.ts)}</span></button></td>
                </tr>`)}</tbody></table></div>`
            : empty('Chưa có giao dịch', 'Bắt đầu bằng "Đo mức" để ghi tồn đầu kỳ của bồn.', html`<button type="button" class="btn btn-primary" data-action="measure" data-tank="${t.id}">${icon('measure')}Đo mức</button>`)}
        </section>`;
  }

  /** Các nút ghi phiếu của một bồn. */
  function actions(t, valid) {
    const btn = (act, ic, text, cls) => html`<button type="button" class="btn${cls}" data-action="${act}" data-tank="${t.id}"${t.part ? html` aria-label="${text} — bồn ${C.tankRef(t)}"` : ''} ${valid ? '' : 'disabled'}>${icon(ic)}${text}</button>`;
    return html`${btn('refill', 'refill', 'Nạp', ' btn-primary')}${btn('usage', 'usage', 'Xuất dùng', '')}${btn('measure', 'measure', 'Đo mức', '')}${btn('adjust', 'adjust', 'Điều chỉnh', '')}`;
  }
  /** Thêm một bồn nữa (bồn, tote, phuy) vào mã. */
  const addBtn = (code) => html`<button type="button" class="btn" data-action="tank-add" data-tank="${code.id}" title="Thêm một bồn, tote hoặc phuy vào mã ${code.code}">${icon('plus')}Thêm bồn</button>`;
  /** Sửa, xóa một bồn. */
  const editBtns = (t, cls = '') => html`<button type="button" class="btn${cls}" data-action="tank-edit" data-tank="${t.id}" aria-label="Sửa bồn ${C.tankRef(t)}" title="Sửa hình, thể tích, đường kính, chiều cao, cảnh báo…">${icon('pencil')}Sửa</button><button
      type="button" class="btn btn-danger-ghost${cls}" data-action="tank-delete" data-tank="${t.id}" aria-label="Xóa bồn ${C.tankRef(t)}" title="Xóa bồn cùng giao dịch của bồn (có hỏi lại)">${icon('trash')}Xóa</button>`;
  const backLink = () => html`<a class="back" href="#/tanks">${icon('arrowLeft')}Bồn chứa</a>`;
  const tolNote = () => html`<p class="muted small">Phiếu đo mức báo khi chênh lệch so với sổ vượt ${fmt.n(KN.store.settings.varianceTolPct, 1)}%.</p>`;

  /** Trang của mã một bồn. */
  function onePage(t) {
    const m = KN.store.metrics(t.id);
    const rows = KN.store.replayOf(t.id).rows;
    const valid = m.geo.valid;
    return html`
        <div class="page-head">
          ${backLink()}
          <div class="ph-main">
            <h2 class="ph-title">Bồn ${tankName(t)}</h2>
            <div class="use-cell">${useSwitch(t)}${badge(m.status)}</div>
            <span class="muted">${C.TANK_GROUPS[C.tankGroup(t)].label} · ${C.TANK_KINDS[C.tankKind(t)].label}</span>
          </div>
          <div class="ph-actions"><div class="act-group">${actions(t, valid)}</div><div class="act-group is-edit">${addBtn(t)}${editBtns(t)}</div></div>
        </div>
        ${valid ? '' : html`<div class="banner tone-warning">${icon('alert')}<div>Bồn chưa có kích thước hợp lệ nên chưa tính được thể tích. Bấm <strong>Sửa</strong> để nhập kích thước.</div></div>`}
        <div class="page-stack" data-unit="${t.id}">
          <div class="detail-top">
            <section class="card tank-visual"><h2 class="sr-only">Hình bồn và mức hiện tại</h2>${visual(m, 340, 280)}</section>
            <section class="card"><h2 class="card-title">Số liệu hiện tại</h2>${miniTiles(m)}${facts(t, m)}</section>
          </div>
          ${stockCard('td-days')}
          ${consCard()}
          <div class="grid-2 wide-right">${lotsCard(rows)}${recentCard(t, rows)}</div>
          ${tolNote()}
        </div>`;
  }

  /**
   * Trang của mã gồm nhiều bồn (VD 117: 6m3 và 20m3): mỗi hàng hai bồn, mỗi bồn một cột riêng — nút gạt, nút ghi phiếu, sửa,
   * xóa, số liệu, biểu đồ và giao dịch của bồn đó. Màn hình hẹp: các bồn xếp dọc. Có nút nhảy tới từng bồn khi không thấy hết
   * các bồn cùng lúc.
   */
  function unitsPage(code, units) {
    const st = KN.store;
    const ms = units.map((u) => st.metrics(u.id));
    const withData = ms.filter(has);
    const total = withData.reduce((a, m) => a + m.balanceKg, 0);
    return html`
        <div class="page-head">
          ${backLink()}
          <div class="ph-main">
            <h2 class="ph-title">Bồn ${code.code}</h2>
            <span class="muted">Gồm ${units.length} bồn: ${listText(units.map((u) => u.partName))} · ${C.TANK_GROUPS[C.tankGroup(code)].label}${withData.length ? html` · tồn cả ${units.length} bồn <strong>${fmt.kg(total)}</strong>` : ''}</span>
          </div>
          <div class="ph-actions">${addBtn(code)}</div>
        </div>
        <nav class="duo-jump${units.length > 2 ? ' is-many' : ''}" aria-label="Xem nhanh từng bồn">${units.map((u, i) => html`<button type="button" class="btn" data-jump="${u.id}">${u.partName}<span class="muted">${has(ms[i]) ? fmt.pct(ms[i].pct) : ms[i].info.label}</span></button>`)}</nav>
        <div class="duo">${units.map((u, i) => {
          const m = ms[i];
          const rows = st.replayOf(u.id).rows;
          return html`
          <section class="duo-col" data-unit="${u.id}" aria-labelledby="unit-${i + 1}">
            <header class="card duo-head">
              <div class="ph-main">
                <h2 class="ph-title" id="unit-${i + 1}" tabindex="-1">Bồn ${tankName(u)}</h2>
                <div class="use-cell">${useSwitch(u)}${badge(m.status)}</div>
              </div>
              <div class="duo-edit">${editBtns(u, ' btn-sm')}</div>
              <div class="duo-acts">${actions(u, m.geo.valid)}</div>
            </header>
            <section class="card duo-main">
              <h2 class="sr-only">Số liệu hiện tại</h2>
              <div class="tank-visual">${visual(m, 264, 230)}</div>
              ${miniTiles(m)}
              ${facts(u, m)}
            </section>
            ${stockCard(`td-days-${i + 1}`)}
            ${consCard()}
            ${recentCard(u, rows)}
            ${lotsCard(rows)}
          </section>`;
        })}</div>
        ${tolNote()}`;
  }

  /** Các bồn hiện trên trang #/tank/<id> (id của bồn hoặc của mã); bồn vừa bị xóa khỏi mã thì về trang của mã. */
  function shown(param) {
    const st = KN.store;
    const code = st.tank(param) || st.codeOf(param) ? st.codeOf(param) : null;
    return { code, units: st.unitsOf(code) };
  }
  /** Đưa một bồn của mã gồm nhiều bồn lên đầu màn hình. */
  function jumpTo(root, id, focus) {
    const el = root.querySelector(`[data-unit="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    if (focus) el.querySelector('.ph-title').focus({ preventScroll: true });
  }

  KN.pages.tank = {
    title: 'Chi tiết bồn',
    titleFor(param) {
      const { code } = shown(param);
      return code ? `Bồn ${code.code}` : 'Không tìm thấy bồn';
    },
    render(param) {
      const { code, units } = shown(param);
      if (!code) return html`<section class="card">${empty('Không tìm thấy bồn', 'Bồn có thể đã bị xóa.', html`<a class="btn" href="#/tanks">${icon('arrowLeft')}Về danh sách bồn</a>`)}</section>`;
      return units.length > 1 ? unitsPage(code, units) : onePage(units[0]);
    },
    mount(root) {
      const draw = () => root.querySelectorAll('[data-unit]').forEach((el) => detailCharts(el, KN.store.metrics(el.dataset.unit)));
      root.addEventListener('change', (e) => {
        if (!e.target.matches('[data-days]')) return;
        detail.days = +e.target.value;
        root.querySelectorAll('[data-days]').forEach((el) => { el.value = e.target.value; }); // các bồn của mã luôn cùng khoảng ngày để so được
        draw();
      });
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-jump]');
        if (b) jumpTo(root, b.dataset.jump, true);
      });
      draw();
    },
    /** Mở từ một bồn của mã (VD bấm dòng "117 20m3", hoặc vừa thêm bồn): cuộn tới bồn đó nếu nó nằm dưới hàng đầu. */
    arrive(root, param) {
      const cols = [...root.querySelectorAll('.duo-col')];
      const el = cols.find((c) => c.dataset.unit === param);
      if (el && el.offsetTop > cols[0].offsetTop) jumpTo(root, param);
    },
    // Thay đổi dữ liệu → vẽ lại toàn trang (đơn giản, nhanh với vài nghìn giao dịch)
  };
})();
