/*
 * KovaNano — Trang Quy cách nạp (menu Sổ kho). Như Lịch sử nạp và Tiêu thụ theo ngày: chọn bồn trước → quy cách nạp của mã đó
 * (hàng về bằng phuy hay tote, mỗi cái nặng bao nhiêu kg, một pallet có mấy cái), nút khai báo / sửa (hộp thoại
 * KN.forms.openPack qua data-action="tank-pack" trong app.js), cách tính khối lượng nạp với đúng số của bồn; cuối trang là bảng
 * các mã đã khai báo. Quy cách lưu ở extra.pack của mã (C.packNorm), dùng chung cho mọi bồn của mã; phiếu Nạp của mã đã khai
 * báo nhập theo số pallet / phuy / tote. Công thức chung: Hướng dẫn & công thức, mục 11.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, empty, tankName } = KN.ui;

  const P = { tank: '', sort: { k: 'code', dir: 1 } };
  const COLS = [
    { k: 'code', label: 'Mã bồn' },
    { k: 'type', label: 'Hàng về bằng' },
    { k: 'kg', label: 'Mỗi phuy / tote (kg)', num: true },
    { k: 'per', label: 'Số trên 1 pallet', num: true },
    { k: 'pallet', label: '1 pallet (kg)', num: true },
    { k: '', label: 'Phiếu Nạp nhập theo' },
  ];
  const WORDS = { code: ['A → Z', 'Z → A'], type: ['A → Z', 'Z → A'] };
  const typeLabel = (p) => C.PACK_TYPES[p.type].label;
  const entryText = (p) => (p.per > 1 ? `số pallet hoặc số ${p.type}` : `số ${p.type}`);
  const hrefOf = (t) => '#/packs?tank=' + encodeURIComponent(t.id);
  const kv = (label, value, sub) => html`<div><dt>${label}</dt><dd>${value}${sub ? html` <span class="muted">${sub}</span>` : ''}</dd></div>`;
  const rfActions = (t) => html`<button type="button" class="btn" data-action="refill" data-tank="${t.id}">${icon('refill')}Ghi phiếu nạp</button>`;
  const byCode = (a, b) => String(a.code.code).localeCompare(String(b.code.code), 'vi', { numeric: true });

  /** Các mã đã khai báo quy cách nạp: mỗi mã một dòng (mã gồm nhiều bồn cũng một dòng), xếp theo cột đang chọn. */
  function declared() {
    const st = KN.store;
    const rows = [];
    for (const code of st.tanks()) {
      const p = C.packOf(code);
      if (!p) continue;
      const units = st.unitsOf(code);
      rows.push({ code, p, units, first: units[0] || code });
    }
    const get = (o, k) => (k === 'code' ? String(o.code.code) : k === 'type' ? typeLabel(o.p) : k === 'kg' ? o.p.kg : k === 'per' ? o.p.per
      : k === 'pallet' ? (o.p.per > 1 ? o.p.palletKg : null) : null);
    return KN.ui.sortBy(rows, P.sort, get, byCode);
  }

  /** Quy cách của mã có bồn t: đã khai báo → các số và nút Sửa; chưa → vì sao nên khai báo và nút Khai báo. */
  function specCard(t) {
    const st = KN.store;
    const p = C.packOf(t);
    const n = st.unitsOf(st.codeOf(t.id)).length;
    const who = `${n > 1 ? 'mã' : 'bồn'} ${t.code}`;
    const shared = n > 1 ? html`<p class="card-sub">Dùng chung cho cả ${fmt.n(n, 0)} bồn của mã ${t.code}</p>` : '';
    const btn = !KN.api.can.write() ? ''
      : html`<button type="button" class="btn${p ? '' : ' btn-primary'}" data-action="tank-pack" data-tank="${t.id}">${icon(p ? 'pencil' : 'package')}${p ? 'Sửa quy cách' : 'Khai báo quy cách nạp'}</button>`;
    if (!p) {
      return html`<section class="card" data-slot="pack-spec">
        <header class="card-head"><div><h2>Quy cách nạp ${who}</h2>${shared}</div></header>
        ${empty('Chưa khai báo quy cách nạp',
          'Hàng về bằng phuy hay tote thì khai báo mỗi phuy / tote nặng bao nhiêu kg và một pallet có mấy cái — phiếu Nạp sẽ nhập theo số pallet, phuy, tote, khối lượng (kg) tự tính. Hàng về bằng xe bồn thì không cần khai báo: phiếu Nạp nhập kg, tấn, lít như thường.', btn)}
      </section>`;
    }
    return html`<section class="card" data-slot="pack-spec">
      <header class="card-head wrap"><div><h2>Quy cách nạp ${who}</h2>${shared}</div>${btn}</header>
      <p class="pack-hero">${icon('package')}<strong>${KN.ui.packText(p)}</strong></p>
      <dl class="kv cols-2">
        ${kv('Hàng về bằng', typeLabel(p))}
        ${kv(`Mỗi ${p.type} nặng`, fmt.kg(p.kg))}
        ${kv('Một pallet', p.per > 1 ? `${fmt.n(p.per, 0)} ${p.type} = ${fmt.kg(p.palletKg)}` : `1 ${p.type}`, p.per > 1 ? '' : '— không nạp theo pallet')}
        ${kv('Phiếu Nạp nhập theo', entryText(p), '— khối lượng (kg) tự tính')}
      </dl>
    </section>`;
  }

  /** Cách tính khối lượng nạp với đúng số của bồn t — phiếu Nạp tính đúng như vậy. */
  function calcCard(t, p) {
    const m = KN.store.metrics(t.id);
    const dens = m && m.density > 0 ? m.density : 1;
    const exKg = 2 * (p.per > 1 ? p.palletKg : p.kg);
    const lines = [];
    if (p.per > 1) {
      lines.push(html`<li><code>1 pallet = ${fmt.n(p.per, 0)} × ${fmt.n(p.kg)} kg = ${fmt.kg(p.palletKg)}</code> <span class="muted">(số ${p.type} trên 1 pallet × khối lượng 1 ${p.type})</span></li>`);
      lines.push(html`<li>Nhập theo pallet: <code>Khối lượng nạp = Số pallet × ${fmt.kg(p.palletKg)}</code> — VD 2 pallet = 2 × ${fmt.n(p.palletKg)} = <strong>${fmt.kg(2 * p.palletKg)}</strong> (${fmt.n(2 * p.per, 0)} ${p.type}).</li>`);
    }
    lines.push(html`<li>Nhập theo ${p.type}: <code>Khối lượng nạp = Số ${p.type} × ${fmt.kg(p.kg)}</code> — VD 3 ${p.type} = 3 × ${fmt.n(p.kg)} = <strong>${fmt.kg(3 * p.kg)}</strong>.</li>`);
    lines.push(html`<li><code>Thể tích nạp = Khối lượng nạp ÷ Tỉ trọng</code> — tỉ trọng của bồn ${fmt.n(dens, 3)} kg/L (${m && m.lastMeasure ? 'lần đo mức gần nhất' : 'chưa đo — tạm tính 1'}): ${fmt.kg(exKg)} ÷ ${fmt.n(dens, 3)} = <strong>${fmt.L(exKg / dens)}</strong>.</li>`);
    if (m && m.capL > 0) {
      if (m.hasData) {
        const bal = Math.max(0, m.balanceKg);
        const room = Math.max(0, m.capKg - bal);
        const f = C.packFit(t, room);
        lines.push(html`<li>Phần trống của bồn: <code>Còn trống = ${fmt.L(m.capL)} × ${fmt.n(dens, 3)} − ${fmt.kg(bal)} = ${fmt.kg(room)}</code> → ${f && f.items
          ? html`vừa <strong>${KN.ui.packFitText(f)}</strong> (${fmt.kg(f.items * f.kg)})` : html`không còn đủ chỗ cho 1 ${p.type}`}.</li>`);
      } else {
        lines.push(html`<li>Phần trống của bồn: bồn chưa có số liệu — ghi <strong>Đo mức</strong> một lần để biết bồn còn trống bao nhiêu, vừa bao nhiêu ${p.type}.</li>`);
      }
    }
    return html`<section class="card" data-slot="pack-calc">
      <header class="card-head"><div><h2>Cách tính</h2><p class="card-sub">Với số của bồn ${tankName(t)} — phiếu Nạp tính đúng như vậy</p></div></header>
      <ul class="formula-list">${lines}</ul>
      <p class="muted small">Sổ kho vẫn ghi theo kg: tồn sau nạp = tồn trước + khối lượng nạp. Công thức đầy đủ: <a href="#/guide?sec=g-pack">Hướng dẫn &amp; công thức, mục 11</a>.</p>
    </section>`;
  }

  /** Bảng các mã đã khai báo; mã của bồn đang xem được tô đậm. */
  function listCard(t) {
    const rows = declared();
    const sel = t ? KN.store.codeOf(t.id) : null;
    const total = KN.store.tanks().length;
    return html`<section class="card" data-slot="pack-list">
      <header class="card-head wrap"><div><h2>Các mã đã khai báo</h2><p class="card-sub">${fmt.n(rows.length, 0)}/${fmt.n(total, 0)} mã bồn nạp theo quy cách · bấm mã để xem</p></div>${rows.length > 1 ? html`<span class="muted small">${KN.ui.sortNote(COLS, P.sort, WORDS)}</span>` : ''}</header>
      ${rows.length
        ? html`<div class="table-wrap"><table class="data pk-table">
            <caption class="sr-only">Quy cách nạp các mã bồn đã khai báo</caption>
            <thead><tr>${COLS.map((c) => KN.ui.sortTh(c, P.sort))}</tr></thead>
            <tbody>${rows.map((o) => {
              const on = !!sel && o.code.id === sel.id;
              return html`<tr class="${on ? 'is-sel' : ''}" aria-current="${on ? 'true' : 'false'}">
                <th scope="row"><a href="${hrefOf(o.first)}">${o.code.code}</a>${o.units.length > 1 ? html` <span class="muted small">(${fmt.n(o.units.length, 0)} bồn)</span>` : ''}</th>
                <td>${typeLabel(o.p)}</td>
                <td class="num">${fmt.n(o.p.kg)}</td>
                <td class="num">${o.p.per > 1 ? fmt.n(o.p.per, 0) : '—'}</td>
                <td class="num">${o.p.per > 1 ? fmt.n(o.p.palletKg) : '—'}</td>
                <td>${entryText(o.p)}</td>
              </tr>`;
            })}</tbody>
          </table></div>`
        : empty('Chưa mã nào khai báo quy cách nạp', 'Bấm một bồn ở trên rồi bấm “Khai báo quy cách nạp”.')}
    </section>`;
  }

  KN.pages.packs = {
    title: 'Quy cách nạp',
    render(param, query) {
      const t = query && query.tank ? KN.store.unit(query.tank) : null;
      P.tank = t ? t.id : '';
      return html`
        <section class="card pick-card">
          <header class="card-head"><div><h2>Chọn bồn</h2><p class="card-sub">${t ? 'Đang xem quy cách nạp của bồn được tô đậm · bấm bồn khác để đổi'
            : 'Bấm một bồn để khai báo hoặc sửa quy cách nạp: hàng về bằng phuy hay tote, mỗi cái nặng bao nhiêu kg, một pallet có mấy cái'}</p></div></header>
          ${KN.ui.tankPicker(P.tank, hrefOf)}
        </section>
        ${t ? KN.ui.tankHeadSlot(t, rfActions(t)) : ''}
        <div class="page-stack" data-slot="body"></div>`;
    },
    mount(root) {
      const body = root.querySelector('[data-slot="body"]');
      const draw = () => {
        const t = P.tank ? KN.store.unit(P.tank) : null;
        if (t) KN.ui.refreshTankHead(root, t, rfActions(t));
        const p = t ? C.packOf(t) : null;
        body.innerHTML = html`${t ? specCard(t) : ''}${p ? calcCard(t, p) : ''}${listCard(t)}`;
      };
      this._draw = draw;
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sort]');
        if (!b || !root.contains(b)) return;
        KN.ui.toggleSort(P.sort, b.dataset.sort);
        KN.ui.keepFocus(body, draw);
      });
      draw();
    },
    update(root) {
      if (!this._draw) return;
      const t = P.tank ? KN.store.unit(P.tank) : null; // mã vừa được thêm / xóa bồn ở máy khác thì id của bồn đổi theo
      if (t) P.tank = t.id;
      KN.ui.keepFocus(root.querySelector('[data-slot="body"]'), this._draw);
    },
    unmount() { this._draw = null; },
  };
})();
