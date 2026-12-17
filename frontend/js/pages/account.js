/* KovaNano — Trang Tài khoản & máy chủ: thông tin tài khoản, đổi mật khẩu, đăng xuất; tình trạng máy chủ và đồng bộ */
(function () {
  'use strict';
  const KN = window.KN;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox } = KN.ui;

  /** Mở SQL Editor của dự án Supabase (chỉ người quản lý dự án đăng nhập được). */
  const SQL_EDITOR = 'https://supabase.com/dashboard/project/zoiuwdhntcnhzhpmtrld/sql/new';
  const ROLLBACK_SQL = "select public.kovanano_rollback_to(now() - interval '30 minutes');";

  let health = null; // { ok, data | error, at }

  const host = () => { try { return new URL(KN.api.BASE).host; } catch { return KN.api.BASE; } };
  const roleLabel = (r) => (KN.app.ROLE_LABEL[r] || r);

  function accountCard() {
    const u = KN.api.state.user || {};
    return html`
      <section class="card">
        <header class="card-head"><h2>${icon('user')}Tài khoản của bạn</h2></header>
        <dl class="kv">
          <div><dt>Tên đăng nhập</dt><dd class="mono">${u.username || '—'}</dd></div>
          <div><dt>Vai trò</dt><dd>${roleLabel(u.role)}</dd></div>
          <div><dt>Đăng nhập gần nhất</dt><dd>${u.last_login_at ? fmt.dt(u.last_login_at) : '—'}</dd></div>
        </dl>
        <form data-form="profile" novalidate autocomplete="off" class="acct-form">
          <div class="field"><label for="ac-name">Họ tên (hiện trong nhật ký giao dịch)</label>
            <div class="inline-input"><input id="ac-name" name="full_name" value="${u.full_name || ''}" maxlength="120" required><button type="submit" class="btn">Lưu họ tên</button></div>
            <div class="field-error" data-err="full_name"></div></div>
        </form>
        <details class="acct-details" data-slot="pw">
          <summary>${icon('lock')}Đổi mật khẩu</summary>
          <form data-form="password" novalidate>
            <input type="text" name="username" value="${u.username || ''}" autocomplete="username" hidden>
            <div class="field"><label for="ac-cur">Mật khẩu hiện tại</label><input id="ac-cur" name="current" type="password" autocomplete="current-password" maxlength="200" required></div>
            <div class="form-grid">
              <div class="field"><label for="ac-new">Mật khẩu mới</label><input id="ac-new" name="next" type="password" autocomplete="new-password" maxlength="200" required></div>
              <div class="field"><label for="ac-again">Nhập lại</label><input id="ac-again" name="again" type="password" autocomplete="new-password" maxlength="200" required></div>
            </div>
            <div class="help">Ít nhất ${KN.config.minPassword} ký tự, không trùng tên đăng nhập. Sau khi đổi, các thiết bị khác đang đăng nhập tài khoản này phải đăng nhập lại.</div>
            <div class="field-error" data-err="password" role="alert"></div>
            <div class="btn-row"><button type="submit" class="btn btn-primary">Đổi mật khẩu</button></div>
          </form>
        </details>
        <div class="btn-row">
          <button type="button" class="btn" data-action="logout">${icon('logOut')}Đăng xuất</button>
          <button type="button" class="btn btn-ghost" data-act="logout-all">${icon('shield')}Đăng xuất trên mọi thiết bị</button>
        </div>
      </section>`;
  }

  function serverRows() {
    const cs = KN.api.state;
    const st = KN.store;
    const rt = { live: ['good', 'check', 'Đang hoạt động — thay đổi từ máy khác hiện ngay'], connecting: ['warning', 'clock', 'Đang kết nối…'], down: ['critical', 'alert', 'Mất kết nối — đang tự kết nối lại'], off: ['neutral', 'info', 'Chưa kết nối'] }[cs.live] || ['neutral', 'info', '—'];
    let srv = html`<span class="muted">Đang kiểm tra…</span>`;
    if (health && health.ok) {
      const d = health.data;
      const db = d.database === 'ok' ? html`<span class="badge tone-good">${icon('check')}<span>Cơ sở dữ liệu sẵn sàng</span></span>` : html`<span class="badge tone-critical">${icon('alert')}<span>${d.database === 'missing_url' ? 'Chưa đặt DATABASE_URL' : 'Cơ sở dữ liệu chưa sẵn sàng'}</span></span>`;
      srv = html`${db} <span class="muted small">phiên bản ${d.version || '—'}${d.commit ? ` · ${String(d.commit).slice(0, 7)}` : ''}</span>`;
    } else if (health) {
      srv = html`<span class="badge tone-critical">${icon('alert')}<span>${health.error}</span></span>`;
    }
    return html`
      <li>${icon('database')}<span>Máy chủ API</span><strong class="mono small">${host()}</strong></li>
      <li>${icon('activity')}<span>Tình trạng máy chủ</span><span>${srv}</span></li>
      <li>${icon('cloud')}<span>Cập nhật tức thì</span><span class="badge tone-${rt[0]}">${icon(rt[1])}<span>${rt[2]}</span></span></li>
      <li>${icon('cloudUp')}<span>Ghi dữ liệu</span><span>${cs.saving ? html`<span class="badge tone-info">${icon('clock')}<span>Đang lưu…</span></span>` : 'Không có thay đổi đang chờ'}</span></li>
      <li>${icon('clock')}<span>Nhận dữ liệu gần nhất</span><span>${cs.lastSync ? fmt.dt(cs.lastSync) : '—'}</span></li>
      <li>${icon('tank')}<span>Dữ liệu trên máy chủ</span><span>${st.tanks().length} bồn · ${st.materials().length} nguyên liệu · ${fmt.n(st.txAll().length, 0)} giao dịch</span></li>`;
  }

  function serverCard() {
    return html`
      <section class="card">
        <header class="card-head"><h2>${icon('cloud')}Máy chủ & đồng bộ</h2><button type="button" class="btn btn-sm" data-action="sync-refresh">${icon('refresh')}Tải lại</button></header>
        <ul class="status-list" data-slot="server-rows">${serverRows()}</ul>
        <p class="muted small">Dữ liệu lưu trong PostgreSQL trên máy chủ, không lưu trên trình duyệt. Mỗi thay đổi ghi thẳng vào cơ sở dữ liệu và hiện ngay trên các máy đang mở trang.</p>
      </section>`;
  }

  function rolesCard() {
    const admin = KN.api.can.admin();
    return html`
      <section class="card">
        <header class="card-head"><h2>${icon('users')}Ai xem và sửa được?</h2>${admin ? html`<a class="btn btn-sm" href="#/users">${icon('userPlus')}Quản lý người dùng</a>` : ''}</header>
        <ul class="plain-list">
          <li>${icon('shield')}<span><strong>Quản trị viên</strong>: mọi quyền, gồm tạo tài khoản, đổi thông số dùng chung và khôi phục dữ liệu.</span></li>
          <li>${icon('pencil')}<span><strong>Vận hành</strong>: ghi nạp / xuất dùng / đo kiểm / điều chỉnh, sửa bồn và nguyên liệu.</span></li>
          <li>${icon('eye')}<span><strong>Chỉ xem</strong>: xem số liệu, xuất Excel, tải file sao lưu.</span></li>
          <li>${icon('lock')}<span>Không có đăng ký trực tuyến: quản trị viên tạo tài khoản và cấp mật khẩu tạm; người dùng đặt mật khẩu riêng ở lần đăng nhập đầu.</span></li>
        </ul>
      </section>`;
  }

  function recoveryCard() {
    if (!KN.api.can.admin()) return '';
    return html`
      <section class="card">
        <header class="card-head"><h2>${icon('rotate')}Lỡ xóa nhầm? Đưa dữ liệu về lúc trước</h2></header>
        <p>Mọi lần thêm/sửa/xóa đều được ghi nhật ký trên máy chủ (bảng <code>kovanano_audit</code>, kèm người thực hiện). Lỡ xóa nhầm hay khôi phục nhầm file sao lưu: mở <a href="${SQL_EDITOR}" target="_blank" rel="noopener">SQL Editor của Supabase</a> và chạy lệnh dưới đây để đưa dữ liệu về đúng như 30 phút trước (đổi số phút cho phù hợp):</p>
        <code class="code-block">${ROLLBACK_SQL}</code>
        <div class="btn-row"><button type="button" class="btn btn-sm" data-act="copy-rollback">${icon('copy')}Sao chép lệnh</button></div>
        <p class="muted small">Sau khi chạy lệnh, mọi máy đang mở trang tự tải lại số liệu trong khoảng 15 giây.</p>
      </section>`;
  }

  async function checkHealth(root) {
    try {
      health = { ok: true, data: await KN.api.health(), at: Date.now() };
    } catch (e) {
      health = { ok: false, error: e.message, at: Date.now() };
    }
    const rows = root.querySelector('[data-slot="server-rows"]');
    if (rows && rows.isConnected) rows.innerHTML = String(serverRows());
  }

  const page = {
    title: 'Tài khoản & máy chủ',
    render() {
      return html`
        <div class="acct-wrap">
          <div class="grid-2">${accountCard()}${serverCard()}</div>
          <div class="grid-2">${rolesCard()}${recoveryCard()}</div>
        </div>`;
    },
    mount(root) {
      root.addEventListener('submit', async (e) => {
        const form = e.target.closest('form[data-form]');
        if (!form) return;
        e.preventDefault();
        const btn = form.querySelector('[type="submit"]');
        if (btn.disabled) return;
        const f = form.elements;
        if (form.dataset.form === 'profile') {
          const name = f.full_name.value.trim();
          const errEl = form.querySelector('[data-err="full_name"]');
          errEl.textContent = name ? '' : 'Nhập họ tên.';
          if (!name) { f.full_name.focus(); return; }
          btn.disabled = true;
          try {
            await KN.api.updateProfile(name);
            toast('good', 'Đã lưu họ tên.');
          } catch (err) {
            errEl.textContent = err.message;
          } finally {
            btn.disabled = false;
          }
        } else if (form.dataset.form === 'password') {
          const errEl = form.querySelector('[data-err="password"]');
          const user = KN.api.state.user || {};
          const problem = !f.current.value ? 'Nhập mật khẩu hiện tại.' : KN.passwordProblem(f.next.value, f.again.value, user.username);
          errEl.textContent = problem;
          if (problem) return;
          btn.disabled = true;
          try {
            await KN.api.changePassword(f.current.value, f.next.value);
            form.reset();
            form.closest('details').open = false;
            toast('good', 'Đã đổi mật khẩu. Các thiết bị khác cần đăng nhập lại.');
          } catch (err) {
            errEl.textContent = err.message;
          } finally {
            btn.disabled = false;
          }
        }
      });
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b || b.disabled) return;
        if (b.dataset.act === 'logout-all') {
          const ok = await confirmBox({
            title: 'Đăng xuất trên mọi thiết bị?',
            message: 'Mọi máy đang đăng nhập tài khoản này (kể cả máy này) phải đăng nhập lại. Dùng khi nghi lộ mật khẩu hoặc quên đăng xuất ở máy dùng chung.',
            confirmText: 'Đăng xuất tất cả',
            tone: 'warning',
          });
          if (!ok) return;
          b.disabled = true;
          try { await KN.api.logoutAll(); } catch (err) { toast('critical', err.message); b.disabled = false; }
        } else if (b.dataset.act === 'copy-rollback') {
          try {
            await navigator.clipboard.writeText(ROLLBACK_SQL);
            toast('good', 'Đã chép lệnh. Dán vào SQL Editor rồi bấm Run.');
          } catch {
            toast('warning', 'Trình duyệt không cho chép tự động — hãy bôi đen lệnh rồi bấm Ctrl+C.');
          }
        }
      });
      this._off = KN.api.on(() => {
        const rows = root.querySelector('[data-slot="server-rows"]');
        if (rows && rows.isConnected) rows.innerHTML = String(serverRows());
      });
      checkHealth(root);
    },
    update(root) {
      const rows = root.querySelector('[data-slot="server-rows"]');
      if (rows) rows.innerHTML = String(serverRows());
    },
    unmount() { if (this._off) this._off(); this._off = null; },
  };
  KN.pages.account = page;
  KN.pages.sync = page;
  KN.pages.cloud = page;
})();
