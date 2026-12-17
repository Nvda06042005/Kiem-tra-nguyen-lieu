/* KovaNano — Trang Cài đặt & sao lưu */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox } = KN.ui;

  function dataCard() {
    const st = KN.store;
    const admin = KN.api.can.admin();
    const last = KN.app.lastBackupAt();
    return html`
      <dl class="kv cols-2">
        <div><dt>Nơi lưu</dt><dd>PostgreSQL trên máy chủ (Supabase) — mọi máy dùng chung, cập nhật tức thì</dd></div>
        <div><dt>Số liệu</dt><dd>${st.tanks().length} bồn · ${st.materials().length} nguyên liệu · ${fmt.n(st.txAll().length, 0)} giao dịch</dd></div>
        <div><dt>Sao lưu gần nhất (trên máy này)</dt><dd>${last ? fmt.dt(last) : html`<span class="text-warning">Chưa sao lưu</span>`}</dd></div>
        <div><dt>Nhật ký thay đổi</dt><dd>Máy chủ ghi lại mọi lần thêm/sửa/xóa kèm người thực hiện</dd></div>
      </dl>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="backup">${icon('download')}Sao lưu (tải file .json)</button>
        ${admin ? html`<button type="button" class="btn" data-act="import">${icon('upload')}Khôi phục từ file sao lưu…</button>
        <input type="file" id="st-import" accept=".json,application/json" hidden>` : ''}
      </div>
      <p class="muted small">File sao lưu chứa toàn bộ cấu hình bồn, nguyên liệu và giao dịch — nên tải định kỳ và cất ở nơi an toàn.
        ${admin ? html`Khôi phục sẽ <strong>thay thế toàn bộ</strong> dữ liệu trên máy chủ cho mọi máy (khôi phục nhầm vẫn đưa về được bằng lệnh ở trang <a href="#/account">Tài khoản &amp; máy chủ</a>).` : 'Chỉ quản trị viên khôi phục được từ file sao lưu.'}</p>`;
  }

  KN.pages.settings = {
    title: 'Cài đặt & sao lưu',
    render() {
      const s = KN.store.settings;
      const admin = KN.api.can.admin();
      const hours = Array.from({ length: 24 }, (_, h) => h);
      const dark = document.documentElement.dataset.theme === 'dark';
      const lockNote = admin
        ? html`<p class="muted small scope-note">${icon('cloud')} Thông số dùng chung cho mọi máy trong nhà máy.</p>`
        : html`<p class="muted small scope-note">${icon('lock')} Thông số dùng chung — chỉ quản trị viên đổi được.</p>`;
      return html`
        <div class="grid-2">
          <section class="card">
            <header class="card-head"><h2>Thông tin chung</h2></header>
            <form data-form="general" novalidate autocomplete="off">
              ${lockNote}
              <fieldset class="plain" ${admin ? '' : 'disabled'}>
                <div class="field"><label for="st-plant">Tên nhà máy / xưởng</label><input id="st-plant" name="plantName" value="${s.plantName || ''}" maxlength="80"><div class="help">Hiển thị trên đầu trang và trong file Excel.</div></div>
                ${admin ? html`<div class="btn-row"><button type="submit" class="btn btn-primary">Lưu</button></div>` : ''}
              </fieldset>
            </form>
            <fieldset class="seg-field">
              <legend>Giao diện (trên máy này)</legend>
              <div class="segmented">
                <label class="seg"><input type="radio" name="theme" value="light" ${dark ? '' : 'checked'}><span>${icon('sun')}Sáng</span></label>
                <label class="seg"><input type="radio" name="theme" value="dark" ${dark ? 'checked' : ''}><span>${icon('moon')}Tối</span></label>
              </div>
            </fieldset>
          </section>
          <section class="card">
            <header class="card-head"><h2>Thông số tính toán</h2></header>
            <form data-form="calc" novalidate autocomplete="off">
              ${lockNote}
              <fieldset class="plain" ${admin ? '' : 'disabled'}>
                <div class="form-grid">
                  <div class="field"><label for="st-win">Số ngày tính TB tiêu thụ</label>
                    <select id="st-win" name="avgWindowDays">${[7, 14, 21, 28, 30, 60, 90].map((d) => html`<option value="${d}" ${s.avgWindowDays === d ? 'selected' : ''}>${d} ngày</option>`)}</select>
                    <div class="help">Dùng cho số ngày đủ dùng và điểm cần nạp.</div></div>
                  <div class="field"><label for="st-hour">Ngày sản xuất bắt đầu lúc</label>
                    <select id="st-hour" name="dayStartHour">${hours.map((h) => html`<option value="${h}" ${s.dayStartHour === h ? 'selected' : ''}>${KN.ui.pad(h)}:00${h === 0 ? ' (nửa đêm)' : ''}</option>`)}</select>
                    <div class="help">Giao dịch trước giờ này được tính vào ngày hôm trước.</div></div>
                  <div class="field"><label for="st-tol">Ngưỡng cảnh báo chênh lệch đo (%)</label>
                    <input id="st-tol" name="varianceTolPct" type="text" inputmode="decimal" value="${KN.forms.fnum(s.varianceTolPct)}">
                    <div class="help">Cảnh báo khi số đo lệch so với sổ sách từ mức này trở lên.</div><div class="field-error" data-err="varianceTolPct"></div></div>
                  <div class="field"><label for="st-warn">Cảnh báo sắp hết trước (ngày)</label>
                    <input id="st-warn" name="forecastWarnDays" type="text" inputmode="decimal" value="${KN.forms.fnum(s.forecastWarnDays)}">
                    <div class="help">Hiện ở Tổng quan khi số ngày đủ dùng ít hơn hoặc bằng mức này.</div><div class="field-error" data-err="forecastWarnDays"></div></div>
                </div>
                ${admin ? html`<div class="btn-row"><button type="submit" class="btn btn-primary">Lưu thông số</button></div>` : ''}
              </fieldset>
            </form>
          </section>
        </div>
        <section class="card">
          <header class="card-head"><h2>Dữ liệu & sao lưu</h2></header>
          <div data-slot="data">${dataCard()}</div>
        </section>`;
    },
    mount(root) {
      const st = KN.store;
      root.querySelector('[data-form="general"]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target.elements;
        try {
          await st.saveSettings({ plantName: f.plantName.value.trim() || 'KovaNano' });
          toast('good', 'Đã lưu thông tin chung.');
        } catch (err) {
          toast('critical', err.message, 6500);
        }
      });
      root.querySelectorAll('[name="theme"]').forEach((r) => r.addEventListener('change', () => KN.app.applyTheme(r.value, true)));
      root.querySelector('[data-form="calc"]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        const f = form.elements;
        const tol = C.parseNumber(f.varianceTolPct.value);
        const warn = C.parseNumber(f.forecastWarnDays.value);
        let bad = false;
        const err = (n, m) => { form.querySelector(`[data-err="${n}"]`).textContent = m || ''; f[n].setAttribute('aria-invalid', m ? 'true' : 'false'); if (m) bad = true; };
        err('varianceTolPct', tol > 0 && tol <= 50 ? '' : 'Nhập số trong khoảng 0,1 – 50.');
        err('forecastWarnDays', warn >= 0 && warn <= 60 ? '' : 'Nhập số trong khoảng 0 – 60.');
        if (bad) { form.querySelector('[aria-invalid="true"]').focus(); return; }
        try {
          await st.saveSettings({ avgWindowDays: +f.avgWindowDays.value, dayStartHour: +f.dayStartHour.value, varianceTolPct: tol, forecastWarnDays: warn });
          toast('good', 'Đã lưu thông số tính toán.');
        } catch (er) {
          toast('critical', er.message, 6500);
        }
      });

      root.addEventListener('change', async (e) => {
        if (e.target.id !== 'st-import') return;
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        let obj;
        try {
          obj = JSON.parse(await file.text());
        } catch {
          toast('critical', 'File không đọc được (không phải JSON hợp lệ).');
          return;
        }
        let parsed;
        try {
          parsed = st.parseBackup(obj);
        } catch (er) {
          toast('critical', er.message);
          return;
        }
        const ok = await confirmBox({
          title: 'Khôi phục từ file sao lưu?',
          message: html`<p>File <strong>${file.name}</strong> — sao lưu lúc ${obj.exportedAt ? fmt.dt(obj.exportedAt) : '—'}: ${parsed.tanks.length} bồn, ${parsed.materials.length} nguyên liệu, ${fmt.n(parsed.tx.length, 0)} giao dịch${parsed.demo ? ` (bỏ ${fmt.n(parsed.demo, 0)} giao dịch mẫu của bản cũ)` : ''}.</p>
            <p>Toàn bộ dữ liệu hiện tại trên máy chủ sẽ bị <strong>thay thế</strong> — mọi máy đều thấy dữ liệu của file này. Nên tải file sao lưu dữ liệu hiện tại trước.</p>`,
          confirmText: 'Khôi phục',
          danger: true,
        });
        if (!ok) return;
        try {
          const r = await st.importData(obj);
          toast('good', `Đã khôi phục ${r.tanks} bồn, ${r.materials} nguyên liệu, ${fmt.n(r.tx, 0)} giao dịch${r.dropped ? ` (bỏ qua ${r.dropped} dòng lỗi)` : ''}.`, 6500);
        } catch (er) {
          toast('critical', 'Không khôi phục được: ' + er.message, 8000);
        }
      });

      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (b && b.dataset.act === 'import') root.querySelector('#st-import').click();
      });
    },
    update(root) {
      const slot = root.querySelector('[data-slot="data"]');
      if (slot && slot.isConnected) slot.innerHTML = String(dataCard());
    },
  };
})();
