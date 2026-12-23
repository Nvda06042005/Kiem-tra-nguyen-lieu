/*
 * KovaNano — Khung ứng dụng: đăng nhập, thanh bên, thanh trên, điều hướng theo hash (#/trang/tham-số?truy-vấn),
 * trạng thái kết nối máy chủ, xử lý các nút thao tác chung (data-action) và cập nhật giao diện
 * khi dữ liệu thay đổi trên máy này hoặc từ máy khác (kênh cập nhật tức thì).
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
      ['packs', '#/packs', 'package', 'Quy cách nạp'],
      ['log', '#/log', 'list', 'Nhật ký giao dịch'],
    ]],
    // Không còn trang Nguyên liệu (xưởng không quản lý tên nguyên liệu; tỉ trọng nhập khi đo mức) và trang Tính bồn
    // (bảng tính đã nằm trong phiếu Đo mức) → nhóm cuối chỉ còn Hướng dẫn nên gọi là "Trợ giúp"
    ['Trợ giúp', [
      ['guide', '#/guide', 'book', 'Hướng dẫn & công thức'],
    ]],
    // Nhóm "Hệ thống" (Tài khoản & máy chủ, Cài đặt & sao lưu) không hiện trên menu: máy chủ tự sao lưu mỗi ngày.
    // Hai trang vẫn mở được bằng địa chỉ #/account và #/settings khi cần.
  ];
  const NAV_OF = { tank: 'tanks' };
  const ROLE_LABEL = { admin: 'Quản trị viên', operator: 'Vận hành', viewer: 'Chỉ xem' };
  /** Giao diện sáng/tối chọn trên máy này; chưa chọn thì dùng giao diện sáng. */
  const THEME_KEY = 'kovanano.theme';
  /** Trang không tự vẽ lại khi máy khác thay đổi dữ liệu (đang có ô nhập của người dùng). */
  const STATIC_PAGES = new Set(['guide']);
  /** Nút thao tác cần quyền ghi dữ liệu (tài khoản "Chỉ xem" không dùng được). */
  const WRITE_ACTIONS = /^(refill|usage|measure|adjust|tank-new|tank-add|tank-edit|tank-delete|tank-use|tank-pack|tx-delete)$/;
  /** Dòng bản quyền ở chân trang (cả màn hình đăng nhập). */
  const COPYRIGHT = `© ${window.KNCalc.vnParts(Date.now()).y} · Bản quyền thuộc quản lý KovaNanoPro`;

  let appEl, viewEl, titleEl;
  let cur = null; // { route, page, el }
  let lastDay = null;
  let shown = null; // màn hình đang hiện: phase của KN.api.state
  let downTimer = null;

  /* ---------------- Khung giao diện ---------------- */
  function shell() {
    return html`
      <a class="skip-link" href="#view" data-action="skip">Bỏ qua tới nội dung chính</a>
      <div class="app" id="app">
        <aside class="sidebar" id="sidebar" aria-label="Thanh điều hướng">
          <div class="brand">
            <img class="brand-logo" src="assets/kova-logo.svg" alt="KOVA" width="92" height="48">
            <div class="brand-text"><div class="brand-name">${KN.ui.BRAND}</div><div class="brand-sub">Quản lý bồn nguyên liệu</div></div>
          </div>
          <!-- Người đăng nhập: trên máy tính nằm ở góc trái thanh trên cùng; điện thoại/máy tính bảng thì ở đầu menu -->
          <div class="user-card nav-user" data-slot="user"></div>
          <nav aria-label="Điều hướng chính">
            ${NAV.map(([group, items]) => html`
              <div class="nav-label">${group}</div>
              ${items.map(([key, href, ic, label]) => html`<a href="${href}" data-nav="${key}">${icon(ic)}<span>${label}</span>${key === 'tanks' ? html`<span class="nav-count" data-slot="attn"></span>` : ''}</a>`)}`)}
          </nav>
        </aside>
        <div class="nav-scrim" data-action="nav-close" hidden></div>
        <div class="main">
          <header class="topbar">
            <button type="button" class="btn btn-ghost btn-icon nav-toggle" data-action="nav-toggle" aria-controls="sidebar" aria-expanded="false" aria-label="Mở menu điều hướng">${icon('menu')}</button>
            <div class="user-card tb-user" data-slot="user"></div>
            <div class="tb-title">
              <h1 id="page-title" tabindex="-1">${KN.ui.BRAND}</h1>
              <div class="tb-sub"><time data-slot="clock"></time></div>
            </div>
            <div class="tb-actions">
              <span class="sync-pill" role="img" data-slot="sync"></span>
              <span class="tb-sep" aria-hidden="true"></span>
              <div class="tb-quick" role="group" aria-label="Ghi nhanh giao dịch">
                <button type="button" class="btn btn-primary" data-action="refill" aria-label="Ghi phiếu nạp" title="Ghi phiếu nạp">${icon('refill')}<span class="lbl">Nạp</span></button>
                <button type="button" class="btn" data-action="usage" aria-label="Ghi xuất dùng" title="Ghi xuất dùng">${icon('usage')}<span class="lbl">Xuất dùng</span></button>
                <button type="button" class="btn" data-action="measure" aria-label="Ghi kết quả đo mức" title="Ghi kết quả đo mức">${icon('measure')}<span class="lbl">Đo mức</span></button>
                <button type="button" class="btn" data-action="adjust" aria-label="Ghi điều chỉnh tồn bồn" title="Ghi điều chỉnh tồn bồn">${icon('adjust')}<span class="lbl">Điều chỉnh</span></button>
              </div>
              <button type="button" class="btn btn-ghost btn-icon" data-action="theme" data-slot="theme-btn" aria-label="Chuyển giao diện sáng">${icon('sun')}</button>
            </div>
          </header>
          <div class="conn-slot" data-slot="conn"></div>
          <main id="view" class="view" tabindex="-1"><div class="loading">Đang khởi động…</div></main>
          <footer class="app-foot"><p>${COPYRIGHT}</p></footer>
        </div>
      </div>`;
  }

  /* ---------------- Giao diện sáng/tối (mặc định sáng; lưu riêng trên từng máy khi người dùng tự chọn) ---------------- */
  function savedTheme() {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  }
  /** save = true khi người dùng tự đổi (nút trên thanh trên hoặc trang Cài đặt). */
  function applyTheme(theme, save) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
    if (save) { try { localStorage.setItem(THEME_KEY, t); } catch { /* bỏ qua */ } }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#121416' : '#ffffff');
    const b = document.querySelector('[data-slot="theme-btn"]');
    if (b) {
      b.innerHTML = String(icon(t === 'dark' ? 'sun' : 'moon'));
      b.setAttribute('aria-label', t === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối');
      b.title = b.getAttribute('aria-label');
    }
  }

  /* ---------------- Dọn dữ liệu của các phiên bản trước trên trình duyệt ---------------- */
  /** Bản cũ lưu dữ liệu trong trình duyệt (localStorage/IndexedDB) và phiên Supabase: nay mọi thứ nằm trên máy chủ. */
  function purgeLegacy() {
    try {
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        // kovanano.ui-theme: lựa chọn sáng/tối của bản cũ (luôn tự ghi "tối") — bản này mặc định giao diện sáng
        // kovanano.lastBackupAt: ngày tải file sao lưu trên máy này — nay máy chủ tự sao lưu mỗi ngày
        // kovanano.operator.*: tên người thực hiện gõ lần trước — phiếu không còn ô này
        if (k === 'kovaNano_tanks' || k === 'kovaNano_history' || k === 'kovanano.ui-theme' || k === 'kovanano.lastBackupAt' || /^kovanano\.(v3|operator)\./.test(k) || /^kovanano-auth/.test(k)) drop.push(k);
      }
      drop.forEach((k) => localStorage.removeItem(k));
    } catch { /* trình duyệt chặn localStorage */ }
    try { if (window.indexedDB) indexedDB.deleteDatabase('kovanano-tms'); } catch { /* bỏ qua */ }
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

  /** Đã đăng nhập và tải xong dữ liệu từ máy chủ. */
  const ready = () => KN.api.state.phase === 'online' && KN.store.connected;
  const AUTH = new Set(['login', 'password']);

  function unmountPage() {
    if (cur && cur.page.unmount) { try { cur.page.unmount(cur.el); } catch (e) { console.error(e); } }
    cur = null;
  }

  /* ---------------- Màn hình đăng nhập / đổi mật khẩu tạm ---------------- */
  function authBrand() {
    return html`<div class="auth-brand"><img class="auth-logo" src="assets/kova-logo.svg" alt="KOVA" width="160" height="84"><div class="auth-name">${KN.ui.BRAND}</div><div class="auth-sub">Quản lý bồn nguyên liệu</div></div>`;
  }
  function loginView(cs) {
    return html`
      <section class="card auth-card" aria-labelledby="auth-title">
        ${authBrand()}
        <h2 id="auth-title">Đăng nhập</h2>
        ${cs.notice ? html`<div class="callout tone-info" role="status">${icon('info')}<div>${cs.notice}</div></div>` : ''}
        <form data-auth="login" novalidate>
          <div class="field"><label for="auth-user">Tên đăng nhập</label>
            <input id="auth-user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="60" required value="${KN.api.lastUser()}"></div>
          <div class="field"><label for="auth-pass">Mật khẩu</label>
            <input id="auth-pass" name="password" type="password" autocomplete="current-password" maxlength="200" required></div>
          <div class="field-error" data-slot="auth-error" role="alert"></div>
          <button type="submit" class="btn btn-primary btn-block">${icon('logIn')}<span>Đăng nhập</span></button>
        </form>
        <p class="muted small">Quên mật khẩu? Báo người quản lý hệ thống để đặt lại.</p>
      </section>`;
  }

  function passwordView(cs) {
    const u = cs.user || {};
    return html`
      <section class="card auth-card" aria-labelledby="auth-title">
        ${authBrand()}
        <h2 id="auth-title">Đặt mật khẩu mới</h2>
        <p>Xin chào <strong>${u.full_name || u.username || ''}</strong>. Tài khoản đang dùng mật khẩu tạm — hãy đặt mật khẩu mới để vào hệ thống.</p>
        <form data-auth="password" novalidate>
          <input type="text" name="username" value="${u.username || ''}" autocomplete="username" hidden>
          <div class="field"><label for="auth-cur">Mật khẩu tạm (đang dùng)</label>
            <input id="auth-cur" name="current" type="password" autocomplete="current-password" maxlength="200" required></div>
          <div class="field"><label for="auth-new">Mật khẩu mới</label>
            <input id="auth-new" name="next" type="password" autocomplete="new-password" maxlength="200" required aria-describedby="auth-new-help">
            <div class="help" id="auth-new-help">Ít nhất ${KN.config.minPassword} ký tự, không trùng tên đăng nhập.</div></div>
          <div class="field"><label for="auth-again">Nhập lại mật khẩu mới</label>
            <input id="auth-again" name="again" type="password" autocomplete="new-password" maxlength="200" required></div>
          <div class="field-error" data-slot="auth-error" role="alert"></div>
          <button type="submit" class="btn btn-primary btn-block">${icon('lock')}<span>Lưu mật khẩu và vào hệ thống</span></button>
        </form>
        <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-action="logout">${icon('logOut')}Đăng xuất</button></div>
      </section>`;
  }

  function newPasswordProblem(next, again, username) {
    if (next.length < KN.config.minPassword) return `Mật khẩu mới cần ít nhất ${KN.config.minPassword} ký tự.`;
    if (!next.trim()) return 'Mật khẩu không được chỉ có khoảng trắng.';
    if (username && next.toLowerCase() === String(username).toLowerCase()) return 'Mật khẩu không được trùng tên đăng nhập.';
    if (new TextEncoder().encode(next).length > 72) return 'Mật khẩu quá dài (tối đa 72 byte).';
    if (next !== again) return 'Hai lần nhập mật khẩu mới chưa khớp.';
    return '';
  }
  KN.passwordProblem = newPasswordProblem;

  async function onAuthSubmit(e) {
    const form = e.target.closest('form[data-auth]');
    if (!form) return;
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    if (btn.disabled) return;
    const errEl = form.querySelector('[data-slot="auth-error"]');
    const showError = (msg, field) => {
      errEl.textContent = msg || '';
      form.querySelectorAll('input').forEach((i) => i.removeAttribute('aria-invalid'));
      if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
    };
    const f = form.elements;
    if (form.dataset.auth === 'login') {
      const username = f.username.value.trim().toLowerCase();
      if (!username) return showError('Nhập tên đăng nhập.', f.username);
      if (!f.password.value) return showError('Nhập mật khẩu.', f.password);
      showError('');
      btn.disabled = true;
      btn.classList.add('is-busy');
      btn.setAttribute('aria-label', 'Đang kết nối…');
      try {
        await KN.api.login(username, f.password.value);
      } catch (err) {
        if (form.isConnected) {
          if (err.status === 401) f.password.value = '';
          showError(err.message, err.status === 401 ? f.password : null);
        }
      } finally {
        btn.disabled = false;
        btn.classList.remove('is-busy');
        btn.removeAttribute('aria-label');
      }
    } else {
      const problem = newPasswordProblem(f.next.value, f.again.value, KN.api.state.user && KN.api.state.user.username);
      if (!f.current.value) return showError('Nhập mật khẩu tạm đang dùng.', f.current);
      if (problem) return showError(problem, problem.includes('khớp') ? f.again : f.next);
      showError('');
      btn.disabled = true;
      btn.classList.add('is-busy');
      try {
        await KN.api.changePassword(f.current.value, f.next.value);
        toast('good', 'Đã đặt mật khẩu mới.');
      } catch (err) {
        if (form.isConnected) showError(err.message, /hiện tại|tạm/.test(err.message) ? f.current : f.next);
      } finally {
        btn.disabled = false;
        btn.classList.remove('is-busy');
      }
    }
  }

  /* ---------------- Đang tải / mất kết nối ---------------- */
  function busyView(cs) {
    const text = { init: 'Đang khởi động…', connecting: 'Đang kết nối máy chủ…', loading: 'Đang tải dữ liệu…' }[cs.phase] || 'Đang tải…';
    return html`<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span><div>${text}</div></div>`;
  }

  function errorView(cs) {
    return html`
      <section class="card state-card" role="alert">
        <span class="state-ic tone-critical">${icon(cs.errorKind === 'server' ? 'alert' : 'cloudOff')}</span>
        <h2>Chưa kết nối được máy chủ dữ liệu</h2>
        <p>${cs.error || 'Lỗi không xác định.'}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-action="sync-retry">${icon('refresh')}Thử lại</button>
          <button type="button" class="btn btn-ghost" data-action="logout">${icon('logOut')}Đăng xuất</button>
        </div>
        <p class="muted small">Trang tự thử lại sau ít giây và khi có mạng trở lại. Dữ liệu chỉ nằm trên máy chủ: khi chưa kết nối thì chưa xem và chưa ghi được.</p>
      </section>`;
  }

  /** Vẽ màn hình theo trạng thái kết nối (đăng nhập, chờ, lỗi) thay cho trang. */
  function drawState(cs) {
    unmountPage();
    setKiosk(false);
    closeNav();
    const titles = { login: 'Đăng nhập', password: 'Đặt mật khẩu mới', error: 'Mất kết nối' };
    titleEl.textContent = titles[cs.phase] || KN.ui.BRAND;
    document.title = `${titles[cs.phase] ? titles[cs.phase] + ' · ' : ''}${KN.ui.BRAND} — Quản lý bồn nguyên liệu`;
    const view = cs.phase === 'login' ? loginView(cs) : cs.phase === 'password' ? passwordView(cs) : cs.phase === 'error' ? errorView(cs) : busyView(cs);
    viewEl.innerHTML = String(view);
    const first = viewEl.querySelector('form[data-auth] input:not([hidden])');
    if (first) {
      const user = viewEl.querySelector('#auth-user');
      (user && user.value ? viewEl.querySelector('#auth-pass') : first).focus();
    }
  }

  function render(opts = {}) {
    if (!ready()) { drawState(KN.api.state); return; }
    const route = parseRoute();
    const page = KN.pages[route.name] || NOT_FOUND;
    if (route.name !== 'monitor') setKiosk(false);
    const el = document.createElement('div');
    el.className = 'page page-' + route.name;
    const keepScroll = opts.keepScroll ? window.scrollY : null;
    unmountPage();
    try {
      el.innerHTML = page.render(route.param, route.query);
      viewEl.replaceChildren(el);
      cur = { route, page, el };
      if (page.mount) page.mount(el, route.param, route.query);
    } catch (e) {
      console.error(e);
      viewEl.innerHTML = html`<section class="card"><div class="callout tone-critical">${icon('octagon')}<div><strong>Lỗi hiển thị trang.</strong> ${e.message}</div></div></section>`;
    }
    const title = page.title || KN.ui.BRAND;
    titleEl.textContent = title;
    const docTitle = page.titleFor ? page.titleFor(route.param) : title;
    const plant = KN.ui.plantName();
    document.title = `${docTitle} · ${plant}${plant === KN.ui.BRAND ? ' — Quản lý bồn nguyên liệu' : ` — ${KN.ui.BRAND}`}`;
    const navKey = NAV_OF[route.name] || route.name;
    appEl.querySelectorAll('[data-nav]').forEach((a) => {
      if (a.dataset.nav === navKey) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    closeNav();
    if (keepScroll != null) window.scrollTo(0, keepScroll);
    else {
      if (!opts.initial) {
        window.scrollTo(0, 0);
        titleEl.focus({ preventScroll: true });
      }
      // Vừa chuyển tới trang (không phải vẽ lại vì dữ liệu đổi): trang tự cuộn tới phần cần xem nếu có
      if (cur && cur.el === el && page.arrive) page.arrive(el, route.param);
    }
  }

  /* Gom nhiều thay đổi dữ liệu trong cùng một nhịp → cập nhật trang 1 lần */
  let pending = [];
  let scheduled = false;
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
        || e.type === 'settings');
      const remoteOnly = evts.every((e) => e.type === 'remote');
      if (remoteOnly && STATIC_PAGES.has(cur.route.name)) {
        // Trang tĩnh (Hướng dẫn) không vẽ lại cả trang khi máy khác đổi dữ liệu; phần lấy số liệu (bảng kích thước bồn) thì cập nhật riêng
        if (cur.page.update) { try { cur.page.update(cur.el, evts[evts.length - 1]); } catch (e) { console.error(e); } }
        return;
      }
      if (!full && cur.page.update) {
        try { cur.page.update(cur.el, evts[evts.length - 1]); } catch (e) { console.error(e); redraw(); }
      } else {
        redraw();
      }
    });
  }
  /** Vẽ lại trang đang mở vì số liệu đổi: giữ nguyên chỗ cuộn và con trỏ bàn phím. */
  function redraw() {
    KN.ui.keepFocus(viewEl, () => render({ keepScroll: true }));
  }

  /* ---------------- Phần chung: tên nhà máy, số bồn cần chú ý, người dùng, trạng thái kết nối ---------------- */
  function connBanner(cs) {
    if (cs.phase !== 'online' || cs.live !== 'down' || !downTimer || downTimer.at > Date.now() - 6000) return '';
    return html`<div class="banner tone-warning" role="status">${icon('cloudOff')}<div><strong>Kênh cập nhật tức thì bị gián đoạn.</strong> Trang đang tự kết nối lại và kiểm tra số liệu mới.</div><button type="button" class="btn btn-sm" data-action="sync-refresh">${icon('refresh')}Tải lại số liệu</button></div>`;
  }

  function refreshSync() {
    if (!appEl) return;
    const cs = KN.api.state;
    const pill = appEl.querySelector('[data-slot="sync"]');
    if (pill) {
      let cls = 'is-saving', ic = 'cloud', text = 'Đang kết nối…', title = 'Đang kết nối máy chủ dữ liệu.';
      if (cs.phase === 'online') {
        if (cs.saving) { ic = 'cloudUp'; text = 'Đang lưu…'; title = 'Đang ghi thay đổi lên máy chủ.'; }
        else if (cs.live === 'live') { cls = 'is-live'; text = 'Trực tuyến'; title = 'Đã kết nối máy chủ — thay đổi từ máy khác hiện ngay.'; }
        else if (cs.live === 'down') { cls = 'is-down'; ic = 'cloudOff'; text = 'Mất kết nối'; title = 'Mất kênh cập nhật tức thì — số liệu có thể chưa mới nhất. Đang tự kết nối lại.'; }
        else { cls = 'is-down'; title = 'Đang mở kênh cập nhật tức thì.'; }
      } else if (cs.phase === 'error') {
        cls = 'is-down'; ic = 'cloudOff'; text = 'Mất kết nối'; title = cs.error || 'Chưa kết nối được máy chủ dữ liệu.';
      }
      pill.className = 'sync-pill ' + cls;
      pill.innerHTML = String(html`<span class="sync-dot" aria-hidden="true"></span>${icon(ic)}<span class="lbl">${text}</span>`);
      pill.title = title;
      pill.setAttribute('aria-label', `${text}. ${title}`);
    }
    const conn = appEl.querySelector('[data-slot="conn"]');
    if (conn) conn.innerHTML = String(connBanner(cs));
    // Chưa có dữ liệu (đang tải / mất kết nối) → ẩn nút ghi nhanh
    appEl.querySelectorAll('.tb-quick, .tb-sep').forEach((el) => { el.hidden = !ready(); });
  }

  function refreshUser() {
    const cs = KN.api.state;
    const u = cs.user;
    const root = document.documentElement;
    if (u && !AUTH.has(cs.phase)) root.dataset.role = u.role;
    else delete root.dataset.role;
    appEl.classList.toggle('is-auth', AUTH.has(cs.phase));
    root.classList.toggle('is-auth', AUTH.has(cs.phase)); // màn hình đăng nhập: không chừa chỗ thanh cuộn (nền sơn tràn sát mép)
    // Ô người đăng nhập (tên hiển thị, tên đăng nhập, nút đăng xuất): góc trái thanh trên cùng và đầu menu trên điện thoại.
    // Tài khoản quản trị dùng chung (tên hiển thị "CR") không ghi thêm chữ "Quản trị viên"; tài khoản khác kèm vai trò.
    const sub = u ? (u.role === 'admin' ? u.username : `${ROLE_LABEL[u.role] || u.role} · ${u.username}`) : '';
    const who = u ? `${u.full_name || u.username} · ${sub}` : '';
    const card = u ? String(html`
      <span class="u-av" aria-hidden="true" title="${who}">${icon('user')}</span>
      <span class="u-text" title="${who}"><strong>${u.full_name || u.username}</strong><span>${sub}</span></span>
      <button type="button" class="btn btn-ghost btn-icon u-out" data-action="logout" aria-label="Đăng xuất" title="Đăng xuất">${icon('logOut')}</button>`) : '';
    appEl.querySelectorAll('[data-slot="user"]').forEach((el) => {
      if (el.knCard !== card) { el.innerHTML = card; el.knCard = card; }
      el.hidden = !card;
    });
  }

  function refreshChrome() {
    if (!appEl) return;
    const st = KN.store;
    const now = Date.now();
    let attn = 0, crit = 0;
    for (const t of ready() ? st.tanksSorted() : []) {
      const m = st.metrics(t.id, now);
      if (!m) continue;
      if (window.KNCalc.ATTENTION.includes(m.status)) attn++;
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
    refreshUser();
    refreshSync();
  }

  /* ---------------- Trạng thái kết nối ---------------- */
  function onApi(cs) {
    if (!appEl) return;
    // Kênh cập nhật tức thì mất quá 6 giây mới báo (tránh nháy khi máy chủ chủ động kết nối lại)
    if (cs.live === 'down' && !downTimer) downTimer = { at: Date.now(), t: setTimeout(refreshSync, 6200) };
    else if (cs.live !== 'down' && downTimer) { clearTimeout(downTimer.t); downTimer = null; }
    const screen = cs.phase === 'online' ? (KN.store.connected ? 'online' : 'loading') : cs.phase;
    if (screen !== shown) {
      if (screen === 'login' && shown) {
        // Phiên kết thúc (đăng xuất / bị khóa / hết hạn): không để lại hộp thoại hay thông báo của người trước
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
        KN.ui.clearToasts();
      }
      shown = screen;
      refreshChrome();
      render({ initial: true });
      return;
    }
    refreshUser();
    refreshSync();
  }

  function tickClock() {
    const el = appEl.querySelector('[data-slot="clock"]');
    const now = Date.now();
    if (el) {
      // Luôn là giờ Việt Nam (UTC+7), kể cả khi máy đặt múi giờ khác
      el.dateTime = new Date(now).toISOString();
      el.textContent = `${['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][window.KNCalc.vnParts(now).wd]}, ${fmt.date(now)} · ${fmt.time(now)}`;
      el.title = 'Giờ Việt Nam (UTC+7)';
    }
    // Sang ngày mới (theo giờ bắt đầu ngày sản xuất) → vẽ lại để "hôm nay" và các kỳ xem được cập nhật
    const day = KN.store.keyOf()(Date.now());
    if (lastDay && day !== lastDay && !document.querySelector('dialog[open]') && ready()) { refreshChrome(); redraw(); }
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
    const data = KN.store.exportData();
    const name = `KovaNano_saoluu_${KN.ui.stamp()}.json`;
    KN.ui.downloadText(name, JSON.stringify(data));
    toast('good', `Đã tải file sao lưu ${name} (${fmt.n(data.tx.length, 0)} giao dịch). Hãy cất file ở nơi an toàn.`);
    if (cur && cur.page.update) { try { cur.page.update(cur.el, { type: 'backup' }); } catch (e) { console.error(e); } }
  }

  async function deleteTx(id) {
    const st = KN.store;
    const same = st.txAll().filter((y) => y.id === id); // phiếu cũ đo cả hai bồn của một mã: hiện thành hai dòng
    const x = same[0];
    if (!x) return;
    const names = same.map((y) => window.KNCalc.tankRef(st.tankOf(y))).join(' và ');
    const r = st.rowIndex().get(x);
    const block = st.checkDelete([id]);
    if (block) {
      toast('critical', `Không thể xóa: ${block} Hãy xóa/sửa các giao dịch xuất phía sau trước, hoặc dùng "Điều chỉnh".`, 7000);
      return;
    }
    const qty = r ? KN.txQty(r) : 0;
    const ok = await confirmBox({
      title: 'Xóa giao dịch?',
      message: html`<p><strong>${KN.ui.txLabel(x.type, x.qtyKg)}</strong> · bồn ${names || '?'} · ${fmt.dt(x.ts)}${same.length > 1 ? '' : ` · ${x.type === 'measure' && r && r.opening ? fmt.kg(qty) : fmt.signed(qty, 'kg')}`}</p>
        ${same.length > 1 ? html`<p>Phiếu này đo cả hai bồn cùng lúc nên kết quả của cả hai bồn sẽ bị xóa.</p>` : ''}
        <p>Tồn của bồn sau thời điểm này sẽ được tính lại trên mọi máy. Xóa nhầm thì quản trị viên vẫn lấy lại được từ nhật ký trên máy chủ (xem trang Tài khoản &amp; máy chủ).</p>`,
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

  /**
   * Nút gạt bật / tắt dùng bồn (bảng Bồn chứa, Màn hình giám sát, trang chi tiết): gạt sang ngay, lưu xong trang tự vẽ lại;
   * không lưu được thì gạt về như cũ.
   */
  async function switchUse(el) {
    if (el.getAttribute('aria-busy') === 'true') return;
    const id = el.dataset.tank;
    const on = el.getAttribute('aria-checked') !== 'true';
    const focused = document.activeElement === el;
    el.setAttribute('aria-busy', 'true');
    el.setAttribute('aria-checked', String(on));
    const ok = await KN.forms.setUse(id, on);
    await new Promise((r) => requestAnimationFrame(() => r())); // trang vẽ lại ở khung hình này
    if (el.isConnected) {
      el.removeAttribute('aria-busy');
      if (!ok) el.setAttribute('aria-checked', String(!on));
    } else if (focused && (!document.activeElement || document.activeElement === document.body)) {
      const again = viewEl.querySelector(`[data-action="tank-use"][data-tank="${CSS.escape(id)}"]`);
      if (again) again.focus({ preventScroll: true });
    }
  }

  function onAction(e) {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const a = el.dataset.action;
    const F = KN.forms;
    if (!ready() && (WRITE_ACTIONS.test(a) || a === 'backup')) return;
    if (WRITE_ACTIONS.test(a) && !KN.api.can.write()) {
      toast('info', 'Tài khoản chỉ xem: không ghi được dữ liệu. Nhờ quản trị viên đổi vai trò nếu cần.');
      return;
    }
    switch (a) {
      case 'refill': case 'usage': case 'measure': case 'adjust':
        F.openTx(a, el.dataset.tank || (cur && cur.route.name === 'tank' ? cur.route.param : ''));
        break;
      case 'tank-new': F.openTank(); break;
      case 'tank-add': F.openTank(el.dataset.tank, { add: true }); break;
      case 'tank-edit': F.openTank(el.dataset.tank); break;
      case 'tank-delete': F.deleteTank(el.dataset.tank); break;
      case 'tank-use': switchUse(el); break;
      case 'tank-pack': F.openPack(el.dataset.tank); break;
      case 'tx-delete': deleteTx(el.dataset.id); break;
      case 'backup': backup(); break;
      case 'theme': applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true); break;
      case 'sync-retry': el.disabled = true; KN.api.retry().finally(() => { el.disabled = false; }); break;
      case 'sync-refresh':
        el.disabled = true;
        KN.store.refresh()
          .then(() => toast('good', 'Đã tải dữ liệu mới nhất từ máy chủ.'))
          .catch((err) => toast('critical', err.message))
          .finally(() => { el.disabled = false; });
        break;
      case 'logout': KN.api.logout(); break;
      case 'nav-toggle': if (appEl.classList.contains('nav-open')) closeNav(); else openNav(); break;
      case 'nav-close': closeNav(); break;
      case 'skip': e.preventDefault(); viewEl.focus(); break;
      default: return;
    }
  }

  /* ---------------- Khởi động ---------------- */
  function start() {
    KN.ui.injectIcons();
    document.body.insertAdjacentHTML('afterbegin', String(shell()));
    appEl = document.getElementById('app');
    viewEl = document.getElementById('view');
    titleEl = document.getElementById('page-title');
    // Dải sơn bóng dọc mép dưới thanh trên (chỉ trang trí; máy không có WebGL2 thì bỏ qua)
    if (KN.paintFx) KN.paintFx.attachBand(appEl.querySelector('.topbar'));
    applyTheme(savedTheme());
    purgeLegacy();

    document.addEventListener('click', onAction);
    document.addEventListener('submit', onAuthSubmit);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && appEl.classList.contains('nav-open')) { closeNav(); appEl.querySelector('[data-action="nav-toggle"]').focus(); } });
    window.addEventListener('unhandledrejection', (e) => {
      console.error(e.reason);
      toast('critical', 'Có lỗi: ' + (e.reason && e.reason.message ? e.reason.message : e.reason));
    });

    KN.store.on(onStoreChange);
    KN.api.on(onApi);
    window.addEventListener('hashchange', () => render());
    document.addEventListener('visibilitychange', () => {
      // Kênh cập nhật tức thì đang chạy thì dữ liệu đã mới; chỉ tải lại khi kênh bị ngắt.
      if (document.hidden || !ready() || KN.api.state.live === 'live') return;
      if (document.querySelector('dialog[open]') || (document.activeElement && document.activeElement.matches('input, select, textarea'))) return;
      KN.store.refresh().catch((error) => toast('warning', error.message));
    });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.documentElement.classList.remove('kiosk'); });

    shown = KN.api.state.phase;
    refreshChrome();
    render({ initial: true });
    KN.api.init();
    tickClock();
    setInterval(tickClock, 30e3);
  }

  KN.app = { applyTheme, backup, render, setKiosk, refreshChrome, ROLE_LABEL };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
