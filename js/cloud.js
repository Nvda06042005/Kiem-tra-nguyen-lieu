/*
 * KovaNano — Kết nối Supabase (PostgreSQL): đọc/ghi các bảng dùng chung và nhận thay đổi tức thì (Realtime).
 * PostgreSQL giới hạn quyền đọc/ghi theo tài khoản thành viên. Các thay đổi được ghi vào
 * kovanano_audit để có thể quay dữ liệu về thời điểm trước
 * (select public.kovanano_rollback_to(…) trong SQL Editor).
 *
 * Trạng thái (KN.cloud.state.phase):
 *   init      đang khởi động
 *   loading   đang tải dữ liệu chung
 *   online    đang làm việc với dữ liệu chung (PostgreSQL), nhận cập nhật tức thì
 *   local     dùng dữ liệu riêng trên máy này — state.fallback cho biết vì sao:
 *               'auth' chưa đăng nhập, 'access' tài khoản chưa có trong kovanano_members,
 *               'schema' máy chủ chưa cài bảng (chưa chạy file SQL), 'nolib' không tải được supabase-js,
 *               'user' người dùng chọn tạm làm việc trên máy khi mất kết nối
 *   error     không kết nối được máy chủ (mạng, khóa sai…) → hiện nút Thử lại
 */
(function () {
  'use strict';
  const KN = window.KN;
  const M = window.KNDbMap;
  const T = M.TABLE;

  const CONFIG = {
    url: 'https://zoiuwdhntcnhzhpmtrld.supabase.co',
    key: 'sb_publishable_7JESTGADmg6OgEgH1nAbqw_6OOOBhSc', // khóa công khai — quyền thật do chính sách trên PostgreSQL quyết định
  };
  const MIGRATION = 'supabase/migrations/20261216000000_relational_schema.sql';

  let sb = null;
  let pendingConnection = null;
  let signOutCleanup = null;
  let sessionVersion = 0;
  const state = { phase: 'init', fallback: '', email: '', realtime: 'off', saving: 0, lastSync: null, error: null, errorKind: '', available: false };
  const listeners = new Set();

  function set(patch) {
    Object.assign(state, patch);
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
      // bảng / cột / hàm chưa có: chưa chạy file SQL (hoặc mới chạy bản cũ)
      kind = 'schema';
      text = `Cơ sở dữ liệu trên Supabase chưa được cài đặt. Mở SQL Editor của dự án và chạy file ${MIGRATION}.`;
    } else if (code === '42501' || /row-level security|permission denied/i.test(msg)) {
      kind = 'access';
      text = 'Tài khoản hiện tại chưa có quyền đọc hoặc ghi dữ liệu chung.';
    } else if (/Invalid API key|No API key|apikey/i.test(msg) || code === 'PGRST301' || code === 'PGRST303') {
      kind = 'config';
      text = 'Khóa kết nối Supabase không hợp lệ (đã đổi hoặc bị thu hồi). Cập nhật CONFIG.key trong js/cloud.js bằng khóa “publishable” mới.';
    } else if (code === '23505') {
      text = 'Mã này đã có trong dữ liệu chung (có thể máy khác vừa thêm). Hãy tải lại dữ liệu và kiểm tra.';
    } else if (code === '23503') {
      text = 'Bồn hoặc nguyên liệu liên quan không còn trong dữ liệu chung (có thể máy khác vừa xóa). Hãy tải lại dữ liệu.';
    } else if (code === '23514') {
      text = /violates check constraint/i.test(msg) ? 'Dữ liệu không hợp lệ theo ràng buộc của cơ sở dữ liệu (' + msg + ').' : msg;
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
      // Xóa: dòng đã bị máy khác xóa trước thì coi như xong.
      for (const [table, ids] of [[T.tx, p.tx.delete], [T.tanks, p.tanks.delete], [T.materials, p.materials.delete]]) {
        for (const part of chunks(ids, 150)) { check(await sb.from(table).delete().in('id', part)); steps++; }
      }
      for (const part of chunks([...p.materials.insert, ...p.materials.update].map(M.materialToRow), 500)) { check(await sb.from(T.materials).upsert(part)); steps++; }
      for (const part of chunks([...p.tanks.insert, ...p.tanks.update].map(M.tankToRow), 500)) { check(await sb.from(T.tanks).upsert(part)); steps++; }
      for (const part of chunks(p.tx.insert.map(M.txToRow), 500)) { check(await sb.from(T.tx).insert(part)); steps++; }
      for (const part of chunks(p.tx.update.map(M.txToRow), 500)) { check(await sb.from(T.tx).upsert(part)); steps++; }
      if (p.settings) {
        const data = check(await sb.from(T.settings).update({ data: p.settings }).eq('id', 1).select('id'));
        if (!data || !data.length) throw mapError({ code: 'PGRST205', message: 'kovanano_settings: thiếu dòng id = 1' });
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
          onResync(); // Lấy cả thay đổi phát sinh giữa lúc đọc dữ liệu và lúc kênh kết nối.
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

  /* ---------------- Kết nối ---------------- */
  function showSignedOut() {
    if (!signOutCleanup) {
      sessionVersion++;
      signOutCleanup = KN.store.closeShared().then(() => {
        set({ phase: 'local', fallback: 'auth', email: '', lastSync: null, error: null, errorKind: '' });
      }).finally(() => { signOutCleanup = null; });
    }
    return signOutCleanup;
  }

  async function openConnection() {
    const version = sessionVersion;
    set({ phase: 'loading', error: null, errorKind: '' });
    try {
      const { session } = check(await sb.auth.getSession());
      if (version !== sessionVersion) return;
      if (!session) { await showSignedOut(); return; }
      const user = session.user;
      set({ email: user.email || '' });
      const member = check(await sb.from('kovanano_members').select('user_id').eq('user_id', user.id).maybeSingle());
      if (version !== sessionVersion) return;
      if (!member) {
        await KN.store.closeShared();
        set({ phase: 'local', fallback: 'access', error: 'Tài khoản này chưa được cấp quyền vào kho dữ liệu chung.', errorKind: 'access' });
        return;
      }
      await KN.store.openShared(adapter);
      if (version === sessionVersion) set({ phase: 'online', fallback: '' });
    } catch (e) {
      if (version !== sessionVersion) return;
      const err = mapError(e);
      console.warn('Không mở được dữ liệu chung:', err.message);
      if (err.kind === 'schema' || err.kind === 'access') set({ phase: 'local', fallback: err.kind, error: err.message, errorKind: err.kind });
      else set({ phase: 'error', error: err.message, errorKind: err.kind });
    }
  }

  function connect() {
    if (!sb) return Promise.resolve();
    if (!pendingConnection) pendingConnection = openConnection().finally(() => { pendingConnection = null; });
    return pendingConnection;
  }

  async function signIn(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      if (error.code === 'invalid_credentials') throw new Error('Email hoặc mật khẩu KovaNano chưa đúng.');
      throw mapError(error);
    }
    await connect();
  }

  async function signOut() {
    const { error } = await sb.auth.signOut({ scope: 'local' });
    if (error) throw mapError(error);
    await showSignedOut();
  }

  /**
   * Đã đăng nhập nhưng máy chủ chưa có bảng: hỏi nhẹ máy chủ (không đổi trạng thái);
   * khi các bảng đã có (vừa chạy file SQL) thì tự kết nối dữ liệu chung. Gọi khi quay lại tab và mỗi phút.
   */
  let probing = false;
  let lastProbe = 0;
  async function recheck() {
    if (!sb || probing || state.phase !== 'local' || state.fallback !== 'schema') return false;
    if (Date.now() - lastProbe < 4000 || document.querySelector('dialog[open]')) return false;
    probing = true;
    lastProbe = Date.now();
    try {
      const r = await sb.from(T.settings).select('id').range(0, 0);
      if (r.error || state.phase !== 'local' || state.fallback !== 'schema') return false;
      await connect();
      return state.phase === 'online';
    } catch {
      return false;
    } finally {
      probing = false;
    }
  }

  async function init() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      set({ phase: 'local', fallback: 'nolib', available: false });
      return;
    }
    sb = window.supabase.createClient(CONFIG.url, CONFIG.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'kovanano-auth' },
      realtime: { params: { eventsPerSecond: 20 } },
    });
    sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') void showSignedOut();
      if (event === 'SIGNED_IN' && state.phase === 'local' && state.fallback === 'auth') {
        // Chờ SDK nhả khóa xác thực trước khi đọc phiên từ thiết bị hoặc tab khác.
        setTimeout(() => { if (state.fallback === 'auth' && state.phase === 'local') void connect(); }, 0);
      }
    });
    set({ available: true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheck(); });
    window.addEventListener('focus', () => { recheck(); });
    setInterval(() => { if (document.visibilityState === 'visible') recheck(); }, 60000);
    await connect();
  }

  /** Tạm làm việc với dữ liệu riêng trên máy này (khi không kết nối được máy chủ). */
  async function useLocal() {
    await KN.store.closeShared();
    set({ phase: 'local', fallback: 'user', error: null, errorKind: '' });
  }

  KN.cloud = {
    CONFIG, MIGRATION, state,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    init, retry: connect, recheck, useLocal, signIn, signOut,
    get client() { return sb; },
    adapter, mapError,
  };
})();
