/*
 * KovaNano — Màn hình trước khi vào ứng dụng: đăng nhập / đăng ký, chờ cấp quyền, lỗi kết nối.
 * Hiện khi KN.cloud.state.phase là init, signed-out, loading, pending hoặc error.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon } = KN.ui;

  const ui = { mode: 'in', msg: null, email: '' }; // msg: { tone: 'critical' | 'good' | 'info', text }
  let root = null;
  let shownPhase = null;

  /* Ba bồn minh họa (kiểu màn hình điều khiển) cho phần giới thiệu */
  const SAMPLE = [
    { code: '101', pct: 72, status: 'ok', w: 92, g: { shape: 'vcyl', D: 2400, H: 3000, bottom: 'cone', coneH: 900, coneD: 160 } },
    { code: '108', pct: 17, status: 'low', w: 84, g: { shape: 'vcyl', D: 2000, H: 2600, bottom: 'ellip21' } },
    { code: '122', pct: 46, status: 'ok', w: 150, g: { shape: 'hcyl', D: 1200, L: 2500, heads: 'ellip21' } },
  ];
  function sampleTank(s) {
    const geo = C.geometry(s.g);
    const m = { geo, tank: { code: s.code }, hasData: true, status: s.status, pct: s.pct, heightMm: geo.heightAt((geo.capacityL * s.pct) / 100) };
    return html`<div class="gate-tank">${KN.charts.tankSvg(m, { w: s.w, h: 128 })}<span class="led"><b>${fmt.fixed(s.pct, 1)}</b><i>%</i></span></div>`;
  }

  function art() {
    return html`
      <div class="gate-art">
        <div class="gate-brand">
          <span class="brand-mark" aria-hidden="true">${icon('droplet')}</span>
          <div><div class="brand-name">KovaNano</div><div class="brand-sub">Quản lý bồn nguyên liệu</div></div>
        </div>
        <div>
          <p class="gate-headline">Mức bồn, tồn kho và tiêu thụ nguyên liệu — cập nhật tức thì trên mọi máy.</p>
          <p class="gate-lead">Dữ liệu dùng chung lưu trong PostgreSQL (Supabase). Mỗi lần nạp, xuất dùng hay đo kiểm hiện ngay trên các màn hình khác trong nhà máy.</p>
          <ul class="gate-feats">
            <li>${icon('check')}<span>Mức bồn theo % dung tích, thể tích và khối lượng, hiển thị kiểu màn hình điều khiển</span></li>
            <li>${icon('check')}<span>Lịch sử nạp, tiêu thụ theo ngày, dự báo ngày hết và điểm cần nạp</span></li>
            <li>${icon('check')}<span>Phân quyền theo vai trò: Quản trị · Vận hành · Chỉ xem</span></li>
          </ul>
        </div>
        <div class="gate-tanks" aria-hidden="true">${SAMPLE.map(sampleTank)}</div>
      </div>`;
  }

  function msgBox() {
    if (!ui.msg) return html`<div class="gate-msg" data-slot="gate-msg"></div>`;
    const ic = { critical: 'octagon', good: 'check', info: 'info', warning: 'alert' }[ui.msg.tone] || 'info';
    return html`<div class="gate-msg callout tone-${ui.msg.tone}" data-slot="gate-msg" role="${ui.msg.tone === 'critical' ? 'alert' : 'status'}">${icon(ic)}<div>${ui.msg.text}</div></div>`;
  }

  function form() {
    const up = ui.mode === 'up';
    return html`
      <div class="gate-card">
        <h1 class="sr-only">KovaNano — Quản lý bồn nguyên liệu</h1>
        <h2>${up ? 'Tạo tài khoản' : 'Đăng nhập'}</h2>
        <p class="lead">${up ? 'Sau khi đăng ký, quản trị viên cấp quyền thì bạn mới xem được dữ liệu chung.' : 'Dùng tài khoản được cấp để làm việc với dữ liệu chung của nhà máy.'}</p>
        <div class="gate-tabs" role="group" aria-label="Chọn đăng nhập hoặc đăng ký">
          <button type="button" class="gate-tab" aria-pressed="${String(!up)}" data-gate="mode-in">Đăng nhập</button>
          <button type="button" class="gate-tab" aria-pressed="${String(up)}" data-gate="mode-up">Đăng ký</button>
        </div>
        ${msgBox()}
        <form data-gate-form novalidate>
          ${up ? html`<div class="field"><label for="g-name">Họ tên</label><div class="input-icon">${icon('user')}<input id="g-name" name="name" autocomplete="name" maxlength="80"></div></div>` : ''}
          <div class="field">
            <label for="g-email">Email</label>
            <div class="input-icon">${icon('mail')}<input id="g-email" name="email" type="email" inputmode="email" autocomplete="${up ? 'email' : 'username'}" value="${ui.email}" required aria-describedby="g-email-err"></div>
            <div class="field-error" id="g-email-err" data-err="email"></div>
          </div>
          <div class="field">
            <label for="g-pass">Mật khẩu</label>
            <div class="input-icon">${icon('lock')}<input id="g-pass" name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" required aria-describedby="g-pass-err${up ? ' g-pass-help' : ''}"></div>
            ${up ? html`<div class="help" id="g-pass-help">Ít nhất 8 ký tự, nên có cả chữ và số.</div>` : ''}
            <div class="field-error" id="g-pass-err" data-err="password"></div>
          </div>
          <button type="submit" class="btn btn-primary btn-lg btn-block" data-slot="gate-submit">${icon(up ? 'userPlus' : 'logIn')}<span>${up ? 'Tạo tài khoản' : 'Đăng nhập'}</span></button>
        </form>
        <div class="gate-or">hoặc</div>
        <button type="button" class="btn btn-block" data-gate="local">${icon('hardDrive')}Dùng trên máy này (không đồng bộ)</button>
        <p class="gate-note">Chế độ trên máy lưu dữ liệu trong trình duyệt này, dùng được khi mất mạng nhưng không chia sẻ với máy khác. Có thể đăng nhập lại bất cứ lúc nào trong mục Tài khoản &amp; đồng bộ.</p>
      </div>`;
  }

  function busy(text, sub) {
    return html`<div class="gate-card gate-busy" role="status"><span class="spinner" aria-hidden="true"></span><div><strong>${text}</strong>${sub ? html`<div class="muted small">${sub}</div>` : ''}</div></div>`;
  }

  function view(st) {
    if (st.phase === 'init') return busy('Đang kiểm tra đăng nhập…');
    if (st.phase === 'loading') return busy('Đang tải dữ liệu chung…', st.user ? st.user.email : '');
    const email = (st.user && st.user.email) || '';
    if (st.phase === 'pending') {
      return html`
        <div class="gate-card gate-state">
          <span class="gate-state-ic tone-warning">${icon('clock')}</span>
          <h2>Đang chờ cấp quyền</h2>
          <p>Tài khoản <strong>${email}</strong> đã đăng nhập nhưng chưa được quản trị viên cấp quyền xem dữ liệu chung.</p>
          <p class="muted small">Quản trị viên mở <strong>Tài khoản &amp; đồng bộ → Thành viên</strong> để cấp quyền cho bạn. Nếu đây là tài khoản quản trị đầu tiên, chạy lệnh sau trong SQL Editor của Supabase:</p>
          <code class="code-block">select public.kovanano_grant('${email}', 'admin');</code>
          ${msgBox()}
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-gate="retry">${icon('refresh')}Kiểm tra lại</button>
            <button type="button" class="btn" data-gate="local">${icon('hardDrive')}Dùng trên máy này</button>
            <button type="button" class="btn btn-ghost" data-gate="signout">${icon('logOut')}Đăng xuất</button>
          </div>
        </div>`;
    }
    if (st.phase === 'error') {
      const schema = st.errorKind === 'schema';
      return html`
        <div class="gate-card gate-state">
          <span class="gate-state-ic tone-critical">${icon(schema ? 'database' : 'cloudOff')}</span>
          <h2>${schema ? 'Cơ sở dữ liệu chưa được cài đặt' : 'Không mở được dữ liệu chung'}</h2>
          <p>${st.error || 'Lỗi không xác định.'}</p>
          ${schema ? html`
            <ol class="steps small">
              <li>Mở Supabase → <strong>SQL Editor</strong> của dự án.</li>
              <li>Dán toàn bộ nội dung file <code>${KN.cloud.MIGRATION}</code> rồi bấm <strong>Run</strong>.</li>
              <li>Cấp quyền quản trị cho tài khoản của bạn: <code>select public.kovanano_grant('${email || 'email-cua-ban@congty.vn'}', 'admin');</code></li>
              <li>Quay lại đây và bấm <strong>Thử lại</strong>.</li>
            </ol>` : ''}
          ${msgBox()}
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-gate="retry">${icon('refresh')}Thử lại</button>
            <button type="button" class="btn" data-gate="local">${icon('hardDrive')}Dùng trên máy này</button>
            ${st.user ? html`<button type="button" class="btn btn-ghost" data-gate="signout">${icon('logOut')}Đăng xuất</button>` : ''}
          </div>
        </div>`;
    }
    return form();
  }

  function drawMain(st, focus) {
    const main = root && root.querySelector('.gate-main');
    if (!main) return;
    main.innerHTML = view(st);
    shownPhase = st.phase;
    if (focus) {
      const el = main.querySelector(st.phase === 'signed-out' ? (ui.email ? '#g-pass' : '#g-email') : 'h2, [role="status"]');
      if (el) {
        if (!el.matches('input')) el.setAttribute('tabindex', '-1');
        el.focus({ preventScroll: true });
      }
    }
  }

  function showMsg(tone, text) {
    ui.msg = text ? { tone, text } : null;
    const box = root && root.querySelector('[data-slot="gate-msg"]');
    if (box) box.outerHTML = String(msgBox());
  }

  function setBusy(on) {
    const b = root && root.querySelector('[data-slot="gate-submit"]');
    if (!b) return;
    b.disabled = on;
    b.setAttribute('aria-busy', String(on));
    const up = ui.mode === 'up';
    b.innerHTML = on
      ? String(html`<span class="spinner" aria-hidden="true"></span><span>${up ? 'Đang tạo tài khoản…' : 'Đang đăng nhập…'}</span>`)
      : String(html`${icon(up ? 'userPlus' : 'logIn')}<span>${up ? 'Tạo tài khoản' : 'Đăng nhập'}</span>`);
  }

  async function submit(form) {
    const f = form.elements;
    const email = f.email.value.trim();
    const pass = f.password.value;
    ui.email = email;
    let first = null;
    const err = (name, text) => {
      const box = form.querySelector(`[data-err="${name}"]`);
      if (box) box.textContent = text || '';
      f[name].setAttribute('aria-invalid', text ? 'true' : 'false');
      if (text && !first) first = f[name];
    };
    err('email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'Nhập email hợp lệ, ví dụ ten@congty.vn.');
    err('password', pass.length >= 6 ? '' : 'Mật khẩu cần ít nhất 6 ký tự.');
    if (first) { first.focus(); return; }
    showMsg(null, '');
    setBusy(true);
    try {
      if (ui.mode === 'up') {
        const r = await KN.cloud.signUp(email, pass, f.name ? f.name.value : '');
        if (r && r.confirmEmail) {
          ui.mode = 'in';
          ui.msg = { tone: 'good', text: `Đã tạo tài khoản và gửi thư xác nhận tới ${email}. Mở thư, bấm liên kết xác nhận rồi đăng nhập tại đây.` };
          drawMain(KN.cloud.state, true);
        }
      } else {
        await KN.cloud.signIn(email, pass);
      }
    } catch (e) {
      showMsg('critical', e.message);
      const p = root && root.querySelector('#g-pass');
      if (p) { p.value = ''; p.focus(); }
    } finally {
      setBusy(false);
    }
  }

  async function act(name, btn) {
    if (btn) btn.disabled = true;
    try {
      if (name === 'mode-in' || name === 'mode-up') {
        const em = root.querySelector('#g-email');
        if (em) ui.email = em.value.trim();
        ui.mode = name === 'mode-up' ? 'up' : 'in';
        ui.msg = null;
        drawMain(KN.cloud.state, true);
      } else if (name === 'local') {
        await KN.cloud.useLocal();
      } else if (name === 'retry') {
        ui.msg = null;
        await KN.cloud.retry();
      } else if (name === 'signout') {
        ui.msg = null;
        await KN.cloud.signOut();
      }
    } catch (e) {
      showMsg('critical', e.message);
    } finally {
      if (btn && btn.isConnected) btn.disabled = false;
    }
  }

  /** Vẽ màn hình chờ/đăng nhập vào phần tử el theo trạng thái kết nối st. */
  function render(el, st) {
    if (root !== el || !el.querySelector('.gate')) {
      root = el;
      el.innerHTML = html`<div class="gate">${art()}<main class="gate-main" id="gate-main" tabindex="-1"></main></div>`;
      if (!el.dataset.bound) {
        el.dataset.bound = '1';
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-gate]');
          if (b && !b.disabled) act(b.dataset.gate, b);
        });
        el.addEventListener('submit', (e) => {
          if (!e.target.matches('[data-gate-form]')) return;
          e.preventDefault();
          submit(e.target);
        });
      }
      shownPhase = null;
    }
    if (st.notice && st.notice !== ui.notice) { // báo một lần, vd. liên kết xác nhận email hết hạn
      ui.notice = st.notice;
      ui.msg = { tone: 'warning', text: st.notice };
      if (st.phase === shownPhase) showMsg('warning', st.notice);
    }
    if (st.phase !== shownPhase || st.phase === 'error') drawMain(st, shownPhase != null || st.phase === 'signed-out');
  }

  KN.gate = { render };
})();
