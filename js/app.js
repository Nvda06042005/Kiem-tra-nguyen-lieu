/*
 * KovaNano — Khung ứng dụng: thanh bên, thanh trên, điều hướng theo hash (#/trang/tham-số?truy-vấn),
 * trạng thái kết nối dữ liệu chung, xử lý các nút thao tác chung (data-action) và cập nhật giao diện
 * khi dữ liệu thay đổi trên máy hoặc từ máy khác qua Realtime.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox } = KN.ui;
  KN.pages = KN.pages || {};

  const NAV = [
    ['Giám sát', [
      ['dashboard', '#/', 'dashboard', 'Tổng quan'],
      ['monitor', '#/monitor', 'monitor', 'Màn hình giám sát'],
      ['tanks', '#/tanks', 'tank', 'Bồn chứa'],
    ]],
    ['Sổ kho', [
      ['refills', '#/refills', 'truck', 'Lịch sử nạp'],
      ['consumption', '#/consumption', 'chart', 'Tiêu thụ theo ngày'],
      ['log', '#/log', 'list', 'Nhật ký giao dịch'],
    ]],
    ['Danh mục & công cụ', [
      ['materials', '#/materials', 'flask', 'Nguyên liệu'],
      ['calculator', '#/calculator', 'calculator', 'Tính bồn'],
      ['guide', '#/guide', 'book', 'Hướng dẫn & công thức'],
    ]],
    ['Hệ thống', [
      ['sync', '#/sync', 'cloud', 'Dữ liệu chung'],
      ['settings', '#/settings', 'settings', 'Cài đặt & dữ liệu'],
    ]],
  ];
  const NAV_OF = { tank: 'tanks', account: 'sync', cloud: 'sync' };
  const THEME_KEY = 'kovanano.ui-theme';
  /** Đang khởi động / đang tải dữ liệu chung → hiện vòng chờ thay cho trang. */
  const BUSY = new Set(['init', 'loading']);
  /** Trang không tự vẽ lại khi máy khác thay đổi dữ liệu (đang có ô nhập của người dùng). */
  const STATIC_PAGES = new Set(['calculator', 'guide']);

  let appEl, viewEl, titleEl;
  let cur = null; // { route, page, el }
  let lastDay = null;
  let lastPhase = null;

  /* ---------------- Khung giao diện ---------------- */
  function shell() {
    return html`
      <a class="skip-link" href="#view" data-action="skip">Bỏ qua tới nội dung chính</a>
      <div class="app" id="app">
        <aside class="sidebar" id="sidebar" aria-label="Thanh điều hướng">
          <div class="brand">
            <span class="brand-mark" aria-hidden="true">${icon('droplet')}</span>
            <div><div class="brand-name" data-slot="plant">KovaNano</div><div class="brand-sub">Quản lý bồn nguyên liệu</div></div>
          </div>
          <nav aria-label="Điều hướng chính">
            ${NAV.map(([group, items]) => html`
              <div class="nav-label">${group}</div>
              ${items.map(([key, href, ic, label]) => html`<a href="${href}" data-nav="${key}">${icon(ic)}<span>${label}</span>${key === 'tanks' ? html`<span class="nav-count" data-slot="attn"></span>` : ''}</a>`)}`)}
          </nav>
          <div class="sidebar-foot" data-slot="storage"></div>
        </aside>
        <div class="nav-scrim" data-action="nav-close" hidden></div>
        <div class="main">
          <header class="topbar">
            <button type="button" class="btn btn-ghost btn-icon nav-toggle" data-action="nav-toggle" aria-controls="sidebar" aria-expanded="false" aria-label="Mở menu điều hướng">${icon('menu')}</button>
            <div class="tb-title">
              <h1 id="page-title" tabindex="-1">KovaNano</h1>
              <div class="tb-sub"><time data-slot="clock"></time></div>
            </div>
            <div class="tb-actions">
              <a class="sync-pill" href="#/sync" data-slot="sync"></a>
              <span class="tb-sep" aria-hidden="true"></span>
              <div class="tb-quick" role="group" aria-label="Ghi nhanh giao dịch">
                <button type="button" class="btn btn-primary" data-action="refill" aria-label="Ghi phiếu nạp">${icon('refill')}<span class="lbl">Nạp</span></button>
                <button type="button" class="btn" data-action="usage" aria-label="Ghi xuất dùng">${icon('usage')}<span class="lbl">Xuất dùng</span></button>
                <button type="button" class="btn" data-action="measure" aria-label="Ghi kết quả đo mức">${icon('measure')}<span class="lbl">Đo mức</span></button>
              </div>
              <button type="button" class="btn btn-ghost btn-icon" data-action="theme" data-slot="theme-btn" aria-label="Chuyển giao diện sáng">${icon('sun')}</button>
            </div>
          </header>
          <div class="conn-slot" data-slot="conn"></div>
          <main id="view" class="view" tabindex="-1"><div class="loading">Đang tải dữ liệu…</div></main>
        </div>
      </div>`;
  }

  /* ---------------- Giao diện sáng/tối (lưu riêng trên từng máy) ---------------- */
  function savedTheme() {
    try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
  }
  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(THEME_KEY, t); } catch { /* bỏ qua */ }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0b1120' : '#eef2f7');
    const b = document.querySelector('[data-slot="theme-btn"]');
    if (b) {
      b.innerHTML = String(icon(t === 'dark' ? 'sun' : 'moon'));
      b.setAttribute('aria-label', t === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối');
      b.title = b.getAttribute('aria-label');
    }
  }

  /* ---------------- Chế độ toàn màn hình cho màn hình giám sát ---------------- */
  function setKiosk(on) {
    document.documentElement.classList.toggle('kiosk', !!on);
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }

  /* ---------------- Điều hướng ---------------- */
  function parseRoute() {
    const h = location.hash || '#/';
    const s = h.startsWith('#/') ? h.slice(2) : '';
    const [path, qs] = s.split('?');
    const parts = path.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    const query = {};
    if (qs) new URLSearchParams(qs).forEach((v, k) => { query[k] = v; });
    return { name: parts[0] || 'dashboard', param: parts[1] || '', query };
  }

  const NOT_FOUND = {
    title: 'Không tìm thấy trang',
    render: () => html`<section class="card">${KN.ui.empty('Không tìm thấy trang', 'Đường dẫn không đúng.', html`<a class="btn" href="#/">${icon('arrowLeft')}Về Tổng quan</a>`)}</section>`,
  };

  /** Có dữ liệu để vẽ trang (dữ liệu chung đã tải, hoặc đang dùng dữ liệu trên máy). */
  const ready = () => KN.cloud.state.phase === 'online' || KN.cloud.state.phase === 'local';

  /** Đang tải / mất kết nối: vòng chờ hoặc thẻ báo lỗi (có nút Thử lại) thay cho trang. */
  function drawState(cs) {
    if (cur && cur.page.unmount) { try { cur.page.unmount(cur.el); } catch (e) { console.error(e); } }
    cur = null;
    setKiosk(false);
    if (cs.phase === 'error') {
      titleEl.textContent = 'Mất kết nối';
      document.title = 'Mất kết nối · KovaNano — Quản lý bồn nguyên liệu';
      viewEl.innerHTML = String(html`
        <section class="card state-card" role="alert">
          <span class="state-ic tone-critical">${icon(cs.errorKind === 'config' ? 'alert' : 'cloudOff')}</span>
          <h2>Không kết nối được dữ liệu chung</h2>
          <p>${cs.error || 'Lỗi không xác định.'}</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-action="sync-retry">${icon('refresh')}Thử lại</button>
            <button type="button" class="btn" data-action="use-local">${icon('hardDrive')}Dùng tạm dữ liệu trên máy này</button>
          </div>
          <p class="muted small">Dữ liệu trên máy này là bản riêng của trình duyệt, không chia sẻ với máy khác. Trang tự kết nối lại khi có mạng.</p>
        </section>`);
    } else {
      titleEl.textContent = 'KovaNano';
      viewEl.innerHTML = String(html`<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span><div>${cs.phase === 'init' ? 'Đang khởi động…' : 'Đang tải dữ liệu chung…'}</div></div>`);
    }
  }

  function render(opts = {}) {
    if (!ready()) { drawState(KN.cloud.state); return; }
    const route = parseRoute();
    const page = KN.pages[route.name] || NOT_FOUND;
    if (route.name !== 'monitor') setKiosk(false);
    const el = document.createElement('div');
    el.className = 'page page-' + route.name;
    const keepScroll = opts.keepScroll ? window.scrollY : null;
    if (cur && cur.page.unmount && cur.el !== el) { try { cur.page.unmount(cur.el); } catch (e) { console.error(e); } }
    try {
      el.innerHTML = page.render(route.param, route.query);
      viewEl.replaceChildren(el);
      cur = { route, page, el };
      if (page.mount) page.mount(el, route.param, route.query);
    } catch (e) {
      console.error(e);
      viewEl.innerHTML = html`<section class="card"><div class="callout tone-critical">${icon('octagon')}<div><strong>Lỗi hiển thị trang.</strong> ${e.message}</div></div></section>`;
    }
    const title = page.title || 'KovaNano';
    titleEl.textContent = title;
    const docTitle = page.titleFor ? page.titleFor(route.param) : title;
    document.title = `${docTitle} · ${KN.store.settings.plantName || 'KovaNano'} — Quản lý bồn nguyên liệu`;
    const navKey = NAV_OF[route.name] || route.name;
    appEl.querySelectorAll('[data-nav]').forEach((a) => {
      if (a.dataset.nav === navKey) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    closeNav();
    if (keepScroll != null) window.scrollTo(0, keepScroll);
    else if (!opts.initial) {
      window.scrollTo(0, 0);
      titleEl.focus({ preventScroll: true });
    }
  }

  /* Gom nhiều thay đổi dữ liệu trong cùng một nhịp → cập nhật trang 1 lần */
  let pending = [];
  let scheduled = false;
  const onlyCosmetic = (patch) => patch && Object.keys(patch).every((k) => window.KNDbMap.DEVICE_SETTINGS.includes(k));
  function onStoreChange(evt) {
    pending.push(evt);
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const evts = pending;
      pending = [];
      if (!appEl || !ready()) return;
      refreshChrome();
      if (!cur) return;
      const full = evts.some((e) => e.type === 'reset'
        || (e.type === 'remote' && (e.full || e.settings))
        || (e.type === 'settings' && e.patch && ('dayStartHour' in e.patch || 'avgWindowDays' in e.patch)));
      const remoteOnly = evts.every((e) => e.type === 'remote');
      if (remoteOnly && STATIC_PAGES.has(cur.route.name)) return;
      if (!full && cur.page.update) {
        try { cur.page.update(cur.el, evts[evts.length - 1]); } catch (e) { console.error(e); render({ keepScroll: true }); }
      } else if (full || evts.some((e) => e.type !== 'settings' || !onlyCosmetic(e.patch))) {
        render({ keepScroll: true });
      }
    });
  }

  /* ---------------- Phần chung: tên nhà máy, số bồn cần chú ý, trạng thái kết nối ---------------- */
  function connBanner(cs) {
    if (cs.phase !== 'local') return '';
    if (cs.fallback === 'auth' || cs.fallback === 'access') {
      const needsLogin = cs.fallback === 'auth';
      const message = needsLogin ? 'Đăng nhập KovaNano để tự đồng bộ dữ liệu trên các thiết bị.' : cs.error;
      return html`<div class="banner tone-info" role="status">${icon('user')}<div>${message} Đang dùng dữ liệu trên trình duyệt này.</div><a class="btn btn-sm btn-primary" href="#/sync">${needsLogin ? 'Đăng nhập' : 'Dữ liệu chung'}</a></div>`;
    }
    if (cs.fallback === 'schema') {
      return html`<div class="banner tone-warning" role="status">${icon('database')}<div><strong>Chưa có cơ sở dữ liệu chung trên Supabase</strong> — cần cài một lần (khoảng 1 phút). Trong lúc chờ, trang dùng dữ liệu riêng trên máy này, chưa chia sẻ cho máy khác.</div><a class="btn btn-sm btn-primary" href="#/sync">${icon('database')}Cài đặt ngay</a></div>`;
    }
    if (cs.fallback === 'user') {
      return html`<div class="banner tone-info" role="status">${icon('hardDrive')}<div><strong>Đang dùng dữ liệu riêng trên máy này</strong> (không đồng bộ với máy khác).</div><button type="button" class="btn btn-sm" data-action="sync-retry">${icon('refresh')}Kết nối lại dữ liệu chung</button></div>`;
    }
    if (cs.fallback === 'nolib') {
      return html`<div class="banner tone-warning" role="status">${icon('alert')}<div><strong>Không tải được thư viện kết nối Supabase</strong> (js/vendor/supabase.js) — đang dùng dữ liệu riêng trên máy này. Tải lại trang khi có mạng.</div></div>`;
    }
    return '';
  }

  function refreshSync() {
    if (!appEl) return;
    const cs = KN.cloud.state;
    const pill = appEl.querySelector('[data-slot="sync"]');
    if (pill) {
      let cls = '', ic = 'hardDrive', text = 'Trên máy này';
      let title = 'Đang dùng dữ liệu riêng trên trình duyệt này (không đồng bộ). Bấm để xem chi tiết.';
      if (cs.phase === 'online') {
        if (cs.saving) { cls = 'is-saving'; ic = 'cloudUp'; text = 'Đang lưu…'; title = 'Đang ghi thay đổi lên máy chủ PostgreSQL.'; }
        else if (cs.realtime === 'live') { cls = 'is-live'; ic = 'cloud'; text = 'Trực tuyến'; title = 'Đang đồng bộ tức thì với dữ liệu chung (PostgreSQL).'; }
        else if (cs.realtime === 'connecting') { cls = 'is-down'; ic = 'cloud'; text = 'Đang kết nối…'; title = 'Đang kết nối kênh cập nhật tức thì.'; }
        else { cls = 'is-down'; ic = 'cloudOff'; text = 'Mất kết nối'; title = 'Mất kết nối cập nhật tức thì — số liệu có thể chưa mới nhất. Bấm để xem chi tiết.'; }
      } else if (BUSY.has(cs.phase)) {
        cls = 'is-saving'; ic = 'cloud'; text = 'Đang kết nối…'; title = 'Đang tải dữ liệu chung từ máy chủ PostgreSQL.';
      } else if (cs.phase === 'error') {
        cls = 'is-down'; ic = 'cloudOff'; text = 'Mất kết nối'; title = cs.error || 'Không kết nối được dữ liệu chung.';
      } else if (cs.fallback === 'schema' || cs.fallback === 'nolib') {
        cls = 'is-down'; title = 'Chưa kết nối được dữ liệu chung — đang dùng dữ liệu riêng trên máy này. Bấm để xem hướng dẫn.';
      }
      pill.className = 'sync-pill' + (cls ? ' ' + cls : '');
      pill.innerHTML = String(html`<span class="sync-dot" aria-hidden="true"></span>${icon(ic)}<span class="lbl">${text}</span>`);
      pill.title = title;
      pill.setAttribute('aria-label', `${text}. ${title}`);
    }
    const conn = appEl.querySelector('[data-slot="conn"]');
    if (conn) conn.innerHTML = String(connBanner(cs));
    // Chưa có dữ liệu (đang tải / mất kết nối) → ẩn nút ghi nhanh để không ghi nhầm vào dữ liệu trên máy
    appEl.querySelectorAll('.tb-quick, .tb-sep').forEach((el) => { el.hidden = !ready(); });
    const foot = appEl.querySelector('[data-slot="storage"]');
    if (foot) {
      const s = KN.store.settings;
      if (KN.store.shared) {
        foot.innerHTML = String(html`${icon('cloud')}<span><strong>Dữ liệu chung</strong> · PostgreSQL${cs.lastSync ? html`<br>Tải lúc ${fmt.dtShort(cs.lastSync)}` : ''}</span>`);
      } else if (!ready()) {
        foot.innerHTML = String(html`${icon(cs.phase === 'error' ? 'cloudOff' : 'cloud')}<span>${cs.phase === 'error' ? 'Chưa kết nối được dữ liệu chung' : 'Đang kết nối dữ liệu chung…'}</span>`);
      } else {
        const where = { idb: 'Lưu trên trình duyệt này', ls: 'Lưu trên trình duyệt (localStorage)', memory: 'Không lưu được — dữ liệu tạm' }[KN.storageMode] || 'Lưu trên trình duyệt này';
        foot.innerHTML = String(html`${icon(KN.storageMode === 'memory' ? 'alert' : 'hardDrive')}<span>${where}<br>${s.lastBackupAt ? `Sao lưu: ${fmt.dtShort(s.lastBackupAt)}` : 'Chưa sao lưu'}</span>`);
      }
    }
  }

  function refreshChrome() {
    if (!appEl) return;
    const st = KN.store;
    const s = st.settings;
    const plant = appEl.querySelector('[data-slot="plant"]');
    if (plant) plant.textContent = s.plantName || 'KovaNano';
    const now = Date.now();
    let attn = 0, crit = 0;
    for (const t of ready() ? st.tanks() : []) {
      const m = st.metrics(t.id, now);
      if (!m) continue;
      if (['reorder', 'low', 'critical', 'empty', 'over'].includes(m.status)) attn++;
      if (['critical', 'empty', 'over'].includes(m.status)) crit++;
    }
    const b = appEl.querySelector('[data-slot="attn"]');
    if (b) {
      b.textContent = attn ? String(attn) : '';
      b.className = 'nav-count' + (crit ? ' tone-critical' : '');
      if (attn) b.setAttribute('aria-label', `${attn} bồn cần chú ý${crit ? `, ${crit} khẩn` : ''}`);
      else b.removeAttribute('aria-label');
      b.title = attn ? b.getAttribute('aria-label') : '';
    }
    refreshSync();
  }

  /* ---------------- Trạng thái kết nối ---------------- */
  function onCloud(cs) {
    if (!appEl) return;
    if (cs.phase !== lastPhase) {
      lastPhase = cs.phase;
      refreshChrome();
      render({ initial: true });
    } else {
      refreshSync();
    }
  }

  function tickClock() {
    const el = appEl.querySelector('[data-slot="clock"]');
    const d = new Date();
    if (el) {
      el.dateTime = d.toISOString();
      el.textContent = `${['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][d.getDay()]}, ${fmt.date(d)} · ${KN.ui.pad(d.getHours())}:${KN.ui.pad(d.getMinutes())}`;
    }
    // Sang ngày mới (theo giờ bắt đầu ngày sản xuất) → vẽ lại để "hôm nay" và trung bình được cập nhật
    const day = KN.store.keyOf()(Date.now());
    if (lastDay && day !== lastDay && !document.querySelector('dialog[open]') && ready()) { refreshChrome(); render({ keepScroll: true }); }
    lastDay = day;
  }

  /* ---------------- Menu trên điện thoại ---------------- */
  function openNav() {
    appEl.classList.add('nav-open');
    appEl.querySelector('.nav-scrim').hidden = false;
    appEl.querySelector('[data-action="nav-toggle"]').setAttribute('aria-expanded', 'true');
    const first = appEl.querySelector('#sidebar a');
    if (first) first.focus();
  }
  function closeNav() {
    if (!appEl || !appEl.classList.contains('nav-open')) return;
    appEl.classList.remove('nav-open');
    appEl.querySelector('.nav-scrim').hidden = true;
    appEl.querySelector('[data-action="nav-toggle"]').setAttribute('aria-expanded', 'false');
  }

  /* ---------------- Thao tác chung ---------------- */
  function backup() {
    const st = KN.store;
    const data = st.exportData();
    const name = `KovaNano_saoluu_${KN.ui.stamp()}.json`;
    KN.ui.downloadText(name, JSON.stringify(data));
    st.saveSettings({ lastBackupAt: new Date().toISOString() }).catch(() => {});
    toast('good', `Đã tải file sao lưu ${name} (${fmt.n(data.tx.length, 0)} giao dịch). Hãy cất file ở nơi an toàn.`);
  }

  async function deleteTx(id) {
    const st = KN.store;
    const x = st.txAll().find((t) => t.id === id);
    if (!x) return;
    const t = st.tank(x.tankId);
    const r = st.rowIndex().get(id);
    const block = st.checkDelete([id]);
    if (block) {
      toast('critical', `Không thể xóa: ${block} Hãy xóa/sửa các giao dịch xuất phía sau trước, hoặc dùng "Điều chỉnh".`, 7000);
      return;
    }
    const qty = r ? KN.txQty(r) : 0;
    const ok = await confirmBox({
      title: 'Xóa giao dịch?',
      message: html`<p><strong>${KN.ui.txLabel(x.type)}</strong> · bồn ${t ? t.code : '?'} · ${fmt.dt(x.ts)} · ${x.type === 'measure' && r && r.opening ? fmt.kg(qty) : fmt.signed(qty, 'kg')}</p>
        <p>Tồn của bồn sau thời điểm này sẽ được tính lại${st.shared ? ' trên mọi máy. Xóa nhầm thì chỉ lấy lại được bằng lệnh trên Supabase (xem trang Dữ liệu chung).' : '. Không thể hoàn tác.'}</p>`,
      confirmText: 'Xóa giao dịch',
      danger: true,
    });
    if (!ok) return;
    try {
      await st.deleteTx([id]);
      toast('good', 'Đã xóa giao dịch.');
    } catch (e) {
      toast('critical', 'Không xóa được: ' + e.message, 6500);
    }
  }

  async function legacyImport() {
    const st = KN.store;
    const L = st.legacyDetect();
    if (!L) { toast('info', 'Không tìm thấy dữ liệu phiên bản cũ.'); return; }
    const ok = await confirmBox({
      title: 'Nhập dữ liệu phiên bản cũ?',
      message: html`<p>Tìm thấy ${L.tanks.length} bồn và ${L.history.length} dòng lịch sử sử dụng.</p>
        <p>Mỗi bồn trùng mã sẽ có một lần đo tồn đầu kỳ và các lần xuất dùng theo lịch sử cũ; giao dịch hiện có của các bồn đó sẽ bị thay thế. Kích thước bồn và nguyên liệu cần cấu hình lại cho đúng thực tế.</p>`,
      confirmText: 'Nhập dữ liệu',
    });
    if (!ok) return;
    try {
      const r = await st.legacyImport();
      toast('good', `Đã nhập ${r.tanks} bồn, ${r.usages} lần xuất dùng${r.skipped ? ` (bỏ qua ${r.skipped} bồn không khớp mã)` : ''}.`, 6000);
    } catch (e) {
      toast('critical', 'Nhập dữ liệu cũ thất bại: ' + e.message);
    }
  }

  function onAction(e) {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const a = el.dataset.action;
    const F = KN.forms;
    if (!ready() && /^(refill|usage|measure|adjust|tank-|material-|barem|tx-delete|backup|legacy-)/.test(a)) return;
    switch (a) {
      case 'refill': case 'usage': case 'measure': case 'adjust':
        F.openTx(a, el.dataset.tank || (cur && cur.route.name === 'tank' ? cur.route.param : ''));
        break;
      case 'tank-new': case 'tank-edit': case 'material-new': case 'material-edit':
        if (a === 'tank-new') F.openTank();
        else if (a === 'tank-edit') F.openTank(el.dataset.tank);
        else if (a === 'material-new') F.openMaterial();
        else F.openMaterial(el.dataset.id);
        break;
      case 'barem': F.openBarem(el.dataset.tank); break;
      case 'tx-delete': deleteTx(el.dataset.id); break;
      case 'backup': backup(); break;
      case 'legacy-import': legacyImport(); break;
      case 'legacy-dismiss': KN.store.saveSettings({ legacyDismissed: true }); break;
      case 'theme': applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); break;
      case 'sync-retry': el.disabled = true; KN.cloud.retry().finally(() => { el.disabled = false; }); break;
      case 'use-local': KN.cloud.useLocal().catch((err) => toast('critical', err.message)); break;
      case 'sync-refresh':
        el.disabled = true;
        KN.store.refreshShared()
          .then(() => toast('good', 'Đã tải dữ liệu mới nhất từ máy chủ.'))
          .catch((err) => toast('critical', err.message))
          .finally(() => { el.disabled = false; });
        break;
      case 'nav-toggle': if (appEl.classList.contains('nav-open')) closeNav(); else openNav(); break;
      case 'nav-close': closeNav(); break;
      case 'skip': e.preventDefault(); viewEl.focus(); break;
      default: return;
    }
  }

  /* ---------------- Khởi động ---------------- */
  async function start() {
    KN.ui.injectIcons();
    document.body.insertAdjacentHTML('afterbegin', String(shell()));
    appEl = document.getElementById('app');
    viewEl = document.getElementById('view');
    titleEl = document.getElementById('page-title');
    applyTheme(savedTheme());

    document.addEventListener('click', onAction);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && appEl.classList.contains('nav-open')) { closeNav(); appEl.querySelector('[data-action="nav-toggle"]').focus(); } });
    window.addEventListener('unhandledrejection', (e) => {
      console.error(e.reason);
      toast('critical', 'Có lỗi: ' + (e.reason && e.reason.message ? e.reason.message : e.reason));
    });

    try {
      KN.storageMode = await KN.store.init();
    } catch (e) {
      console.error(e);
      viewEl.innerHTML = html`<section class="card"><div class="callout tone-critical">${icon('octagon')}<div><strong>Không mở được dữ liệu.</strong> ${e.message}<br>Hãy thử tải lại trang hoặc dùng trình duyệt khác (Chrome, Edge, Firefox bản mới).</div></div></section>`;
      return;
    }
    KN.store.on(onStoreChange);
    KN.cloud.on(onCloud);
    window.addEventListener('hashchange', () => render());
    document.addEventListener('visibilitychange', () => {
      // Kênh Realtime đang hoạt động thì dữ liệu đã mới; chỉ tải lại khi kênh bị ngắt.
      if (document.hidden || !KN.store.shared || KN.cloud.state.realtime === 'live') return;
      if (document.querySelector('dialog[open]') || (document.activeElement && document.activeElement.matches('input, select, textarea'))) return;
      KN.store.refreshShared().catch((error) => toast('warning', error.message));
    });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.documentElement.classList.remove('kiosk'); });
    // Có mạng trở lại → tự kết nối lại dữ liệu chung
    window.addEventListener('online', () => { if (KN.cloud.state.phase === 'error') KN.cloud.retry(); });

    lastPhase = KN.cloud.state.phase;
    refreshChrome();
    render({ initial: true });
    try {
      await KN.cloud.init();
    } catch (e) {
      console.error(e);
      await KN.cloud.useLocal().catch(() => {});
      toast('warning', 'Không kết nối được dữ liệu chung, đang dùng dữ liệu trên máy này. ' + (e.message || ''), 7000);
    }
    tickClock();
    setInterval(tickClock, 30e3);
    // Lưu nốt dữ liệu đang chờ (chế độ localStorage) khi đóng trang
    window.addEventListener('pagehide', () => KN.store.flush());
  }

  KN.app = { applyTheme, backup, render, setKiosk, refreshChrome };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
