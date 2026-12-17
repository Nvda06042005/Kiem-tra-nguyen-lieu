/*
 * KovaNano — Kết nối máy chủ API: đăng nhập, phiên làm việc, đọc/ghi dữ liệu, kênh cập nhật tức thì.
 *
 * Trang web → API (NestJS trên Render) → PostgreSQL (Supabase). Tài khoản do quản trị viên tạo;
 * token đăng nhập lưu trên máy này (localStorage) tới khi hết hạn hoặc đăng xuất. Mọi thay đổi ghi
 * thẳng vào cơ sở dữ liệu — không có bản lưu tạm trên trình duyệt.
 *
 * state.phase:  init → connecting (kiểm tra phiên) → login | password (phải đổi mật khẩu tạm)
 *               → loading (tải dữ liệu) → online.  error: chưa tới được máy chủ / máy chủ chưa sẵn sàng.
 * state.live:   kênh cập nhật tức thì GET /api/events — off | connecting | live | down.
 * state.waking: đang chờ lâu (máy chủ miễn phí đang khởi động lại sau thời gian nghỉ).
 */
(function () {
  'use strict';
  const KN = window.KN;
  const M = window.KNDbMap;
  const BASE = KN.config.apiBase;
  const SESSION_KEY = 'kovanano.session';
  const LAST_USER_KEY = 'kovanano.lastUser';

  const state = {
    phase: 'init', user: null, live: 'off', saving: 0, lastSync: null,
    error: null, errorKind: '', waking: false, notice: '',
  };
  const listeners = new Set();
  function set(patch) {
    Object.assign(state, patch);
    listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } });
  }

  /* ---------------- Phiên đăng nhập trên máy này ---------------- */
  let token = null;
  function readToken() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      return s && typeof s.token === 'string' && s.token ? s.token : null;
    } catch {
      return null;
    }
  }
  function saveToken(t) {
    token = t;
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token: t })); } catch { /* chế độ riêng tư: chỉ giữ tới khi đóng trang */ }
  }
  function dropToken() {
    token = null;
    try { localStorage.removeItem(SESSION_KEY); } catch { /* bỏ qua */ }
  }
  function lastUser() {
    try { return localStorage.getItem(LAST_USER_KEY) || ''; } catch { return ''; }
  }

  /* ---------------- Gọi API ---------------- */
  class ApiError extends Error {
    constructor(message, status = 0, code = '', kind = '') {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.kind = kind; // network | timeout | gateway | server | request
    }
  }
  const NETWORK = 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
  const OFFLINE = 'Máy tính đang mất mạng — kiểm tra kết nối Internet rồi thử lại.';
  const NO_API = 'Máy chủ API chưa chạy hoặc chưa cho phép trang này kết nối (chưa tạo dịch vụ trên Render, đang triển khai, hoặc địa chỉ trang chưa có trong CORS_ORIGINS). Thử lại sau ít phút.';
  const TIMEOUT = 'Máy chủ không phản hồi kịp. Có thể máy chủ đang khởi động lại sau thời gian nghỉ — thử lại sau ít phút.';
  const GATEWAY = 'Máy chủ đang khởi động hoặc đang cập nhật phiên bản mới. Thử lại sau ít phút.';

  function statusMessage(status) {
    if (status === 401) return 'Phiên đăng nhập đã hết hạn — đăng nhập lại.';
    if (status === 403) return 'Tài khoản không có quyền làm thao tác này.';
    if (status === 404) return 'Máy chủ không có chức năng này (máy chủ chưa cập nhật bản mới?).';
    if (status === 413) return 'Dữ liệu gửi lên quá lớn.';
    if (status === 429) return 'Thử quá nhiều lần. Đợi ít phút rồi thử lại.';
    if (status >= 500) return GATEWAY;
    return `Máy chủ báo lỗi (${status}).`;
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /**
   * Gọi API thất bại ở tầng mạng: phân biệt mất mạng với "có máy trả lời nhưng không phải API" — ví dụ Render chưa có
   * dịch vụ (trang 404 không kèm CORS). Yêu cầu no-cors vẫn thành công khi máy chủ trả lời bất kỳ điều gì.
   */
  async function networkMessage() {
    if (navigator.onLine === false) return OFFLINE;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      await fetch(BASE + '/api/health', { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
      return NO_API;
    } catch {
      return NETWORK;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Gọi API, trả về JSON. opts: { timeout (ms), retries (thử lại khi mất mạng hoặc cổng Render trả trang lỗi), auth }.
   * 401 → hết phiên (về màn hình đăng nhập); 403 password_change_required → màn hình đổi mật khẩu.
   */
  async function request(method, path, body, opts = {}) {
    const timeout = opts.timeout || 30000;
    const retries = opts.retries || 0;
    for (let attempt = 0; ; attempt++) {
      const used = opts.auth === false ? null : token;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      let res, text;
      try {
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (used) headers.Authorization = 'Bearer ' + used;
        res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: ctrl.signal });
        text = await res.text();
      } catch {
        const timedOut = ctrl.signal.aborted;
        clearTimeout(timer);
        if (attempt < retries && !timedOut) { await sleep(1500 * (attempt + 1)); continue; }
        throw new ApiError(timedOut ? TIMEOUT : await networkMessage(), 0, '', timedOut ? 'timeout' : 'network');
      }
      clearTimeout(timer);
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      if (res.ok) return data;
      // Lỗi từ cổng của Render (trang HTML, không phải JSON) khi dịch vụ đang khởi động/cập nhật → thử lại
      const fromProxy = !data || typeof data !== 'object';
      if (fromProxy && [502, 503, 504].includes(res.status) && attempt < retries) { await sleep(3000 * (attempt + 1)); continue; }
      const detail = !fromProxy && typeof data.detail === 'string' && data.detail ? data.detail : statusMessage(res.status);
      const code = (!fromProxy && typeof data.code === 'string' && data.code) || '';
      const err = new ApiError(detail, res.status, code, fromProxy ? 'gateway' : res.status >= 500 ? 'server' : 'request');
      if (res.status === 401 && used) expire(detail, used);
      else if (res.status === 403 && code === 'password_change_required') needPassword();
      throw err;
    }
  }

  /* ---------------- Vòng đời kết nối ---------------- */
  let gen = 0; // tăng mỗi khi đổi phiên → bỏ qua kết quả của lần kết nối cũ
  let retryTimer = null;
  let retryDelay = 0;
  let byeReason = '';

  function stopRetry() {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  /** Chờ quá 4 giây → báo "máy chủ đang khởi động" (bản miễn phí của Render nghỉ sau 15 phút không dùng). */
  function waitingHint(my) {
    const t = setTimeout(() => { if (my === gen) set({ waking: true }); }, 4000);
    return () => {
      clearTimeout(t);
      if (my === gen && state.waking) set({ waking: false });
    };
  }

  function endSession(notice) {
    gen++;
    stopRetry();
    dropToken();
    KN.store.close();
    set({ phase: 'login', user: null, live: 'off', notice: notice || '', error: null, errorKind: '', waking: false });
  }

  function expire(message, used) {
    if (!token || used !== token) return; // token cũ (đã đăng nhập lại) → bỏ qua
    const reason = byeReason;
    byeReason = '';
    if (reason) endSession(`${reason} ${/khóa|xóa/.test(reason) ? 'Liên hệ quản trị viên nếu cần dùng tiếp.' : 'Đăng nhập lại để tiếp tục.'}`);
    else endSession(message || 'Phiên đăng nhập đã hết hạn — đăng nhập lại.');
  }

  function needPassword() {
    if (state.phase === 'password') return;
    gen++;
    stopRetry();
    KN.store.close();
    set({ phase: 'password', live: 'off', user: state.user ? { ...state.user, must_change_password: true } : state.user });
  }

  function fail(error) {
    // 401 / phải đổi mật khẩu: đã chuyển màn hình trong request()
    if (error && (error.status === 401 || (error.status === 403 && error.code === 'password_change_required'))) return;
    console.warn('Không kết nối được máy chủ:', error && error.message);
    KN.store.close();
    set({ phase: 'error', live: 'off', error: (error && error.message) || String(error), errorKind: (error && error.kind) || '' });
    stopRetry();
    retryDelay = Math.min(60000, retryDelay ? retryDelay * 2 : 5000);
    retryTimer = setTimeout(() => { if (state.phase === 'error') connect(); }, retryDelay);
  }

  async function openData(my) {
    set({ phase: 'loading' });
    await KN.store.open(adapter);
    if (my !== gen) return;
    retryDelay = 0;
    set({ phase: 'online', error: null, errorKind: '', notice: '' });
  }

  /** Kiểm tra phiên đã lưu trên máy rồi tải dữ liệu. Gọi khi mở trang, bấm "Thử lại", có mạng trở lại. */
  async function connect() {
    stopRetry();
    const my = ++gen;
    token = readToken();
    if (!token) {
      KN.store.close();
      set({ phase: 'login', user: null, live: 'off' });
      return;
    }
    set({ phase: 'connecting', error: null, errorKind: '' });
    const done = waitingHint(my);
    try {
      const me = await request('GET', '/api/auth/me', undefined, { timeout: 90000, retries: 3 });
      if (my !== gen) return;
      set({ user: me.user });
      if (me.user.must_change_password) { set({ phase: 'password' }); return; }
      await openData(my);
    } catch (e) {
      if (my === gen) fail(e);
    } finally {
      done();
    }
  }

  async function login(username, password) {
    stopRetry();
    const my = ++gen;
    const done = waitingHint(my);
    try {
      const r = await request('POST', '/api/auth/login', { username, password }, { auth: false, timeout: 90000, retries: 2 });
      if (my !== gen) return;
      saveToken(r.token);
      try { localStorage.setItem(LAST_USER_KEY, r.user.username); } catch { /* bỏ qua */ }
      set({ user: r.user, notice: '' });
      if (r.user.must_change_password) { set({ phase: 'password' }); return; }
      await openData(my).catch((e) => { if (my === gen) fail(e); });
    } finally {
      done();
    }
  }

  /** Đổi mật khẩu của chính mình (cả lần bắt buộc đổi mật khẩu tạm). Máy chủ cấp token mới. */
  async function changePassword(current, next) {
    const r = await request('POST', '/api/auth/change-password', { current_password: current, new_password: next });
    saveToken(r.token);
    set({ user: r.user });
    if (state.phase === 'password') {
      const my = ++gen;
      await openData(my).catch((e) => { if (my === gen) fail(e); });
    }
    return r.user;
  }

  function logout() {
    endSession('');
  }

  async function logoutAll() {
    await request('POST', '/api/auth/logout-all');
    endSession('Đã đăng xuất trên mọi thiết bị.');
  }

  async function updateProfile(fullName) {
    const r = await request('PATCH', '/api/auth/me', { full_name: fullName });
    set({ user: r.user });
    return r.user;
  }

  const users = {
    list: () => request('GET', '/api/users').then((r) => r.users),
    create: (input) => request('POST', '/api/users', input).then((r) => r.user),
    update: (id, patch) => request('PATCH', '/api/users/' + encodeURIComponent(id), patch).then((r) => r.user),
    resetPassword: (id, password, mustChange = true) =>
      request('POST', `/api/users/${encodeURIComponent(id)}/password`, { password, must_change_password: mustChange }).then((r) => r.user),
    remove: (id) => request('DELETE', '/api/users/' + encodeURIComponent(id)),
  };

  /** Tình trạng máy chủ (không cần đăng nhập). */
  const health = () => request('GET', '/api/health', undefined, { auth: false, timeout: 20000 });

  /* ---------------- Dữ liệu cho KN.store ---------------- */
  /**
   * Kênh cập nhật tức thì (Server-Sent Events qua fetch để gửi kèm token).
   * hello {version} → khác phiên bản đang có thì tải lại; change → áp dụng; resync → tải lại toàn bộ;
   * bye {reason} → máy chủ đóng kênh (khóa tài khoản, đổi mật khẩu…): kết nối lại, token không còn hiệu lực thì về đăng nhập.
   */
  function watch(onChange, onResync, currentVersion) {
    let stopped = false;
    let ctrl = null;
    let timer = null;
    let watchdog = null;
    let failures = 0;

    const kick = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => { if (ctrl) ctrl.abort(); }, 60000); // máy chủ gửi nhịp ping 20 giây/lần
    };

    function handle(block) {
      let event = 'message';
      let data = '';
      for (const line of block.split(/\r?\n/)) {
        if (!line || line[0] === ':') continue;
        const c = line.indexOf(':');
        const field = c < 0 ? line : line.slice(0, c);
        let value = c < 0 ? '' : line.slice(c + 1);
        if (value[0] === ' ') value = value.slice(1);
        if (field === 'event') event = value;
        else if (field === 'data') data += (data ? '\n' : '') + value;
      }
      if (!data) return;
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      if (event === 'hello') {
        failures = 0;
        byeReason = '';
        set({ live: 'live' });
        if (msg.version !== currentVersion()) onResync();
      } else if (event === 'change') {
        set({ lastSync: Date.now() });
        onChange({ version: msg.version, by: msg.by || null, rows: M.fromRows(msg.rows), deleted: msg.deleted || {}, settings: msg.settings || null });
      } else if (event === 'resync') {
        onResync();
      } else if (event === 'bye') {
        byeReason = typeof msg.reason === 'string' ? msg.reason : '';
      }
    }

    async function run() {
      if (stopped) return;
      const used = token;
      ctrl = new AbortController();
      if (state.live !== 'connecting') set({ live: 'connecting' });
      try {
        const res = await fetch(BASE + '/api/events', { headers: { Accept: 'text/event-stream', Authorization: 'Bearer ' + used }, cache: 'no-store', signal: ctrl.signal });
        if (res.status === 401) {
          let detail = '';
          try { detail = (await res.json()).detail; } catch { /* bỏ qua */ }
          expire(detail, used);
          if (used === token || stopped) return; // hết phiên thật → đã về màn hình đăng nhập
          throw new Error('token đã đổi'); // vừa đăng nhập lại / đổi mật khẩu → kết nối lại bằng token mới
        }
        if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        kick();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          kick();
          buf += decoder.decode(value, { stream: true });
          let m;
          while ((m = /\r?\n\r?\n/.exec(buf))) {
            const block = buf.slice(0, m.index);
            buf = buf.slice(m.index + m[0].length);
            handle(block);
          }
        }
      } catch {
        /* mất mạng, máy chủ khởi động lại, hết thời gian chờ → kết nối lại bên dưới */
      } finally {
        clearTimeout(watchdog);
      }
      if (stopped) return;
      // Máy chủ chủ động đóng kênh (bye) → kết nối lại ngay; lỗi → chờ tăng dần (tối đa 30 giây)
      const delay = byeReason ? 300 : Math.min(30000, 1000 * 2 ** Math.min(failures, 5));
      failures += 1;
      set({ live: 'down' });
      timer = setTimeout(run, delay);
    }

    run();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(watchdog);
      if (ctrl) ctrl.abort();
      if (state.live !== 'off') set({ live: 'off' });
    };
  }

  const adapter = {
    async load() {
      const d = await request('GET', '/api/data', undefined, { timeout: 90000, retries: 2 });
      set({ lastSync: Date.now() });
      return { version: d.version, settings: d.settings || {}, ...M.fromRows(d) };
    },
    async apply(plan) {
      set({ saving: state.saving + 1 });
      try {
        const r = await request('POST', '/api/data/apply', M.planRows(plan), { timeout: 120000 });
        set({ lastSync: Date.now() });
        return { version: r.version, by: r.by || null, rows: M.fromRows(r.rows), deleted: r.deleted || {}, settings: r.settings || null };
      } finally {
        set({ saving: Math.max(0, state.saving - 1) });
      }
    },
    watch,
  };

  /* ---------------- Khởi động ---------------- */
  function init() {
    // Đăng nhập / đăng xuất ở tab khác của cùng trình duyệt → làm theo
    window.addEventListener('storage', (e) => {
      if (e.key !== SESSION_KEY) return;
      const next = readToken();
      if (next === token) return;
      if (!next) endSession('Đã đăng xuất ở một tab khác.');
      else connect();
    });
    window.addEventListener('online', () => { if (state.phase === 'error') connect(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.phase === 'error' && retryDelay > 5000) connect();
    });
    return connect();
  }

  const can = {
    write: () => Boolean(state.user && state.user.role !== 'viewer'),
    admin: () => Boolean(state.user && state.user.role === 'admin'),
  };

  KN.api = {
    BASE, state, ApiError, can,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    init, retry: connect, login, logout, logoutAll, changePassword, updateProfile, lastUser,
    users, health, request, adapter,
  };
})();
