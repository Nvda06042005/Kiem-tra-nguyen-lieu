/* KovaNano — Trang Người dùng (chỉ quản trị viên): tạo tài khoản, đổi vai trò, khóa/mở, đặt lại mật khẩu, xóa */
(function () {
  'use strict';
  const KN = window.KN;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox, empty } = KN.ui;

  const ROLES = [
    ['operator', 'Vận hành', 'Ghi nạp / xuất / đo kiểm, sửa bồn và nguyên liệu'],
    ['viewer', 'Chỉ xem', 'Xem số liệu, xuất Excel, tải sao lưu'],
    ['admin', 'Quản trị viên', 'Mọi quyền, gồm quản lý tài khoản và thông số dùng chung'],
  ];
  const ROLE_TONE = { admin: 'critical', operator: 'info', viewer: 'neutral' };
  const USERNAME_RULE = /^[a-z0-9._-]{3,40}$/;

  let list = null;   // danh sách tài khoản đã tải
  let loadError = '';

  const me = () => (KN.api.state.user || {}).id;
  const roleName = (r) => (ROLES.find((x) => x[0] === r) || [r, r])[1];

  /** Mật khẩu tạm dễ đọc qua điện thoại: bỏ ký tự dễ nhầm (0/O, 1/l/I). */
  function randomPassword() {
    const words = 'abcdefghjkmnpqrstuvwxyz';
    const digits = '23456789';
    const pick = (s, n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (v) => s[v % s.length]).join('');
    return `${pick(words, 4)}-${pick(digits, 4)}-${pick(words, 4)}`;
  }

  function table() {
    if (loadError) return html`<div class="callout tone-critical">${icon('alert')}<div>${loadError}</div></div>`;
    if (!list) return html`<p class="muted">Đang tải danh sách tài khoản…</p>`;
    if (!list.length) return empty('Chưa có tài khoản', 'Thêm tài khoản cho từng người dùng.', '');
    const rows = [...list].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.username.localeCompare(b.username));
    return html`
      <div class="table-wrap">
        <table class="data users-table">
          <thead><tr><th>Họ tên</th><th>Tên đăng nhập</th><th>Vai trò</th><th>Trạng thái</th><th>Đăng nhập gần nhất</th><th class="actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            ${rows.map((u) => {
              const self = u.id === me();
              return html`<tr class="${u.is_active ? '' : 'is-off'}">
                <td><strong>${u.full_name || '—'}</strong>${self ? html` <span class="muted small">(bạn)</span>` : ''}</td>
                <td class="mono">${u.username}</td>
                <td><span class="badge tone-${ROLE_TONE[u.role] || 'neutral'}"><span>${roleName(u.role)}</span></span></td>
                <td>${u.is_active ? html`<span class="badge tone-good">${icon('check')}<span>Hoạt động</span></span>` : html`<span class="badge tone-neutral">${icon('lock')}<span>Đã khóa</span></span>`}
                  ${u.must_change_password && u.is_active ? html` <span class="badge tone-warning">${icon('clock')}<span>Chờ đổi mật khẩu</span></span>` : ''}</td>
                <td>${u.last_login_at ? fmt.dt(u.last_login_at) : html`<span class="muted">Chưa đăng nhập</span>`}</td>
                <td class="actions">
                  <button type="button" class="btn btn-sm btn-ghost" data-user="edit" data-id="${u.id}" title="Sửa ${u.username}">${icon('pencil')}<span class="sr-only">Sửa ${u.username}</span></button>
                  <button type="button" class="btn btn-sm btn-ghost" data-user="password" data-id="${u.id}" ${self ? 'disabled title="Đổi mật khẩu của chính bạn ở trang Tài khoản"' : `title="Đặt lại mật khẩu ${u.username}"`}>${icon('lock')}<span class="sr-only">Đặt lại mật khẩu ${u.username}</span></button>
                  <button type="button" class="btn btn-sm btn-ghost" data-user="delete" data-id="${u.id}" ${self ? 'disabled title="Không xóa được tài khoản đang dùng"' : `title="Xóa ${u.username}"`}>${icon('trash')}<span class="sr-only">Xóa ${u.username}</span></button>
                </td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>`;
  }

  const roleOptions = (sel) => ROLES.map(([v, label, hint]) => html`<option value="${v}" ${v === sel ? 'selected' : ''}>${label} — ${hint}</option>`);

  function draw(root) {
    const slot = root.querySelector('[data-slot="users"]');
    if (slot && slot.isConnected) slot.innerHTML = String(table());
  }

  async function load(root) {
    try {
      list = await KN.api.users.list();
      loadError = '';
    } catch (e) {
      loadError = e.message;
    }
    draw(root);
  }

  const fieldError = (form, name, msg) => {
    const el = form.querySelector(`[data-err="${name}"]`);
    if (el) el.textContent = msg || '';
    const input = form.elements[name];
    if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (msg && input && input.focus) input.focus();
    return !msg;
  };

  function openCreate(root) {
    KN.ui.modal({
      title: 'Thêm người dùng',
      body: html`
        <div class="form-grid">
          <div class="field"><label for="nu-name">Họ tên</label><input id="nu-name" name="full_name" maxlength="120" required autofocus><div class="field-error" data-err="full_name"></div></div>
          <div class="field"><label for="nu-user">Tên đăng nhập</label><input id="nu-user" name="username" maxlength="40" autocapitalize="none" spellcheck="false" required>
            <div class="help">3–40 ký tự: chữ thường không dấu, số, dấu chấm, gạch dưới, gạch ngang. Ví dụ: <span class="mono">nguyen.an</span></div><div class="field-error" data-err="username"></div></div>
        </div>
        <div class="field"><label for="nu-role">Vai trò</label><select id="nu-role" name="role">${roleOptions('operator')}</select></div>
        <div class="field"><label for="nu-pass">Mật khẩu tạm</label>
          <div class="inline-input"><input id="nu-pass" name="password" class="mono" maxlength="72" value="${randomPassword()}" autocomplete="off" required><button type="button" class="btn" data-gen>${icon('refresh')}Tạo khác</button></div>
          <div class="help">Gửi mật khẩu này cho người dùng (ít nhất ${KN.config.minPassword} ký tự).</div><div class="field-error" data-err="password"></div></div>
        <label class="check"><input type="checkbox" name="must_change_password" checked> Bắt đổi mật khẩu ở lần đăng nhập đầu tiên</label>`,
      footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon('userPlus')}Tạo tài khoản</button>`,
      onMount: (dlg) => {
        dlg.querySelector('[data-gen]').addEventListener('click', () => { dlg.querySelector('#nu-pass').value = randomPassword(); });
        const user = dlg.querySelector('#nu-user');
        // Gợi ý tên đăng nhập từ họ tên (bỏ dấu tiếng Việt)
        dlg.querySelector('#nu-name').addEventListener('input', (e) => {
          if (user.dataset.touched) return;
          const parts = e.target.value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().split(/\s+/).filter(Boolean);
          user.value = parts.length > 1 ? `${parts[parts.length - 1]}.${parts.slice(0, -1).map((p) => p[0]).join('')}`.replace(/[^a-z0-9._-]/g, '').slice(0, 40) : (parts[0] || '').replace(/[^a-z0-9._-]/g, '').slice(0, 40);
        });
        user.addEventListener('input', () => { user.dataset.touched = '1'; });
      },
      onSubmit: async (form, dlg) => {
        const f = form.elements;
        const input = {
          full_name: f.full_name.value.trim(),
          username: f.username.value.trim().toLowerCase(),
          role: f.role.value,
          password: f.password.value,
          must_change_password: f.must_change_password.checked,
        };
        if (!fieldError(form, 'full_name', input.full_name ? '' : 'Nhập họ tên.')) return;
        if (!fieldError(form, 'username', USERNAME_RULE.test(input.username) ? '' : 'Tên đăng nhập 3–40 ký tự: chữ thường không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.')) return;
        if (!fieldError(form, 'password', input.password.length >= KN.config.minPassword ? '' : `Mật khẩu cần ít nhất ${KN.config.minPassword} ký tự.`)) return;
        try {
          const u = await KN.api.users.create(input);
          dlg.close();
          toast('good', `Đã tạo tài khoản ${u.username}. Gửi cho người dùng: tên đăng nhập "${u.username}", mật khẩu "${input.password}".`, 12000);
          await load(root);
        } catch (e) {
          if (/tên đăng nhập|đã có/i.test(e.message)) fieldError(form, 'username', e.message);
          else if (/mật khẩu/i.test(e.message)) fieldError(form, 'password', e.message);
          else toast('critical', e.message, 6500);
        }
      },
    });
  }

  function openEdit(root, u) {
    const self = u.id === me();
    KN.ui.modal({
      title: `Sửa tài khoản ${u.username}`,
      body: html`
        <div class="field"><label for="eu-name">Họ tên</label><input id="eu-name" name="full_name" value="${u.full_name || ''}" maxlength="120" required><div class="field-error" data-err="full_name"></div></div>
        <div class="field"><label for="eu-role">Vai trò</label><select id="eu-role" name="role" ${self ? 'disabled' : ''}>${roleOptions(u.role)}</select>
          ${self ? html`<div class="help">Không tự đổi vai trò của chính mình.</div>` : ''}</div>
        <label class="check"><input type="checkbox" name="is_active" ${u.is_active ? 'checked' : ''} ${self ? 'disabled' : ''}> Cho phép đăng nhập (bỏ chọn để khóa tài khoản)</label>
        ${self ? '' : html`<p class="muted small">Khóa tài khoản: người đó bị đăng xuất ngay trên mọi thiết bị; dữ liệu họ đã ghi vẫn giữ nguyên.</p>`}`,
      footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">Lưu</button>`,
      onSubmit: async (form, dlg) => {
        const f = form.elements;
        const patch = { full_name: f.full_name.value.trim() };
        if (!fieldError(form, 'full_name', patch.full_name ? '' : 'Nhập họ tên.')) return;
        if (!self) {
          if (f.role.value !== u.role) patch.role = f.role.value;
          if (f.is_active.checked !== u.is_active) patch.is_active = f.is_active.checked;
        }
        try {
          const saved = await KN.api.users.update(u.id, patch);
          dlg.close();
          toast('good', `Đã lưu tài khoản ${saved.username}.`);
          if (self) await KN.api.updateProfile(saved.full_name).catch(() => {});
          await load(root);
        } catch (e) {
          toast('critical', e.message, 6500);
        }
      },
    });
  }

  function openPassword(root, u) {
    KN.ui.modal({
      title: `Đặt lại mật khẩu cho ${u.username}`,
      body: html`
        <p>Dùng khi người dùng quên mật khẩu. Người đó bị đăng xuất trên mọi thiết bị và đăng nhập lại bằng mật khẩu mới.</p>
        <div class="field"><label for="rp-pass">Mật khẩu tạm mới</label>
          <div class="inline-input"><input id="rp-pass" name="password" class="mono" maxlength="72" value="${randomPassword()}" autocomplete="off" required><button type="button" class="btn" data-gen>${icon('refresh')}Tạo khác</button></div>
          <div class="field-error" data-err="password"></div></div>
        <label class="check"><input type="checkbox" name="must_change_password" checked> Bắt đổi mật khẩu ở lần đăng nhập tới</label>`,
      footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon('lock')}Đặt lại mật khẩu</button>`,
      onMount: (dlg) => {
        dlg.querySelector('[data-gen]').addEventListener('click', () => { dlg.querySelector('#rp-pass').value = randomPassword(); });
      },
      onSubmit: async (form, dlg) => {
        const f = form.elements;
        if (!fieldError(form, 'password', f.password.value.length >= KN.config.minPassword ? '' : `Mật khẩu cần ít nhất ${KN.config.minPassword} ký tự.`)) return;
        try {
          await KN.api.users.resetPassword(u.id, f.password.value, f.must_change_password.checked);
          dlg.close();
          toast('good', `Đã đặt lại mật khẩu cho ${u.username}: "${f.password.value}".`, 12000);
          await load(root);
        } catch (e) {
          fieldError(form, 'password', e.message);
        }
      },
    });
  }

  async function remove(root, u) {
    const ok = await confirmBox({
      title: `Xóa tài khoản ${u.username}?`,
      message: html`<p>${u.full_name || u.username} không đăng nhập được nữa. Giao dịch người này đã ghi vẫn giữ nguyên trong sổ.</p><p class="muted small">Chỉ tạm ngừng? Dùng “Sửa” → bỏ chọn “Cho phép đăng nhập” để khóa thay vì xóa.</p>`,
      confirmText: 'Xóa tài khoản',
      danger: true,
    });
    if (!ok) return;
    try {
      await KN.api.users.remove(u.id);
      toast('good', `Đã xóa tài khoản ${u.username}.`);
      await load(root);
    } catch (e) {
      toast('critical', e.message, 6500);
    }
  }

  KN.pages.users = {
    title: 'Người dùng',
    render() {
      if (!KN.api.can.admin()) {
        return html`<section class="card">${empty('Chỉ quản trị viên', 'Trang này dành cho quản trị viên để tạo và quản lý tài khoản.', html`<a class="btn" href="#/">${icon('arrowLeft')}Về Tổng quan</a>`)}</section>`;
      }
      return html`
        <section class="card">
          <header class="card-head wrap">
            <div><h2>${icon('users')}Tài khoản người dùng</h2><div class="card-sub">Mỗi người một tài khoản để nhật ký ghi đúng người thực hiện.</div></div>
            <button type="button" class="btn btn-primary" data-user="new">${icon('userPlus')}Thêm người dùng</button>
          </header>
          <div data-slot="users">${table()}</div>
        </section>`;
    },
    mount(root) {
      if (!KN.api.can.admin()) return;
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-user]');
        if (!b || b.disabled) return;
        const act = b.dataset.user;
        if (act === 'new') { openCreate(root); return; }
        const u = (list || []).find((x) => x.id === b.dataset.id);
        if (!u) return;
        if (act === 'edit') openEdit(root, u);
        else if (act === 'password') openPassword(root, u);
        else if (act === 'delete') remove(root, u);
      });
      load(root);
    },
    // dữ liệu kho thay đổi không ảnh hưởng danh sách tài khoản
    update() {},
  };
})();
