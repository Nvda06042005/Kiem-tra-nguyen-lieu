/*
 * KovaNano — Trang "Tài khoản & đồng bộ" (#/account, giữ đường dẫn cũ #/cloud):
 * trạng thái kết nối PostgreSQL/Realtime, tài khoản và vai trò, khởi tạo kho chung khi còn trống,
 * quản lý thành viên (quản trị viên cấp/đổi/thu hồi quyền).
 */
(function () {
  'use strict';
  const KN = window.KN;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox, roleBadge } = KN.ui;

  const members = { list: null, error: null, loading: false };

  const host = () => { try { return new URL(KN.cloud.CONFIG.url).host; } catch { return KN.cloud.CONFIG.url; } };

  function rolesCard() {
    const R = KN.cloud.ROLES;
    return html`
      <section class="card">
        <header class="card-head"><h2>${icon('shield')}Vai trò &amp; quyền</h2></header>
        <ul class="status-list">
          ${['admin', 'operator', 'viewer'].map((r) => html`<li><span>${roleBadge(r)}</span><span class="muted">${R[r].desc}</span></li>`)}
        </ul>
        <p class="muted small spaced">Quyền được kiểm tra trên máy chủ PostgreSQL (Row Level Security), không chỉ trên giao diện. Tài khoản mới đăng ký phải được quản trị viên cấp quyền mới xem được dữ liệu.</p>
      </section>`;
  }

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

  function setupCard() {
    const sum = KN.store.localSummary;
    return html`
      <section class="card admin-only">
        <header class="card-head"><div><h2>${icon('cloudUp')}Khởi tạo kho dữ liệu chung</h2><p class="card-sub">Kho chung trên PostgreSQL đang trống. Chọn một cách để bắt đầu — mọi máy đăng nhập sẽ thấy cùng dữ liệu này.</p></div></header>
        <div class="choice-list">
          <button type="button" class="choice" data-acct="copy" ${sum.tanks || sum.materials || sum.tx ? '' : 'disabled'}>${icon('cloudUp')}<strong>Chép dữ liệu đang có trên máy này</strong><span>${sum.tanks} bồn · ${sum.materials} nguyên liệu · ${fmt.n(sum.tx, 0)} giao dịch${sum.demo ? ' (đang là dữ liệu mẫu)' : ''}</span></button>
          <button type="button" class="choice" data-acct="blank">${icon('tank')}<strong>Tạo 26 bồn trống</strong><span>Bồn 101–126 (gồm FM112, FM124, FM126); nhập kích thước và nguyên liệu sau</span></button>
          <button type="button" class="choice" data-acct="demo">${icon('play')}<strong>Nạp dữ liệu mẫu để chạy thử</strong><span>26 bồn, 8 nguyên liệu, 35 ngày giao dịch giả lập</span></button>
          <button type="button" class="choice" data-acct="restore">${icon('upload')}<strong>Khôi phục từ file sao lưu</strong><span>File .json tải từ mục Cài đặt → Sao lưu</span></button>
        </div>
        <input type="file" id="acct-import" accept=".json,application/json" hidden>
      </section>`;
  }

  function membersTable() {
    if (members.loading && !members.list) return html`<p class="muted" role="status">Đang tải danh sách tài khoản…</p>`;
    if (members.error) return html`<div class="callout tone-critical">${icon('octagon')}<div>${members.error}</div></div>`;
    const list = members.list || [];
    if (!list.length) return html`<p class="muted">Chưa có tài khoản nào.</p>`;
    const me = KN.cloud.state.user && KN.cloud.state.user.id;
    const pendingN = list.filter((u) => !u.role).length;
    return html`
      ${pendingN ? html`<div class="callout tone-warning">${icon('clock')}<div><strong>${pendingN} tài khoản đang chờ cấp quyền.</strong> Chọn vai trò ở cột “Vai trò” để cho phép họ xem/ghi dữ liệu.</div></div>` : ''}
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th scope="col">Tài khoản</th><th scope="col">Vai trò</th><th scope="col">Đăng ký</th><th scope="col">Đăng nhập gần nhất</th></tr></thead>
          <tbody>${list.map((u) => html`
            <tr>
              <td><strong>${u.display_name || (u.email || '').split('@')[0]}</strong>${u.user_id === me ? html` <span class="muted small">(bạn)</span>` : ''}<div class="muted small">${u.email}</div></td>
              <td>
                <label class="sr-only" for="role-${u.user_id}">Vai trò của ${u.email}</label>
                <select id="role-${u.user_id}" class="role-select" data-user="${u.user_id}" data-email="${u.email}" data-prev="${u.role || ''}">
                  <option value="" ${u.role ? '' : 'selected'}>— Chưa cấp quyền —</option>
                  ${['viewer', 'operator', 'admin'].map((r) => html`<option value="${r}" ${u.role === r ? 'selected' : ''}>${KN.cloud.ROLES[r].label}</option>`)}
                </select>
              </td>
              <td class="nowrap">${u.created_at ? fmt.dt(u.created_at) : '—'}</td>
              <td class="nowrap">${u.last_sign_in_at ? fmt.dt(u.last_sign_in_at) : html`<span class="muted">Chưa đăng nhập</span>`}</td>
            </tr>`)}</tbody>
        </table>
      </div>`;
  }

  function onlineView() {
    const cs = KN.cloud.state;
    const st = KN.store;
    const name = cs.name || (cs.user && cs.user.email) || '';
    const isEmpty = !st.tanks().length && !st.materials().length && !st.txAll().length;
    const admin = KN.can('admin');
    return html`
      <div class="grid-2">
        <section class="card">
          <header class="card-head"><h2>${icon('user')}Tài khoản</h2></header>
          <div class="acct-head">
            <span class="acct-avatar" aria-hidden="true">${(name.trim().charAt(0) || '?').toUpperCase()}</span>
            <div>
              <div class="acct-name">${name}${roleBadge(cs.role)}</div>
              <div class="muted">${cs.user ? cs.user.email : ''}</div>
            </div>
          </div>
          <p class="muted small spaced">${KN.cloud.ROLES[cs.role] ? KN.cloud.ROLES[cs.role].desc : ''}</p>
          <div class="btn-row">
            <button type="button" class="btn" data-action="sign-out">${icon('logOut')}Đăng xuất</button>
            <button type="button" class="btn btn-ghost" data-action="use-local">${icon('hardDrive')}Chuyển sang dữ liệu trên máy</button>
          </div>
        </section>
        <section class="card">
          <header class="card-head"><h2>${icon('cloud')}Đồng bộ dữ liệu</h2><button type="button" class="btn btn-sm" data-action="sync-refresh">${icon('refresh')}Tải lại</button></header>
          <ul class="status-list" data-slot="sync-rows">${syncRows()}</ul>
        </section>
      </div>
      ${isEmpty && admin ? setupCard() : ''}
      ${isEmpty && !admin ? html`<div class="banner tone-info">${icon('info')}<div><strong>Kho dữ liệu chung đang trống.</strong> Quản trị viên cần khởi tạo bồn và nguyên liệu trước khi bắt đầu ghi giao dịch.</div></div>` : ''}
      ${admin ? html`
        <section class="card">
          <header class="card-head wrap"><div><h2>${icon('users')}Thành viên</h2><p class="card-sub">Cấp quyền cho tài khoản mới đăng ký, đổi vai trò hoặc thu hồi quyền truy cập.</p></div><button type="button" class="btn btn-sm" data-acct="reload-users">${icon('refresh')}Tải lại danh sách</button></header>
          <div data-slot="members">${membersTable()}</div>
        </section>` : ''}
      ${rolesCard()}`;
  }

  function localView() {
    const cs = KN.cloud.state;
    const sum = KN.store.localSummary;
    return html`
      <div class="grid-2">
        <section class="card">
          <header class="card-head"><h2>${icon('hardDrive')}Đang làm việc trên máy này</h2></header>
          <p>Dữ liệu (${sum.tanks} bồn, ${sum.materials} nguyên liệu, ${fmt.n(sum.tx, 0)} giao dịch) lưu trong trình duyệt này và <strong>không chia sẻ</strong> với máy khác. Nên sao lưu định kỳ trong mục Cài đặt.</p>
          ${cs.available
            ? html`<div class="btn-row"><button type="button" class="btn btn-primary" data-action="go-online">${icon('logIn')}Đăng nhập để dùng dữ liệu chung</button></div>
              <p class="muted small">Dữ liệu chung lưu trong PostgreSQL trên Supabase (${host()}). Nếu kho chung còn trống, quản trị viên có thể chép dữ liệu đang có trên máy này lên sau khi đăng nhập.</p>`
            : html`<div class="callout tone-warning">${icon('alert')}<div>Không tải được thư viện kết nối Supabase (<code>js/vendor/supabase.js</code>). Kiểm tra mạng hoặc tệp đã triển khai, rồi tải lại trang.</div></div>`}
        </section>
        ${rolesCard()}
      </div>`;
  }

  async function loadMembers(root) {
    if (!KN.can('admin')) return;
    members.loading = true;
    members.error = null;
    try {
      members.list = await KN.cloud.listUsers();
    } catch (e) {
      members.error = e.message;
    } finally {
      members.loading = false;
    }
    const slot = root.querySelector('[data-slot="members"]');
    if (slot && slot.isConnected) slot.innerHTML = String(membersTable());
  }

  async function changeRole(root, sel) {
    const role = sel.value || null;
    const prev = sel.dataset.prev || null;
    const email = sel.dataset.email;
    const me = KN.cloud.state.user && KN.cloud.state.user.id;
    if (!role) {
      const ok = await confirmBox({
        title: 'Thu hồi quyền truy cập?',
        message: html`<p>Tài khoản <strong>${email}</strong> sẽ không xem hay ghi được dữ liệu chung nữa (tài khoản vẫn còn, có thể cấp lại sau).</p>`,
        confirmText: 'Thu hồi quyền',
        danger: true,
      });
      if (!ok) { sel.value = prev || ''; return; }
    }
    sel.disabled = true;
    try {
      await KN.cloud.setRole(sel.dataset.user, role);
      sel.dataset.prev = role || '';
      const u = (members.list || []).find((x) => x.user_id === sel.dataset.user);
      if (u) u.role = role;
      toast('good', role ? `Đã đặt vai trò “${KN.cloud.ROLES[role].label}” cho ${email}.` : `Đã thu hồi quyền của ${email}.`);
      if (sel.dataset.user === me) await KN.cloud.retry();
    } catch (e) {
      sel.value = prev || '';
      toast('critical', e.message, 6500);
    } finally {
      if (sel.isConnected) sel.disabled = false;
    }
  }

  async function setup(root, kind, btn) {
    const st = KN.store;
    if (kind === 'restore') { root.querySelector('#acct-import').click(); return; }
    const sum = st.localSummary;
    const text = {
      copy: ['Chép dữ liệu lên kho chung?', html`<p>${sum.tanks} bồn, ${sum.materials} nguyên liệu và ${fmt.n(sum.tx, 0)} giao dịch trên máy này sẽ được ghi vào PostgreSQL. Mọi tài khoản được cấp quyền sẽ thấy dữ liệu này.</p>`, 'Chép lên kho chung'],
      blank: ['Tạo 26 bồn trống?', html`<p>Tạo bồn 101–126 (gồm FM112, FM124, FM126) và danh mục nguyên liệu mẫu trong kho chung. Sau đó nhập kích thước, nguyên liệu và đo tồn đầu kỳ cho từng bồn.</p>`, 'Tạo bồn trống'],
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

  const page = {
    title: 'Tài khoản & đồng bộ',
    render() {
      return html`<div class="acct-wrap" data-slot="acct">${KN.store.shared ? onlineView() : localView()}</div>`;
    },
    mount(root) {
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-acct]');
        if (!b || b.disabled) return;
        if (b.dataset.acct === 'reload-users') loadMembers(root);
        else setup(root, b.dataset.acct, b);
      });
      root.addEventListener('change', (e) => {
        if (e.target.matches('.role-select')) changeRole(root, e.target);
        else if (e.target.id === 'acct-import') {
          const f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (f) restore(f);
        }
      });
      this._off = KN.cloud.on(() => {
        const rows = root.querySelector('[data-slot="sync-rows"]');
        if (rows && rows.isConnected) rows.innerHTML = String(syncRows());
      });
      if (KN.store.shared && KN.can('admin')) loadMembers(root);
    },
    update(root) {
      const box = root.querySelector('[data-slot="acct"]');
      if (box) box.innerHTML = String(KN.store.shared ? onlineView() : localView());
    },
    unmount() { if (this._off) this._off(); this._off = null; },
  };
  KN.pages.account = page;
  KN.pages.cloud = page;
})();
