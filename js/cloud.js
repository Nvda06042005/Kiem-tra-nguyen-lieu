/*
 * KovaNano — Kết nối Supabase (PostgreSQL): đăng nhập, vai trò, đọc/ghi các bảng, Realtime.
 *
 * Trạng thái (KN.cloud.state.phase):
 *   init        đang kiểm tra phiên đăng nhập
 *   signed-out  chưa đăng nhập → hiện màn hình đăng nhập
 *   local       người dùng chọn làm việc trên máy này (không đồng bộ)
 *   loading     đang tải dữ liệu chung
 *   pending     đã đăng nhập nhưng chưa được quản trị viên cấp quyền
 *   online      đang làm việc với dữ liệu chung (PostgreSQL), nhận cập nhật tức thì
 *   error       không tải được dữ liệu chung (mạng, cơ sở dữ liệu chưa cài…)
 */
(function () {
  'use strict';
  const KN = window.KN;
  const M = window.KNDbMap;
  const T = M.TABLE;

  const CONFIG = {
    url: 'https://zoiuwdhntcnhzhpmtrld.supabase.co',
    key: 'sb_publishable_7JESTGADmg6OgEgH1nAbqw_6OOOBhSc', // khóa công khai — quyền thật do RLS trên PostgreSQL quyết định
  };
  const MODE_KEY = 'kovanano.mode';
  const MIGRATION = 'supabase/migrations/20261216000000_relational_schema.sql';
  const ROLES = {
    admin: { label: 'Quản trị', desc: 'Toàn quyền: bồn, nguyên liệu, cài đặt, tài khoản' },
    operator: { label: 'Vận hành', desc: 'Ghi nạp, xuất dùng, đo kiểm, điều chỉnh' },
    viewer: { label: 'Chỉ xem', desc: 'Xem số liệu, báo cáo, màn hình giám sát' },
  };

  let sb = null;
  const state = { phase: 'init', user: null, role: null, name: '', realtime: 'off', saving: 0, lastSync: null, error: null, available: false };
  const listeners = new Set();
  const mine = new Set(); // giao dịch do máy này ghi trong phiên (để biết được phép xóa)

  function set(patch) {
    Object.assign(state, patch);
    document.documentElement.dataset.role = KN.store && KN.store.shared ? state.role || 'viewer' : 'local';
    listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } });
  }

  /* ---------------- Lỗi → thông báo tiếng Việt ---------------- */
  function mapError(e) {
    if (e && e.kn) return e;
    const code = (e && e.code) || '';
    const msg = (e && e.message) || String(e || 'Lỗi không xác định');
    let text = msg;
    let kind = '';
    if (['PGRST205', 'PGRST204', 'PGRST202', '42P01', '42703', '42883'].includes(code) || /schema cache/i.test(msg)) {
      // bảng / cột / hàm chưa có: chưa chạy migration (hoặc mới chạy bản cũ)
      kind = 'schema';
      text = `Cơ sở dữ liệu trên Supabase chưa được cài đặt đầy đủ. Mở SQL Editor của dự án và chạy file ${MIGRATION}.`;
    } else if (code === '42501' || /row-level security|permission denied/i.test(msg)) {
      text = /[À-ỹ]/.test(msg) ? msg : 'Tài khoản của bạn không có quyền thực hiện thao tác này.';
    } else if (code === '23505') {
      text = 'Mã này đã có trong dữ liệu chung (có thể máy khác vừa thêm). Hãy tải lại dữ liệu và kiểm tra.';
    } else if (code === '23503') {
      text = 'Bồn hoặc nguyên liệu liên quan không còn trong dữ liệu chung (có thể máy khác vừa xóa). Hãy tải lại dữ liệu.';
    } else if (code === '23514') {
      text = /violates check constraint/i.test(msg) ? 'Dữ liệu không hợp lệ theo ràng buộc của cơ sở dữ liệu (' + msg + ').' : msg;
    } else if (code === 'PGRST301' || code === 'PGRST303' || /JWT|jwt expired/i.test(msg)) {
      kind = 'auth';
      text = 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
    } else if (/Failed to fetch|NetworkError|Load failed|network|fetch failed/i.test(msg)) {
      kind = 'network';
      text = 'Không kết nối được máy chủ dữ liệu. Kiểm tra mạng rồi thử lại.';
    }
    const err = new Error(text);
    err.code = code;
    err.kind = kind;
    err.kn = true;
    return err;
  }
  function authError(e) {
    const code = (e && (e.code || e.error_code)) || '';
    const msg = (e && e.message) || '';
    if (code === 'invalid_credentials' || /Invalid login credentials/i.test(msg)) return new Error('Email hoặc mật khẩu không đúng.');
    if (code === 'email_not_confirmed' || /Email not confirmed/i.test(msg)) return new Error('Email chưa được xác nhận. Mở thư xác nhận đã gửi tới hộp thư này, bấm liên kết rồi đăng nhập lại.');
    if (code === 'user_already_exists' || /already registered/i.test(msg)) return new Error('Email này đã có tài khoản. Hãy đăng nhập.');
    if (code === 'weak_password' || /Password should be/i.test(msg)) return new Error('Mật khẩu quá yếu: cần ít nhất 6 ký tự (nên dùng 8 ký tự trở lên, có chữ và số).');
    if (code === 'signup_disabled' || /Signups not allowed/i.test(msg)) return new Error('Máy chủ đang tắt chức năng tự đăng ký. Nhờ quản trị viên tạo tài khoản cho bạn.');
    if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || /rate limit/i.test(msg)) return new Error('Thao tác quá nhiều lần. Hãy đợi vài phút rồi thử lại.');
    if (code === 'validation_failed' || /invalid format|valid email/i.test(msg)) return new Error('Email không hợp lệ.');
    return mapError(e);
  }
  const check = (r) => {
    if (r.error) throw mapError(r.error);
    return r.data;
  };

  /* ---------------- Đọc / ghi bảng ---------------- */
  /** Đọc toàn bộ bảng theo trang (máy chủ giới hạn số dòng mỗi lần đọc, mặc định 1.000). */
  async function selectAll(table) {
    const res = await sb.from(table).select('*', { count: 'exact' }).order('id').range(0, 999);
    const rows = check(res).slice();
    const total = res.count == null ? rows.length : res.count;
    const size = rows.length || 1000;
    const starts = [];
    for (let from = rows.length; from < total; from += size) starts.push(from);
    for (let i = 0; i < starts.length; i += 4) {
      const pages = await Promise.all(starts.slice(i, i + 4).map((from) => sb.from(table).select('*').order('id').range(from, from + size - 1).then(check)));
      pages.forEach((p) => rows.push(...p));
    }
    return rows;
  }

  async function load() {
    const [materials, tanks, settingsRow, tx] = await Promise.all([
      selectAll(T.materials),
      selectAll(T.tanks),
      sb.from(T.settings).select('data').eq('id', 1).maybeSingle().then(check),
      selectAll(T.tx),
    ]);
    set({ lastSync: Date.now() });
    return {
      settings: (settingsRow && settingsRow.data) || {},
      materials: materials.map(M.rowToMaterial),
      tanks: tanks.map(M.rowToTank),
      tx: tx.map(M.rowToTx),
    };
  }

  const chunks = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

  /** Ghi kế hoạch thay đổi (từ KNDbMap.plan) xuống PostgreSQL theo thứ tự an toàn với khóa ngoại. */
  async function apply(p) {
    let steps = 0;
    set({ saving: state.saving + 1 });
    try {
      const remove = async (table, ids, denied) => {
        for (const part of chunks(ids, 150)) {
          const data = check(await sb.from(table).delete().in('id', part).select('id'));
          if ((data || []).length < part.length) {
            const err = new Error(denied);
            err.kn = true;
            err.code = '42501';
            throw err;
          }
          steps++;
        }
      };
      await remove(T.tx, p.tx.delete, 'Không xóa được giao dịch. Tài khoản vận hành chỉ xóa được giao dịch do chính mình ghi trong 24 giờ; các trường hợp khác cần quản trị viên.');
      await remove(T.tanks, p.tanks.delete, 'Chỉ quản trị viên mới xóa được bồn.');
      await remove(T.materials, p.materials.delete, 'Chỉ quản trị viên mới xóa được nguyên liệu.');
      for (const part of chunks([...p.materials.insert, ...p.materials.update].map(M.materialToRow), 500)) { check(await sb.from(T.materials).upsert(part)); steps++; }
      for (const part of chunks([...p.tanks.insert, ...p.tanks.update].map(M.tankToRow), 500)) { check(await sb.from(T.tanks).upsert(part)); steps++; }
      for (const part of chunks(p.tx.insert.map(M.txToRow), 500)) {
        check(await sb.from(T.tx).insert(part));
        part.forEach((r) => mine.add(r.id));
        steps++;
      }
      for (const part of chunks(p.tx.update.map(M.txToRow), 500)) { check(await sb.from(T.tx).upsert(part)); steps++; }
      if (p.settings) {
        const data = check(await sb.from(T.settings).update({ data: p.settings }).eq('id', 1).select('id'));
        if (!data || !data.length) { const err = new Error('Chỉ quản trị viên mới đổi được thông số dùng chung.'); err.kn = true; throw err; }
        steps++;
      }
      set({ lastSync: Date.now() });
    } catch (e) {
      const err = mapError(e);
      err.partial = steps > 0;
      throw err;
    } finally {
      set({ saving: Math.max(0, state.saving - 1) });
    }
  }

  /** Nhận thay đổi từ máy khác qua Realtime; gom theo nhịp 250 ms. */
  function watch(onEvents, onResync) {
    const queue = [];
    let timer = null;
    let joined = false;
    const flush = () => {
      timer = null;
      const batch = queue.splice(0);
      if (batch.length > 400) onResync();
      else if (batch.length) onEvents(batch);
    };
    const handler = (kind) => (payload) => {
      try {
        if (kind === 'settings') queue.push({ kind, type: 'upsert', data: (payload.new && payload.new.data) || {} });
        else if (payload.eventType === 'DELETE') queue.push({ kind, type: 'delete', id: payload.old && payload.old.id });
        else queue.push({ kind, type: 'upsert', row: M.FROM_ROW[kind](payload.new) });
      } catch (e) { console.error(e); }
      if (!timer) timer = setTimeout(flush, 250);
    };
    const channel = sb.channel('kovanano-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: T.tx }, handler('tx'))
      .on('postgres_changes', { event: '*', schema: 'public', table: T.tanks }, handler('tanks'))
      .on('postgres_changes', { event: '*', schema: 'public', table: T.materials }, handler('materials'))
      .on('postgres_changes', { event: '*', schema: 'public', table: T.settings }, handler('settings'))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          set({ realtime: 'live' });
          if (joined) onResync(); // kết nối lại → tải lại để không sót thay đổi
          joined = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') set({ realtime: 'down' });
        else if (status === 'CLOSED') set({ realtime: 'off' });
      });
    set({ realtime: 'connecting' });
    return () => {
      clearTimeout(timer);
      sb.removeChannel(channel);
      set({ realtime: 'off' });
    };
  }

  const adapter = { load, apply, watch };

  /* ---------------- Đăng nhập & phiên ---------------- */
  function rememberMode(mode) {
    try { if (mode) localStorage.setItem(MODE_KEY, mode); else localStorage.removeItem(MODE_KEY); } catch { /* bỏ qua */ }
  }
  function preferLocal() {
    try { return localStorage.getItem(MODE_KEY) === 'local'; } catch { return false; }
  }
  const nameOf = (user) => (user && ((user.user_metadata && user.user_metadata.display_name) || (user.email || '').split('@')[0])) || '';

  async function enter(session) {
    set({ phase: 'loading', user: session.user, name: nameOf(session.user), error: null, role: null });
    try {
      const me = check(await sb.from('kovanano_members').select('role, display_name').eq('user_id', session.user.id).maybeSingle());
      if (!me) {
        if (KN.store.shared) await KN.store.closeShared();
        set({ phase: 'pending', role: null });
        return;
      }
      set({ role: me.role, name: me.display_name || nameOf(session.user) });
      await KN.store.openShared(adapter);
      rememberMode('cloud');
      set({ phase: 'online' });
    } catch (e) {
      const err = mapError(e);
      set({ phase: 'error', error: err.message, errorKind: err.kind });
    }
  }

  /** Lỗi Supabase gắn vào địa chỉ khi mở liên kết xác nhận email (vd. #error_code=otp_expired). */
  function authLinkError() {
    const p = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    const desc = p.get('error_description');
    if (!desc && !p.get('error')) return null;
    if (p.get('error_code') === 'otp_expired' || /expired|invalid/i.test(desc || '')) {
      return 'Liên kết xác nhận email đã hết hạn hoặc đã được dùng. Hãy đăng nhập; nếu chưa xác nhận được, đăng ký lại cùng email để nhận thư mới.';
    }
    return `Không xác nhận được liên kết trong email (${desc || p.get('error')}).`;
  }
  /** Xóa mã đăng nhập/lỗi khỏi thanh địa chỉ sau khi supabase-js đã đọc. */
  function cleanAuthHash() {
    if (/(^|[#&])(access_token|refresh_token|error_description|error_code)=/.test(location.hash || '')) {
      history.replaceState(null, '', location.pathname + location.search + '#/');
    }
  }

  async function init() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      set({ phase: 'local', available: false });
      return;
    }
    const linkError = authLinkError();
    sb = window.supabase.createClient(CONFIG.url, CONFIG.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'kovanano-auth' },
      realtime: { params: { eventsPerSecond: 20 } },
    });
    set({ available: true });
    sb.auth.onAuthStateChange((event) => {
      // Không gọi Supabase trực tiếp trong callback (khuyến cáo của supabase-js) → đẩy sang lượt sau.
      if (event === 'SIGNED_OUT' && state.phase !== 'signed-out' && state.phase !== 'local') {
        setTimeout(async () => {
          await KN.store.closeShared();
          set({ phase: preferLocal() ? 'local' : 'signed-out', user: null, role: null });
        }, 0);
      }
    });
    let session = null;
    try {
      ({ data: { session } } = await sb.auth.getSession());
    } catch (e) { console.warn(e); }
    cleanAuthHash();
    if (session) await enter(session);
    else if (linkError) set({ phase: 'signed-out', notice: linkError });
    else set({ phase: preferLocal() ? 'local' : 'signed-out' });
  }

  async function signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email: String(email).trim(), password });
    if (error) throw authError(error);
    await enter(data.session);
  }

  async function signUp(email, password, displayName) {
    const redirect = /^https?:/.test(location.protocol) ? location.origin + location.pathname : undefined;
    const { data, error } = await sb.auth.signUp({
      email: String(email).trim(),
      password,
      options: { data: { display_name: String(displayName || '').trim() }, emailRedirectTo: redirect },
    });
    if (error) throw authError(error);
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('Email này đã có tài khoản. Hãy đăng nhập.');
    }
    if (data.session) { await enter(data.session); return { signedIn: true }; }
    return { confirmEmail: true };
  }

  async function signOut() {
    await KN.store.closeShared();
    rememberMode(null);
    set({ phase: 'signed-out', user: null, role: null, error: null });
    const { error } = await sb.auth.signOut({ scope: 'local' });
    if (error) console.warn(error);
  }

  /** Làm việc với dữ liệu trên máy (không đồng bộ). */
  async function useLocal() {
    await KN.store.closeShared();
    rememberMode('local');
    set({ phase: 'local', error: null });
  }

  /** Từ chế độ trên máy → mở màn hình đăng nhập (hoặc vào thẳng nếu còn phiên). */
  async function goOnline() {
    rememberMode(null);
    if (!sb) return;
    const { data: { session } } = await sb.auth.getSession();
    if (session) await enter(session);
    else set({ phase: 'signed-out' });
  }

  async function retry() {
    if (!sb) return;
    const { data: { session } } = await sb.auth.getSession();
    if (session) await enter(session);
    else set({ phase: 'signed-out' });
  }

  async function listUsers() {
    const { data, error } = await sb.rpc('kovanano_list_users');
    if (error) throw mapError(error);
    return data || [];
  }
  async function setRole(userId, role) {
    const { error } = await sb.rpc('kovanano_set_role', { target: userId, new_role: role || null });
    if (error) throw mapError(error);
  }

  /* ---------------- Quyền trên giao diện ---------------- */
  /** perm: 'write' (ghi giao dịch) | 'admin' (bồn, nguyên liệu, cài đặt, nhập/xóa dữ liệu). Trên máy: toàn quyền. */
  function can(perm) {
    if (!KN.store || !KN.store.shared) return true;
    const r = state.role;
    if (perm === 'admin') return r === 'admin';
    if (perm === 'write') return r === 'admin' || r === 'operator';
    return !!r;
  }
  function canDeleteTx(x) {
    if (!KN.store || !KN.store.shared) return true;
    if (state.role === 'admin') return true;
    if (state.role !== 'operator' || !x) return false;
    const me = state.user && state.user.id;
    const own = x.createdBy ? x.createdBy === me : mine.has(x.id);
    const at = x.insertedAt || (mine.has(x.id) ? Date.now() : 0);
    return own && Date.now() - at < 24 * 3600e3;
  }

  KN.cloud = {
    CONFIG, ROLES, MIGRATION, state,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    init, signIn, signUp, signOut, useLocal, goOnline, retry, listUsers, setRole,
    get client() { return sb; },
    adapter, mapError,
  };
  KN.can = can;
  KN.canDeleteTx = canDeleteTx;
})();
