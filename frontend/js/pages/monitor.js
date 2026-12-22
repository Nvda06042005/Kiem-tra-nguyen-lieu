/*
 * KovaNano — Màn hình giám sát kiểu HMI (#/monitor). Mở ra là "Giám sát tổng" (mọi bồn), rồi lọc theo:
 *   Nhóm giám sát — Kiểm soát chất lỏng (mọi bồn trừ nhóm chất rắn), chất rắn (214, 215, 501, 502, 600),
 *                   pasti (205 P3, 206 PC, 207 P6, 208 P5, 218 PD2, 219 PA);
 *   Loại          — Lỏng, Bột, Tote, Phuy (ô "Loại" trong cấu hình bồn).
 * Trạm bồn với hình bồn, số liệu và cờ trạng thái; toàn màn hình cho màn hình treo tường.
 * Lựa chọn nằm trên địa chỉ trang (VD #/monitor?group=liquid&kind=tote) để màn hình treo tường mở lại đúng chỗ.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon } = KN.ui;
  const ORDER = ['critical', 'empty', 'over', 'low', 'ok', 'nodata', 'off'];
  const ALL = 'all';
  const GROUPS = [[ALL, 'Giám sát tổng'], ...Object.entries(C.TANK_GROUPS).map(([k, v]) => [k, v.label])];
  const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);
  const state = { group: ALL, kind: '' };

  const inGroup = (t, g) => g === ALL || C.inGroup(t, g);
  const groupLabel = (g) => (GROUPS.find(([k]) => k === g) || GROUPS[0])[1];
  const kindLabel = (k) => (has(C.TANK_KINDS, k) ? C.TANK_KINDS[k].label : '');

  /** Bồn theo nhóm đang chọn (inG) và theo cả nhóm + loại (tanks). */
  function pick() {
    const all = KN.store.tanksSorted();
    const inG = all.filter((t) => inGroup(t, state.group));
    return { all, inG, tanks: state.kind ? inG.filter((t) => C.tankKind(t) === state.kind) : inG };
  }
  const groupText = (all, g) => `${groupLabel(g)} (${all.filter((t) => inGroup(t, g)).length} bồn)`;
  const kindText = (inG, k) => (k ? `${kindLabel(k)} (${inG.filter((t) => C.tankKind(t) === k).length})` : `Tất cả loại (${inG.length})`);
  const KIND_KEYS = ['', ...Object.keys(C.TANK_KINDS)];

  function stage(ms) {
    const withData = ms.filter((m) => m.hasData);
    const stock = withData.reduce((a, m) => a + m.balanceKg, 0);
    // Tồn: mọi bồn đang hiện. % dung tích: bồn đang dùng đã có số liệu — bồn đã tắt không tính là chỗ chứa; bồn chưa đo, chưa nạp
    // lần nào thì chưa biết đang chứa bao nhiêu nên không coi là rỗng (như Tổng quan chỉ cộng bồn đã có số liệu)
    const known = ms.filter((m) => m.active && m.hasData);
    const offN = ms.filter((m) => !m.active).length;
    const capL = known.reduce((a, m) => a + (m.capL || 0), 0);
    const volL = known.reduce((a, m) => a + Math.max(0, m.volL), 0);
    const basis = known.length < ms.length ? ` title="Tính trên ${known.length} bồn đang dùng đã có số liệu"` : '';
    const title = groupLabel(state.group) + (state.kind ? ` · ${kindLabel(state.kind)}` : '');
    return html`
      <div class="hmi-head">
        <h2 class="hmi-title" id="hmi-title">${title}</h2>
        <div class="hmi-sum">
          <span><strong>${ms.length}</strong> bồn · <strong>${withData.length}</strong> có số liệu${offN ? html` · <strong>${offN}</strong> không dùng` : ''}</span>
          <span>Tồn <strong>${fmt.kg(stock, 0)}</strong></span>
          <span${KN.ui.raw(basis)}>Đang chứa <strong>${fmt.pct(capL ? (volL / capL) * 100 : null)}</strong> tổng dung tích</span>
        </div>
      </div>
      ${ms.length
        ? html`<div class="hmi-grid">${ms.map((m) => KN.charts.station(m, { size: 'lg' }))}</div>`
        : state.kind
          ? KN.ui.empty('Không có bồn phù hợp', `Nhóm này không có bồn loại ${kindLabel(state.kind)}. Chọn "Tất cả loại", hoặc đổi ô Loại ở nút Sửa của bồn.`)
          : KN.ui.empty('Nhóm này chưa có bồn', 'Mở một bồn, bấm Sửa rồi chọn "Nhóm giám sát" để đưa bồn vào nhóm.')}`;
  }

  function legend(ms) {
    const counts = {};
    ms.forEach((m) => { counts[m.status] = (counts[m.status] || 0) + 1; });
    return ORDER.filter((k) => counts[k]).map((k) => {
      const s = C.STATUS[k];
      return html`<span class="flag tone-${s.tone}">${icon(s.icon)}<span>${s.label} · ${counts[k]}</span></span>`;
    });
  }

  const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  /** Trạng thái kết nối + giờ (giờ Việt Nam). Chỉ viết lại khi trạng thái hoặc phút đổi; beat: có số liệu mới → chấm xanh nháy 2 lần. */
  function live(root, beat) {
    const el = root.querySelector('[data-slot="live"]');
    if (!el) return;
    const cs = KN.api.state;
    let cls = ' is-down', text = cs.live === 'connecting' ? 'Đang kết nối…' : 'Mất kết nối';
    if (cs.live === 'live') { cls = ' is-live'; text = 'Trực tuyến'; }
    const d = new Date();
    const hm = fmt.time(d);
    const key = cls + text + hm;
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.className = 'hmi-live' + cls;
      el.innerHTML = String(html`<span class="sync-dot" aria-hidden="true"></span><span>${text}</span><span aria-hidden="true">·</span><time datetime="${d.toISOString()}" title="Giờ Việt Nam">${hm}</time>`);
    }
    const dot = el.querySelector('.sync-dot');
    if (beat && cs.live === 'live' && dot && dot.animate && !(reduceMotion && reduceMotion.matches)) {
      dot.animate([{ opacity: 1 }, { opacity: 0.3 }, { opacity: 1 }], { duration: 1100, iterations: 2, easing: 'ease-in-out' });
    }
  }

  /** Ghi lựa chọn lên địa chỉ trang (không tải lại trang) để mở lại / làm mới vẫn đúng nhóm và loại. */
  function syncUrl() {
    const q = new URLSearchParams();
    if (state.group !== ALL) q.set('group', state.group);
    if (state.kind) q.set('kind', state.kind);
    const h = '#/monitor' + (q.toString() ? '?' + q : '');
    if (location.hash !== h) history.replaceState(history.state, '', h);
  }

  /** Chỉ sửa chữ của các lựa chọn (không dựng lại ô chọn) để ô đang mở không bị đóng khi số liệu cập nhật. */
  function setOptions(sel, items) {
    items.forEach(([v, text]) => {
      const o = [...sel.options].find((x) => x.value === v);
      if (o && o.textContent !== text) o.textContent = text;
    });
  }

  function draw(root, beat) {
    const now = Date.now();
    const gSel = root.querySelector('[data-slot="group"]');
    const kSel = root.querySelector('[data-slot="kind"]');
    const stageEl = root.querySelector('[data-slot="stage"]');
    if (!gSel || !kSel || !stageEl) return;
    const P = pick();
    setOptions(gSel, GROUPS.map(([k]) => [k, groupText(P.all, k)]));
    setOptions(kSel, KIND_KEYS.map((k) => [k, kindText(P.inG, k)]));
    if (gSel.value !== state.group) gSel.value = state.group;
    if (kSel.value !== state.kind) kSel.value = state.kind;
    const ms = P.tanks.map((t) => KN.store.metrics(t.id, now));
    KN.ui.keepFocus(stageEl, () => { stageEl.innerHTML = String(stage(ms)); });
    root.querySelector('[data-slot="legend"]').innerHTML = String(html`${legend(ms)}`);
    root.querySelector('[data-slot="stamp"]').textContent = `Số liệu lúc ${fmt.time(now, true)} (giờ Việt Nam) · tự cập nhật khi có thay đổi`;
    live(root, beat);
  }

  function syncButtons(root) {
    const kiosk = document.documentElement.classList.contains('kiosk');
    const f = root.querySelector('[data-mon="full"]');
    if (f) {
      f.setAttribute('aria-pressed', String(kiosk));
      f.innerHTML = String(html`${icon(kiosk ? 'minimize' : 'maximize')}<span class="lbl">${kiosk ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</span>`);
      f.title = kiosk ? 'Thoát chế độ toàn màn hình (Esc)' : 'Hiển thị toàn màn hình cho màn hình treo tường';
    }
  }

  async function toggleFull(root) {
    const on = !document.documentElement.classList.contains('kiosk');
    if (on) {
      KN.app.setKiosk(true);
      try {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      } catch { /* trình duyệt không cho toàn màn hình → vẫn ẩn thanh bên/thanh trên */ }
    } else {
      KN.app.setKiosk(false);
    }
    syncButtons(root);
  }

  KN.pages.monitor = {
    title: 'Màn hình giám sát',
    render(param, query) {
      // Mở từ menu (không có lựa chọn trên địa chỉ) → Giám sát tổng
      const q = query || {};
      state.group = q.group && GROUPS.some(([k]) => k === q.group) ? q.group : ALL;
      state.kind = q.kind && has(C.TANK_KINDS, q.kind) ? q.kind : '';
      const P = pick();
      return html`
        <section class="hmi" aria-label="Màn hình giám sát bồn">
          <div class="hmi-bar">
            <div class="hmi-pick">
              <label for="hmi-group">Nhóm giám sát</label>
              <select id="hmi-group" data-slot="group">${GROUPS.map(([k]) => html`<option value="${k}" ${k === state.group ? 'selected' : ''}>${groupText(P.all, k)}</option>`)}</select>
            </div>
            <div class="hmi-pick">
              <label for="hmi-kind">Loại</label>
              <select id="hmi-kind" data-slot="kind">${KIND_KEYS.map((k) => html`<option value="${k}" ${k === state.kind ? 'selected' : ''}>${kindText(P.inG, k)}</option>`)}</select>
            </div>
            <div class="hmi-tools">
              <span class="hmi-live" data-slot="live"></span>
              <button type="button" class="btn btn-sm hmi-btn" data-mon="full" aria-pressed="false"></button>
            </div>
          </div>
          <div class="hmi-stage" id="hmi-stage" role="region" aria-labelledby="hmi-title" tabindex="-1" data-slot="stage"></div>
          <div class="hmi-foot"><div class="hmi-legend" data-slot="legend" aria-label="Số bồn theo trạng thái"></div><span class="grow muted small" data-slot="stamp"></span></div>
        </section>`;
    },
    mount(root) {
      root.querySelector('[data-slot="group"]').addEventListener('change', (e) => {
        state.group = e.target.value;
        syncUrl();
        draw(root);
      });
      root.querySelector('[data-slot="kind"]').addEventListener('change', (e) => {
        state.kind = e.target.value;
        syncUrl();
        draw(root);
      });
      root.addEventListener('click', (e) => {
        if (e.target.closest('[data-mon="full"]')) toggleFull(root);
      });
      this._off = KN.api.on(() => live(root));
      this._fs = () => syncButtons(root);
      this._esc = (e) => {
        if (e.key === 'Escape' && document.documentElement.classList.contains('kiosk') && !document.querySelector('dialog[open]')) {
          KN.app.setKiosk(false);
          syncButtons(root);
        }
      };
      document.addEventListener('fullscreenchange', this._fs);
      document.addEventListener('keydown', this._esc);
      this._clock = setInterval(() => { if (root.isConnected) live(root); }, 15e3);
      syncButtons(root);
      draw(root);
    },
    update(root) { draw(root, true); },
    unmount() {
      clearInterval(this._clock);
      if (this._off) this._off();
      document.removeEventListener('fullscreenchange', this._fs);
      document.removeEventListener('keydown', this._esc);
    },
  };
})();
