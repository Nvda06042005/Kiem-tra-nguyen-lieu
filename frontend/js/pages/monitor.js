/*
 * KovaNano — Màn hình giám sát kiểu HMI (#/monitor): ô sổ xuống chọn nhóm giám sát — Kiểm soát chất lỏng (mọi bồn
 * trừ 214, 215), Kiểm soát chất rắn (214, 215), Kiểm soát pasti (205 P3, 206 PC, 207 P6, 208 P5, 218 PD2, 219 PA);
 * trạm bồn với hình bồn, số liệu và cờ trạng thái; toàn màn hình cho màn hình treo tường, tự chuyển lần lượt qua các nhóm.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon } = KN.ui;
  const ORDER = ['critical', 'empty', 'over', 'low', 'ok', 'nodata'];
  const GROUP_KEYS = Object.keys(C.TANK_GROUPS);
  const CYCLE_MS = 15000;
  const state = { group: GROUP_KEYS[0], cycle: false };
  let cycleTimer = null;

  /** Ba nhóm giám sát và các bồn của từng nhóm (nhóm theo mã bồn hoặc "Nhóm giám sát" trong cấu hình bồn). */
  function groups() {
    const all = KN.store.tanksSorted();
    return GROUP_KEYS.map((key) => ({ key, label: C.TANK_GROUPS[key].label, tanks: all.filter((t) => C.inGroup(t, key)) }));
  }
  const optionText = (g) => `${g.label} (${g.tanks.length} bồn)`;

  function stage(g, ms) {
    const withData = ms.filter((m) => m.hasData);
    const stock = withData.reduce((a, m) => a + m.balanceKg, 0);
    const capL = ms.reduce((a, m) => a + (m.capL || 0), 0);
    const volL = withData.reduce((a, m) => a + Math.max(0, m.volL), 0);
    return html`
      <div class="hmi-head">
        <h2 class="hmi-title" id="hmi-title">${g.label}</h2>
        <div class="hmi-sum">
          <span><strong>${ms.length}</strong> bồn · <strong>${withData.length}</strong> có số liệu</span>
          <span>Tồn <strong>${fmt.kg(stock, 0)}</strong></span>
          <span>Đang chứa <strong>${fmt.pct(capL ? (volL / capL) * 100 : 0)}</strong> tổng dung tích</span>
        </div>
      </div>
      ${ms.length
        ? html`<div class="hmi-grid">${ms.map((m) => KN.charts.station(m, { size: 'lg' }))}</div>`
        : KN.ui.empty('Nhóm này chưa có bồn', 'Chọn "Nhóm giám sát" trong cấu hình bồn để đưa bồn vào nhóm.')}`;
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
    const list = groups();
    if (!list.some((g) => g.key === state.group)) state.group = GROUP_KEYS[0];
    const sel = root.querySelector('[data-slot="group"]');
    const stageEl = root.querySelector('[data-slot="stage"]');
    if (!sel || !stageEl) return;
    // Chỉ sửa chữ của các lựa chọn (không dựng lại ô chọn) để ô đang mở không bị đóng khi số liệu cập nhật
    list.forEach((g) => {
      const o = sel.querySelector(`option[value="${g.key}"]`);
      if (o && o.textContent !== optionText(g)) o.textContent = optionText(g);
    });
    if (sel.value !== state.group) sel.value = state.group;
    const g = list.find((x) => x.key === state.group);
    const ms = g.tanks.map((t) => KN.store.metrics(t.id, now));
    KN.ui.keepFocus(stageEl, () => { stageEl.innerHTML = String(stage(g, ms)); });
    root.querySelector('[data-slot="legend"]').innerHTML = String(html`${legend(ms)}`);
    const d = new Date(now);
    root.querySelector('[data-slot="stamp"]').textContent = `Số liệu lúc ${KN.ui.pad(d.getHours())}:${KN.ui.pad(d.getMinutes())}:${KN.ui.pad(d.getSeconds())} · tự cập nhật khi có thay đổi`;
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
    const c = root.querySelector('[data-mon="cycle"]');
    if (c) {
      c.setAttribute('aria-pressed', String(state.cycle));
      c.innerHTML = String(html`${icon(state.cycle ? 'pause' : 'play')}<span class="lbl">${state.cycle ? 'Dừng tự chuyển' : 'Tự chuyển nhóm'}</span>`);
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
      // Bỏ qua nhóm chưa có bồn
      const list = groups().filter((g) => g.tanks.length);
      if (list.length < 2) return;
      const i = list.findIndex((g) => g.key === state.group);
      state.group = list[(i + 1) % list.length].key;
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
            <div class="hmi-pick">
              <label for="hmi-group">Nhóm giám sát</label>
              <select id="hmi-group" data-slot="group">${groups().map((g) => html`<option value="${g.key}" ${g.key === state.group ? 'selected' : ''}>${optionText(g)}</option>`)}</select>
            </div>
            <div class="hmi-tools">
              <span class="hmi-live" data-slot="live"></span>
              <button type="button" class="btn btn-sm hmi-btn" data-mon="cycle" aria-pressed="false" title="Tự chuyển lần lượt qua các nhóm mỗi ${CYCLE_MS / 1000} giây"></button>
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
        draw(root);
      });
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mon]');
        if (!b) return;
        if (b.dataset.mon === 'cycle') { state.cycle = !state.cycle; setCycle(root); }
        else toggleFull(root);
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
