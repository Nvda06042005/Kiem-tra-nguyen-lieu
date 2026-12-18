/*
 * KovaNano — Màn hình giám sát kiểu HMI (#/monitor): thanh tab theo khu vực, trạm bồn với hình bồn,
 * ô LED và cờ trạng thái; toàn màn hình cho màn hình treo tường, tự chuyển lần lượt qua các khu.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon } = KN.ui;
  const ATTN = new Set(['reorder', 'low', 'critical', 'empty', 'over']);
  const ORDER = ['critical', 'empty', 'over', 'low', 'reorder', 'ok', 'nodata'];
  const NO_AREA = '__none';
  const CYCLE_MS = 15000;
  const state = { area: 'all', cycle: false };
  let cycleTimer = null;

  /** Nhóm bồn theo vị trí/khu vực đã nhập trong cấu hình bồn. */
  function areas() {
    const st = KN.store;
    const all = st.tanksSorted();
    const map = new Map();
    for (const t of all) {
      const key = String(t.location || '').trim() || NO_AREA;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    const list = [...map.entries()].map(([key, tanks]) => ({ key, label: key === NO_AREA ? 'Chưa phân khu' : key, tanks }));
    list.sort((a, b) => (a.key === NO_AREA) - (b.key === NO_AREA) || a.label.localeCompare(b.label, 'vi', { numeric: true }));
    return [{ key: 'all', label: 'Tất cả', tanks: all }, ...(list.length > 1 || (list[0] && list[0].key !== NO_AREA) ? list : [])];
  }
  /** "Khu A – bồn ngoài trời" → "Khu A" cho nhãn tab (nhãn đầy đủ trong tiêu đề khu). */
  const short = (label) => String(label).split(/\s+[–—-]\s+/)[0];

  function tabs(list, now) {
    return list.map((a, i) => {
      const sel = a.key === state.area;
      const nAttn = a.tanks.filter((t) => ATTN.has(KN.store.metrics(t.id, now).status)).length;
      return html`<button type="button" role="tab" class="hmi-tab" id="hmi-tab-${i}" aria-controls="hmi-stage" aria-selected="${String(sel)}" tabindex="${sel ? '0' : '-1'}" data-area="${a.key}" title="${a.label}">
        <span>${short(a.label)}</span><span class="hmi-count" aria-hidden="true">${a.tanks.length}</span>${nAttn ? html`<span class="hmi-count has-alert" aria-hidden="true">${icon('alert')}${nAttn}</span>` : ''}
        <span class="sr-only">: ${a.tanks.length} bồn${nAttn ? `, ${nAttn} cần chú ý` : ''}</span></button>`;
    });
  }

  function stage(area, ms) {
    const withData = ms.filter((m) => m.hasData);
    const stock = withData.reduce((a, m) => a + m.balanceKg, 0);
    const capL = ms.reduce((a, m) => a + (m.capL || 0), 0);
    const volL = withData.reduce((a, m) => a + Math.max(0, m.volL), 0);
    const attn = ms.filter((m) => ATTN.has(m.status)).length;
    const sorted = ms.slice();
    return html`
      <div class="hmi-head">
        <h2 class="hmi-title">${area.key === 'all' ? 'Tất cả khu vực' : area.label}</h2>
        <div class="hmi-sum">
          <span><strong>${ms.length}</strong> bồn</span>
          <span>Tồn <strong>${fmt.kg(stock, 0)}</strong></span>
          <span>Đang chứa <strong>${fmt.pct(capL ? (volL / capL) * 100 : 0)}</strong> tổng dung tích</span>
          <span>${attn ? html`<strong class="text-critical">${attn}</strong> bồn cần chú ý` : 'Không bồn nào cần chú ý'}</span>
        </div>
      </div>
      ${sorted.length ? html`<div class="hmi-grid">${sorted.map((m) => KN.charts.station(m, { size: 'lg' }))}</div>` : KN.ui.empty('Khu vực này chưa có bồn', 'Gán vị trí/khu vực trong cấu hình bồn để nhóm bồn theo khu.')}`;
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

  /** Trạng thái kết nối + giờ. Chỉ viết lại khi trạng thái hoặc phút đổi; beat: có số liệu mới → chấm xanh nháy 2 lần. */
  function live(root, beat) {
    const el = root.querySelector('[data-slot="live"]');
    if (!el) return;
    const cs = KN.api.state;
    let cls = ' is-down', text = cs.live === 'connecting' ? 'Đang kết nối…' : 'Mất kết nối';
    if (cs.live === 'live') { cls = ' is-live'; text = 'Trực tuyến'; }
    const d = new Date();
    const hm = `${KN.ui.pad(d.getHours())}:${KN.ui.pad(d.getMinutes())}`;
    const key = cls + text + hm;
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.className = 'hmi-live' + cls;
      el.innerHTML = String(html`<span class="sync-dot" aria-hidden="true"></span><span>${text}</span><span aria-hidden="true">·</span><time datetime="${d.toISOString()}">${hm}</time>`);
    }
    const dot = el.querySelector('.sync-dot');
    if (beat && cs.live === 'live' && dot && dot.animate && !(reduceMotion && reduceMotion.matches)) {
      dot.animate([{ opacity: 1 }, { opacity: 0.3 }, { opacity: 1 }], { duration: 1100, iterations: 2, easing: 'ease-in-out' });
    }
  }

  function draw(root, beat) {
    const now = Date.now();
    const list = areas();
    if (!list.some((a) => a.key === state.area)) state.area = 'all';
    const tabsEl = root.querySelector('[data-slot="tabs"]');
    const stageEl = root.querySelector('[data-slot="stage"]');
    if (!tabsEl || !stageEl) return;
    const area = list.find((a) => a.key === state.area);
    const ms = area.tanks.map((t) => KN.store.metrics(t.id, now));
    KN.ui.keepFocus(tabsEl, () => { tabsEl.innerHTML = String(html`${tabs(list, now)}`); });
    const selTab = tabsEl.querySelector('[aria-selected="true"]');
    if (selTab) stageEl.setAttribute('aria-labelledby', selTab.id);
    KN.ui.keepFocus(stageEl, () => { stageEl.innerHTML = String(stage(area, ms)); });
    root.querySelector('[data-slot="legend"]').innerHTML = String(html`${legend(ms)}`);
    const d = new Date(now);
    root.querySelector('[data-slot="stamp"]').textContent = `Số liệu lúc ${KN.ui.pad(d.getHours())}:${KN.ui.pad(d.getMinutes())}:${KN.ui.pad(d.getSeconds())} · tự cập nhật khi có thay đổi`;
    live(root, beat);
  }

  function select(root, key, focus) {
    state.area = key;
    draw(root);
    if (focus) {
      const t = root.querySelector('[data-slot="tabs"] [aria-selected="true"]');
      if (t) { t.focus(); t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
  }

  function syncButtons(root) {
    const kiosk = document.documentElement.classList.contains('kiosk');
    const f = root.querySelector('[data-mon="full"]');
    if (f) {
      f.setAttribute('aria-pressed', String(kiosk));
      f.innerHTML = String(html`${icon(kiosk ? 'minimize' : 'maximize')}<span class="lbl">${kiosk ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</span>`);
      f.title = kiosk ? 'Thoát chế độ toàn màn hình (Esc)' : 'Hiển thị toàn màn hình cho màn hình treo tường';
    }
    const c = root.querySelector('[data-mon="cycle"]');
    if (c) {
      c.setAttribute('aria-pressed', String(state.cycle));
      c.innerHTML = String(html`${icon(state.cycle ? 'pause' : 'play')}<span class="lbl">${state.cycle ? 'Dừng tự chuyển' : 'Tự chuyển khu'}</span>`);
    }
  }

  function setCycle(root) {
    clearInterval(cycleTimer);
    cycleTimer = null;
    syncButtons(root);
    if (!state.cycle) return;
    cycleTimer = setInterval(() => {
      if (!root.isConnected) { clearInterval(cycleTimer); cycleTimer = null; return; }
      if (document.hidden || document.querySelector('dialog[open]')) return;
      const list = areas();
      if (list.length < 2) return;
      const i = list.findIndex((a) => a.key === state.area);
      state.area = list[(i + 1) % list.length].key;
      draw(root);
    }, CYCLE_MS);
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
    render() {
      return html`
        <section class="hmi" aria-label="Màn hình giám sát bồn">
          <div class="hmi-bar">
            <div class="hmi-tabs" role="tablist" aria-label="Khu vực" data-slot="tabs"></div>
            <div class="hmi-tools">
              <span class="hmi-live" data-slot="live"></span>
              <button type="button" class="btn btn-sm hmi-btn" data-mon="cycle" aria-pressed="false" title="Tự chuyển lần lượt qua các khu vực mỗi ${CYCLE_MS / 1000} giây"></button>
              <button type="button" class="btn btn-sm hmi-btn" data-mon="full" aria-pressed="false"></button>
            </div>
          </div>
          <div class="hmi-stage" id="hmi-stage" role="tabpanel" tabindex="0" data-slot="stage"></div>
          <div class="hmi-foot"><div class="hmi-legend" data-slot="legend" aria-label="Số bồn theo trạng thái"></div><span class="grow muted small" data-slot="stamp"></span></div>
        </section>`;
    },
    mount(root) {
      root.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-area]');
        if (tab) { select(root, tab.dataset.area, true); return; }
        const b = e.target.closest('[data-mon]');
        if (!b) return;
        if (b.dataset.mon === 'cycle') { state.cycle = !state.cycle; setCycle(root); }
        else toggleFull(root);
      });
      root.querySelector('[data-slot="tabs"]').addEventListener('keydown', (e) => {
        const tabsEls = [...root.querySelectorAll('[data-area]')];
        const i = tabsEls.indexOf(document.activeElement);
        if (i < 0) return;
        let j = null;
        if (e.key === 'ArrowRight') j = (i + 1) % tabsEls.length;
        else if (e.key === 'ArrowLeft') j = (i - 1 + tabsEls.length) % tabsEls.length;
        else if (e.key === 'Home') j = 0;
        else if (e.key === 'End') j = tabsEls.length - 1;
        if (j == null) return;
        e.preventDefault();
        select(root, tabsEls[j].dataset.area, true);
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
      setCycle(root);
      draw(root);
    },
    update(root) { draw(root, true); },
    unmount() {
      clearInterval(this._clock);
      clearInterval(cycleTimer);
      cycleTimer = null;
      if (this._off) this._off();
      document.removeEventListener('fullscreenchange', this._fs);
      document.removeEventListener('keydown', this._esc);
    },
  };
})();
