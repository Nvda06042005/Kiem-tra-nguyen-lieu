/*
 * KovaNano — Trang "Dữ liệu chung" (#/sync; giữ đường dẫn cũ #/account, #/cloud):
 * trạng thái kết nối PostgreSQL/Realtime, ai xem/sửa được, hướng dẫn cài cơ sở dữ liệu khi máy chủ chưa có bảng.
 * Kèm thẻ "Khởi tạo kho dữ liệu chung" (KN.sharedSetup) dùng ở đây và ở trang Tổng quan khi kho còn trống.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox } = KN.ui;

  const host = () => { try { return new URL(KN.cloud.CONFIG.url).host; } catch { return KN.cloud.CONFIG.url; } };
  const sqlEditor = () => {
    const ref = host().split('.')[0];
    return `https://supabase.com/dashboard/project/${ref}/sql/new`;
  };
  const sharedEmpty = () => KN.store.shared && !KN.store.tanks().length && !KN.store.materials().length && !KN.store.txAll().length;
  /** Dữ liệu của website cũ (localStorage kovaNano_tanks / kovaNano_history) còn trên trình duyệt này. */
  const legacyInfo = () => {
    const L = KN.store.legacyDetect();
    return L && L.tanks.length ? L : null;
  };

  /* ---------------- Khởi tạo kho chung khi còn trống ---------------- */
  function setupCard() {
    const sum = KN.store.localSummary;
    const L = legacyInfo();
    return html`
      <section class="card setup-card">
        <header class="card-head"><div><h2>${icon('cloudUp')}Khởi tạo kho dữ liệu chung</h2><p class="card-sub">Kho chung trên PostgreSQL đang trống. Chọn một cách để bắt đầu — mọi máy mở trang này sẽ thấy cùng dữ liệu.</p></div></header>
        <div class="choice-list">
          ${L ? html`<button type="button" class="choice" data-setup="legacy">${icon('history')}<strong>Chuyển dữ liệu website cũ trên máy này</strong><span>${L.tanks.length} bồn · ${fmt.n(L.history.length, 0)} dòng lịch sử sử dụng — tạo 26 bồn rồi ghi tồn hiện tại và lịch sử</span></button>` : ''}
          <button type="button" class="choice" data-setup="blank">${icon('tank')}<strong>Tạo 26 bồn trống</strong><span>Bồn 101–126 (gồm FM112, FM124, FM126); nhập kích thước và nguyên liệu sau</span></button>
          <button type="button" class="choice" data-setup="demo">${icon('play')}<strong>Nạp dữ liệu mẫu để chạy thử</strong><span>26 bồn, 8 nguyên liệu, 35 ngày giao dịch giả lập</span></button>
          <button type="button" class="choice" data-setup="copy" ${sum.tanks || sum.materials || sum.tx ? '' : 'disabled'}>${icon('hardDrive')}<strong>Chép dữ liệu đang có trên máy này</strong><span>${sum.tanks} bồn · ${sum.materials} nguyên liệu · ${fmt.n(sum.tx, 0)} giao dịch${sum.demo ? ' (đang là dữ liệu mẫu)' : ''}</span></button>
          <button type="button" class="choice" data-setup="restore">${icon('upload')}<strong>Khôi phục từ file sao lưu</strong><span>File .json tải từ mục Cài đặt → Sao lưu</span></button>
        </div>
        <input type="file" data-setup-file accept=".json,application/json" hidden>
      </section>`;
  }

  async function runSetup(kind, btn) {
    const st = KN.store;
    if (!st.shared) return;
    if (kind === 'restore') {
      const input = btn && btn.closest('.setup-card') && btn.closest('.setup-card').querySelector('[data-setup-file]');
      if (input) input.click();
      return;
    }
    const sum = st.localSummary;
    const L = legacyInfo();
    const text = {
      legacy: L && ['Chuyển dữ liệu website cũ lên kho chung?', html`<p>Tạo 26 bồn (101–126, gồm FM112, FM124, FM126) trong kho chung, rồi ghi cho mỗi bồn trùng mã: tồn hiện tại (một lần đo kiểm) và lịch sử sử dụng từ ${L.tanks.length} bồn, ${fmt.n(L.history.length, 0)} dòng lịch sử của website cũ trên trình duyệt này.</p><p class="muted small">Sau đó vào từng bồn để nhập kích thước và gán nguyên liệu.</p>`, 'Chuyển dữ liệu'],
      copy: ['Chép dữ liệu lên kho chung?', html`<p>${sum.tanks} bồn, ${sum.materials} nguyên liệu và ${fmt.n(sum.tx, 0)} giao dịch trên máy này sẽ được ghi vào PostgreSQL. Mọi máy mở trang sẽ thấy dữ liệu này.</p>`, 'Chép lên kho chung'],
      blank: ['Tạo 26 bồn trống?', html`<p>Tạo bồn 101–126 (gồm FM112, FM124, FM126) trong kho chung. Sau đó thêm nguyên liệu, nhập kích thước và đo tồn đầu kỳ cho từng bồn.</p>`, 'Tạo bồn trống'],
      demo: ['Nạp dữ liệu mẫu vào kho chung?', html`<p>Dữ liệu mẫu (26 bồn, 35 ngày giao dịch) chỉ để chạy thử. Khi dùng thật, xóa giao dịch mẫu trong mục Cài đặt.</p>`, 'Nạp dữ liệu mẫu'],
    }[kind];
    if (!text) return;
    const ok = await confirmBox({ title: text[0], message: text[1], confirmText: text[2] });
    if (!ok) return;
    if (btn) btn.disabled = true;
    try {
      if (kind === 'copy') {
        const r = await st.copyLocalToShared();
        toast('good', `Đã chép ${r.tanks} bồn, ${r.materials} nguyên liệu, ${fmt.n(r.tx, 0)} giao dịch lên kho chung.`, 6000);
      } else if (kind === 'legacy') {
        await st.seed(false);
        const r = await st.legacyImport();
        toast('good', `Đã chuyển ${r.tanks} bồn và ${fmt.n(r.usages, 0)} lần xuất dùng từ website cũ lên kho chung${r.skipped ? ` (bỏ qua ${r.skipped} bồn không trùng mã)` : ''}.`, 7000);
      } else {
        await st.seed(kind === 'demo');
        toast('good', kind === 'demo' ? 'Đã nạp dữ liệu mẫu vào kho chung.' : 'Đã tạo 26 bồn trống trong kho chung.');
      }
    } catch (e) {
      toast('critical', e.message, 7000);
    } finally {
      if (btn && btn.isConnected) btn.disabled = false;
    }
  }

  async function restore(file) {
    const st = KN.store;
    let obj;
    try { obj = JSON.parse(await file.text()); } catch { toast('critical', 'File không đọc được (không phải JSON hợp lệ).'); return; }
    if (!obj || obj.app !== 'KovaNano-TMS') { toast('critical', 'File không phải bản sao lưu của hệ thống này.'); return; }
    const ok = await confirmBox({
      title: 'Khôi phục vào kho chung?',
      message: html`<p>File <strong>${file.name}</strong> — sao lưu lúc ${obj.exportedAt ? fmt.dt(obj.exportedAt) : '—'}: ${(obj.tanks || []).length} bồn, ${(obj.materials || []).length} nguyên liệu, ${fmt.n((obj.tx || []).length, 0)} giao dịch sẽ được ghi vào PostgreSQL.</p>`,
      confirmText: 'Khôi phục',
    });
    if (!ok) return;
    try {
      const r = await st.importData(obj);
      toast('good', `Đã khôi phục ${r.tanks} bồn, ${r.materials} nguyên liệu, ${fmt.n(r.tx, 0)} giao dịch${r.dropped ? ` (bỏ qua ${r.dropped} dòng lỗi)` : ''}.`, 6000);
    } catch (e) {
      toast('critical', e.message, 7000);
    }
  }

  /* ---------------- Chép file SQL cài đặt vào bộ nhớ tạm ---------------- */
  let sqlText = null;
  const isSql = (t) => typeof t === 'string' && t.includes('create table if not exists public.kovanano_tx');
  /** Tải sẵn nội dung file SQL (cùng địa chỉ trang) để nút "Sao chép" chép được ngay khi bấm. */
  function prefetchSql() {
    if (sqlText || location.protocol === 'file:') return;
    fetch(KN.cloud.MIGRATION, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => { if (isSql(t)) sqlText = t; })
      .catch(() => {});
  }
  async function writeClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* thử cách dự phòng bên dưới */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
  async function copySql(btn) {
    btn.disabled = true;
    try {
      if (!sqlText) {
        const r = await fetch(KN.cloud.MIGRATION, { cache: 'no-cache' });
        const t = r.ok ? await r.text() : '';
        if (!isSql(t)) throw new Error('Không tải được file SQL.');
        sqlText = t;
      }
      if (!(await writeClipboard(sqlText))) throw new Error('Trình duyệt không cho chép tự động.');
      toast('good', `Đã chép lệnh SQL (${fmt.n(sqlText.split('\n').length, 0)} dòng). Bước tiếp: mở SQL Editor, dán (Ctrl+V) rồi bấm Run.`, 8000);
    } catch (e) {
      toast('critical', `${e.message} Hãy bấm “mở file”, chọn tất cả (Ctrl+A) rồi chép (Ctrl+C).`, 9000);
    } finally {
      btn.disabled = false;
    }
  }

  // Nút của thẻ khởi tạo hoạt động ở mọi trang có thẻ này (Tổng quan, Dữ liệu chung).
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy-sql]');
    if (c) { if (!c.disabled) copySql(c); return; }
    const b = e.target.closest('[data-setup]');
    if (b && !b.disabled) runSetup(b.dataset.setup, b);
  });
  document.addEventListener('change', (e) => {
    if (!e.target.matches('[data-setup-file]')) return;
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) restore(f);
  });
  KN.sharedSetup = { card: setupCard, isEmpty: sharedEmpty };

  /* ---------------- Trang Dữ liệu chung ---------------- */
  function syncRows() {
    const cs = KN.cloud.state;
    const st = KN.store;
    const rt = { live: ['good', 'check', 'Đang hoạt động — thay đổi từ máy khác hiện ngay'], connecting: ['warning', 'clock', 'Đang kết nối…'], down: ['critical', 'alert', 'Mất kết nối — bấm “Tải lại” để lấy số liệu mới nhất'], off: ['neutral', 'info', 'Chưa kết nối'] }[cs.realtime] || ['neutral', 'info', '—'];
    return html`
      <li>${icon('database')}<span>Máy chủ dữ liệu</span><strong class="mono small">${host()}</strong></li>
      <li>${icon('activity')}<span>Cập nhật tức thì</span><span class="badge tone-${rt[0]}">${icon(rt[1])}<span>${rt[2]}</span></span></li>
      <li>${icon('cloudUp')}<span>Ghi dữ liệu</span><span>${cs.saving ? html`<span class="badge tone-info">${icon('clock')}<span>Đang lưu…</span></span>` : 'Không có thay đổi đang chờ'}</span></li>
      <li>${icon('clock')}<span>Tải toàn bộ gần nhất</span><span>${cs.lastSync ? fmt.dt(cs.lastSync) : '—'}</span></li>
      <li>${icon('tank')}<span>Số liệu chung</span><span>${st.tanks().length} bồn · ${st.materials().length} nguyên liệu · ${fmt.n(st.txAll().length, 0)} giao dịch</span></li>`;
  }

  function accessCard() {
    return html`
      <section class="card">
        <header class="card-head"><h2>${icon('users')}Ai xem và sửa được?</h2></header>
        <ul class="plain-list">
          <li>${icon('shield')}<span>Kho chỉ mở cho tài khoản KovaNano đã được cấp quyền.</span></li>
          <li>${icon('user')}<span>Mỗi máy đặt tên người thao tác ở <a href="#/settings">Cài đặt</a> để nhật ký giao dịch ghi đúng người thực hiện.</span></li>
          <li>${icon('shield')}<span>Mọi lần thêm/sửa/xóa được ghi nhật ký trên máy chủ (bảng <code>kovanano_audit</code>). Lỡ xóa nhầm, bấm nhầm “Xóa toàn bộ dữ liệu” hay nạp đè dữ liệu mẫu: mở <a href="${sqlEditor()}" target="_blank" rel="noopener">SQL Editor của Supabase</a> và chạy lệnh dưới đây để đưa dữ liệu về đúng như 30 phút trước (đổi số phút cho phù hợp):<code class="code-block">select public.kovanano_rollback_to(now() - interval '30 minutes');</code></span></li>
        </ul>
      </section>`;
  }

  function onlineView() {
    return html`
      ${sharedEmpty() ? setupCard() : ''}
      <div class="grid-2">
        <section class="card">
          <header class="card-head"><h2>${icon('cloud')}Đồng bộ dữ liệu</h2><button type="button" class="btn btn-sm" data-action="sync-refresh">${icon('refresh')}Tải lại</button></header>
          <ul class="status-list" data-slot="sync-rows">${syncRows()}</ul>
          ${sessionActions()}
        </section>
        ${accessCard()}
      </div>`;
  }

  function installSteps() {
    prefetchSql();
    return html`
      <ol class="steps install-steps">
        <li>
          <div class="step-row"><span>Chép lệnh cài đặt:</span><button type="button" class="btn btn-sm btn-primary" data-copy-sql>${icon('copy')}Sao chép lệnh SQL</button></div>
          <p class="muted small">Toàn bộ file <code>${KN.cloud.MIGRATION}</code> — hoặc <a href="${KN.cloud.MIGRATION}" target="_blank" rel="noopener">mở file</a> rồi chép tay (Ctrl+A, Ctrl+C).</p>
        </li>
        <li>
          <div class="step-row"><a class="btn btn-sm" href="${sqlEditor()}" target="_blank" rel="noopener">${icon('external')}Mở SQL Editor của Supabase</a></div>
          <p class="muted small">Đăng nhập Supabase nếu được hỏi (tài khoản quản lý dự án ${host().split('.')[0]}). Dán vào ô soạn thảo (Ctrl+V) rồi bấm <strong>Run</strong>. Nếu Supabase hỏi xác nhận vì trong lệnh có “drop”, bấm <strong>Run this query</strong>. Thấy “Success. No rows returned” là xong.</p>
        </li>
        <li>
          <div>Quay lại trang này: trang <strong>tự kết nối</strong> khi cơ sở dữ liệu đã sẵn sàng (hoặc bấm <strong>Kết nối lại</strong>), rồi chọn cách khởi tạo kho chung.</div>
        </li>
      </ol>`;
  }

  function sessionActions() {
    const email = KN.cloud.state.email;
    return email ? html`<div class="btn-row"><span class="muted">${email}</span><button type="button" class="btn btn-sm" data-sync-sign-out>Đăng xuất</button></div>` : '';
  }

  function loginCard() {
    return html`
      <section class="card">
        <header class="card-head"><h2>${icon('user')}Đăng nhập kho chung</h2></header>
        <form data-sync-login>
          <div class="field"><label for="sync-email">Email</label><input id="sync-email" name="email" type="email" autocomplete="username" required></div>
          <div class="field"><label for="sync-password">Mật khẩu KovaNano</label><input id="sync-password" name="password" type="password" autocomplete="current-password" required></div>
          <button type="submit" class="btn btn-primary">Đăng nhập</button>
        </form>
      </section>`;
  }

  function localView() {
    const cs = KN.cloud.state;
    const sum = KN.store.localSummary;
    const why = {
      schema: html`<div class="callout tone-warning">${icon('database')}<div><strong>Máy chủ Supabase chưa có các bảng dữ liệu.</strong> Cài một lần theo 3 bước dưới đây:</div></div>${installSteps()}`,
      access: html`<div class="callout tone-warning">${icon('alert')}<div>${cs.error} Nhờ người quản lý dự án Supabase thêm tài khoản ${cs.email ? html`<strong>${cs.email}</strong>` : 'này'} vào bảng <code>kovanano_members</code>, rồi bấm <strong>Kết nối lại dữ liệu chung</strong>.</div></div>`,
      nolib: html`<div class="callout tone-warning">${icon('alert')}<div>Không tải được thư viện kết nối Supabase (<code>js/vendor/supabase.js</code>). Kiểm tra mạng hoặc tệp đã triển khai, rồi tải lại trang.</div></div>`,
      user: html`<p>Bạn đã chọn tạm làm việc trên máy này vì không kết nối được máy chủ.</p>`,
    }[cs.fallback] || '';
    return html`
      <div class="grid-2">
        ${cs.fallback === 'auth' ? loginCard() : ''}
        <section class="card">
          <header class="card-head"><h2>${icon('hardDrive')}Đang dùng dữ liệu trên máy này</h2></header>
          <p>Dữ liệu (${sum.tanks} bồn, ${sum.materials} nguyên liệu, ${fmt.n(sum.tx, 0)} giao dịch) lưu trong trình duyệt này và <strong>chưa chia sẻ</strong> với máy khác.</p>
          ${why}
          ${cs.available && cs.fallback !== 'auth' ? html`<div class="btn-row"><button type="button" class="btn btn-primary" data-action="sync-retry">${icon('refresh')}Kết nối lại dữ liệu chung</button></div>` : ''}
          ${sessionActions()}
          ${cs.fallback === 'auth' ? html`<details><summary>Cài đặt cơ sở dữ liệu</summary>${installSteps()}</details>` : ''}
        </section>
        ${cs.fallback === 'auth' ? '' : accessCard()}
      </div>`;
  }

  const page = {
    title: 'Dữ liệu chung',
    render() {
      return html`<div class="acct-wrap" data-slot="acct">${KN.store.shared ? onlineView() : localView()}</div>`;
    },
    mount(root) {
      root.addEventListener('submit', async (event) => {
        const form = event.target.closest('[data-sync-login]');
        if (!form) return;
        event.preventDefault();
        const { email, password } = form.elements;
        const button = form.querySelector('button');
        if (button.disabled) return;
        button.disabled = true;
        try { await KN.cloud.signIn(email.value, password.value); }
        catch (error) { toast('critical', error.message); }
        finally { password.value = ''; button.disabled = false; }
      });
      root.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-sync-sign-out]');
        if (!button || button.disabled) return;
        button.disabled = true;
        try { await KN.cloud.signOut(); }
        catch (error) { toast('critical', error.message); }
        finally { button.disabled = false; }
      });
      this._off = KN.cloud.on(() => {
        const rows = root.querySelector('[data-slot="sync-rows"]');
        if (rows && rows.isConnected) rows.innerHTML = String(syncRows());
      });
    },
    update(root) {
      const box = root.querySelector('[data-slot="acct"]');
      if (box) box.innerHTML = String(KN.store.shared ? onlineView() : localView());
    },
    unmount() { if (this._off) this._off(); this._off = null; },
  };
  KN.pages.sync = page;
  KN.pages.account = page;
  KN.pages.cloud = page;
})();
