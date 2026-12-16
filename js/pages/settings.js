/* KovaNano — Trang Cài đặt & dữ liệu */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox } = KN.ui;

  const MODE_TEXT = {
    idb: 'IndexedDB của trình duyệt (bền vững, dung lượng lớn)',
    ls: 'localStorage của trình duyệt (dung lượng giới hạn ~5 MB)',
    memory: 'Bộ nhớ tạm — dữ liệu sẽ mất khi đóng trang!',
    cloud: 'Dữ liệu dùng chung — PostgreSQL trên Supabase (đồng bộ tức thì giữa các máy đã đăng nhập tài khoản được cấp quyền)',
  };

  function dataCard(info) {
    const st = KN.store;
    const s = st.settings;
    const demoN = st.txAll().filter((x) => x.demo).length;
    const legacy = st.legacyDetect();
    const source = st.shared ? 'trong kho Supabase dùng chung' : 'trên trình duyệt này';
    return html`
      <dl class="kv cols-2">
        <div><dt>Nơi lưu</dt><dd>${MODE_TEXT[info.mode] || info.mode}</dd></div>
        ${st.shared ? '' : html`
          <div><dt>Dung lượng đã dùng</dt><dd>${info.usage != null ? fmt.bytes(info.usage) : '—'}${info.quota ? html` <span class="muted">/ cho phép ${fmt.bytes(info.quota)}</span>` : ''}</dd></div>
          <div><dt>Bảo vệ khỏi tự xóa</dt><dd>${info.persisted == null ? '—' : info.persisted ? 'Đã bật (trình duyệt không tự xóa khi thiếu dung lượng)' : 'Chưa được cấp — vẫn nên sao lưu định kỳ'}</dd></div>`}
        <div><dt>Số liệu</dt><dd>${st.tanks().length} bồn · ${st.materials().length} nguyên liệu · ${fmt.n(info.txCount, 0)} giao dịch${demoN ? html` <span class="muted">(${fmt.n(demoN, 0)} giao dịch mẫu)</span>` : ''}</dd></div>
        <div><dt>Sao lưu gần nhất</dt><dd>${s.lastBackupAt ? fmt.dt(s.lastBackupAt) : html`<span class="text-warning">Chưa sao lưu</span>`}</dd></div>
      </dl>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="backup">${icon('download')}Sao lưu (tải file .json)</button>
        <button type="button" class="btn" data-act="import">${icon('upload')}Khôi phục từ file sao lưu…</button>
        <input type="file" id="st-import" accept=".json,application/json" hidden>
      </div>
      <p class="muted small">File sao lưu chứa toàn bộ cấu hình bồn, nguyên liệu và giao dịch. Khôi phục sẽ <strong>thay thế toàn bộ</strong> dữ liệu hiện có ${source}.</p>

      ${legacy && !st.shared ? html`
        <h3 class="sub-head">Dữ liệu phiên bản cũ</h3>
        <p>Tìm thấy ${legacy.tanks.length} bồn và ${legacy.history.length} dòng lịch sử của phiên bản cũ trên trình duyệt này. Nhập vào sẽ tạo tồn đầu kỳ và các lần xuất dùng tương ứng cho các bồn trùng mã (thay thế giao dịch hiện có của các bồn đó).</p>
        <div class="btn-row"><button type="button" class="btn" data-action="legacy-import">${icon('database')}Nhập dữ liệu phiên bản cũ</button></div>` : ''}

      <h3 class="sub-head">Dữ liệu mẫu</h3>
      <div class="btn-row">
        ${demoN ? html`<button type="button" class="btn" data-act="clear-demo">${icon('trash')}Xóa ${fmt.n(demoN, 0)} giao dịch mẫu (giữ bồn & nguyên liệu)</button>` : ''}
        <button type="button" class="btn btn-ghost" data-act="load-demo">${icon('rotate')}Nạp lại dữ liệu mẫu</button>
      </div>
      <p class="muted small">Dữ liệu mẫu: 26 bồn (101–126, gồm FM112, FM124, FM126) với 35 ngày giao dịch giả lập để chạy thử. “Nạp lại” sẽ thay toàn bộ dữ liệu hiện có.</p>

      <h3 class="sub-head text-critical">Bắt đầu lại từ đầu</h3>
      <div class="btn-row"><button type="button" class="btn btn-danger-ghost" data-act="reset">${icon('trash')}Xóa toàn bộ dữ liệu, tạo 26 bồn trống</button></div>
      ${st.shared ? html`<p class="muted small">${icon('shield')} Đây là dữ liệu chung của mọi máy. Bấm nhầm thì đưa được dữ liệu về như trước bằng lệnh trong SQL Editor của Supabase (xem trang <a href="#/sync">Dữ liệu chung</a>):<code class="code-block">select public.kovanano_rollback_to(now() - interval '30 minutes');</code></p>` : ''}`;
  }

  KN.pages.settings = {
    title: 'Cài đặt & dữ liệu',
    render() {
      const s = KN.store.settings;
      const hours = Array.from({ length: 24 }, (_, h) => h);
      const dark = document.documentElement.dataset.theme !== 'light';
      const sharedNote = KN.store.shared ? html`<p class="muted small">${icon('cloud')} Thông số này dùng chung cho mọi máy trong nhà máy.</p>` : '';
      return html`
        <div class="grid-2">
          <section class="card">
            <header class="card-head"><h2>Thông tin chung</h2></header>
            <form data-form="general" novalidate autocomplete="off">
              <div class="field"><label for="st-plant">Tên nhà máy / xưởng</label><input id="st-plant" name="plantName" value="${s.plantName || ''}" maxlength="80"><div class="help">Hiển thị trên đầu trang và trong file Excel.</div></div>
              <div class="field"><label for="st-op">Người thao tác mặc định (trên máy này)</label><input id="st-op" name="operator" value="${s.operator || ''}" maxlength="80"><div class="help">Tự điền vào ô “Người thực hiện” khi ghi giao dịch.</div></div>
              <fieldset class="seg-field">
                <legend>Giao diện (trên máy này)</legend>
                <div class="segmented">
                  <label class="seg"><input type="radio" name="theme" value="dark" ${dark ? 'checked' : ''}><span>${icon('moon')}Tối</span></label>
                  <label class="seg"><input type="radio" name="theme" value="light" ${dark ? '' : 'checked'}><span>${icon('sun')}Sáng</span></label>
                </div>
              </fieldset>
              <div class="btn-row"><button type="submit" class="btn btn-primary">Lưu</button></div>
            </form>
          </section>
          <section class="card">
            <header class="card-head"><h2>Thông số tính toán</h2></header>
            <form data-form="calc" novalidate autocomplete="off">
              ${sharedNote}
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
              <div class="btn-row"><button type="submit" class="btn btn-primary">Lưu thông số</button></div>
            </form>
          </section>
        </div>
        <section class="card">
          <header class="card-head"><h2>Dữ liệu & sao lưu</h2></header>
          <div data-slot="data"><p class="muted">Đang đọc thông tin lưu trữ…</p></div>
        </section>`;
    },
    mount(root) {
      const st = KN.store;
      const drawData = async () => {
        const info = await st.storageInfo();
        const slot = root.querySelector('[data-slot="data"]');
        if (slot && slot.isConnected) slot.innerHTML = dataCard(info);
      };
      this._draw = drawData;

      root.querySelector('[data-form="general"]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target.elements;
        const patch = { operator: f.operator.value.trim(), plantName: f.plantName.value.trim() || 'KovaNano' };
        KN.app.applyTheme(f.theme.value);
        try {
          await st.saveSettings(patch);
          toast('good', 'Đã lưu thông tin chung.');
        } catch (err) {
          toast('critical', err.message, 6500);
        }
      });
      root.querySelectorAll('[name="theme"]').forEach((r) => r.addEventListener('change', () => KN.app.applyTheme(r.value)));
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
        } catch (err) {
          toast('critical', err.message, 6500);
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
        if (!obj || obj.app !== 'KovaNano-TMS') { toast('critical', 'File không phải bản sao lưu của hệ thống này.'); return; }
        const ok = await confirmBox({
          title: 'Khôi phục từ file sao lưu?',
          message: html`<p>File <strong>${file.name}</strong> — sao lưu lúc ${obj.exportedAt ? fmt.dt(obj.exportedAt) : '—'}: ${(obj.tanks || []).length} bồn, ${(obj.materials || []).length} nguyên liệu, ${fmt.n((obj.tx || []).length, 0)} giao dịch.</p><p>Toàn bộ dữ liệu hiện tại ${st.shared ? 'trong kho Supabase dùng chung' : 'trên trình duyệt này'} sẽ bị <strong>thay thế</strong>.</p>`,
          confirmText: 'Khôi phục',
          danger: true,
        });
        if (!ok) return;
        try {
          const r = await st.importData(obj);
          toast('good', `Đã khôi phục ${r.tanks} bồn, ${r.materials} nguyên liệu, ${fmt.n(r.tx, 0)} giao dịch${r.dropped ? ` (bỏ qua ${r.dropped} dòng lỗi)` : ''}.`);
        } catch (err) {
          toast('critical', err.message);
        }
      });

      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'import') {
          root.querySelector('#st-import').click();
        } else if (act === 'clear-demo') {
          const ok = await confirmBox({ title: 'Xóa giao dịch mẫu?', message: `Xóa mọi giao dịch mẫu ${st.shared ? 'trong kho Supabase dùng chung' : 'trên trình duyệt này'}. Cấu hình bồn và nguyên liệu vẫn dùng được.`, confirmText: 'Xóa giao dịch mẫu', danger: true });
          if (!ok) return;
          const n = await st.clearDemoTx();
          toast('good', `Đã xóa ${fmt.n(n, 0)} giao dịch mẫu.`);
        } else if (act === 'load-demo') {
          const ok = await confirmBox({ title: 'Nạp lại dữ liệu mẫu?', message: `Dữ liệu mẫu sẽ thay thế toàn bộ dữ liệu hiện tại ${st.shared ? 'trong kho Supabase dùng chung' : 'trên trình duyệt này'}. Hãy sao lưu trước nếu cần giữ lại.`, confirmText: 'Nạp dữ liệu mẫu', danger: true });
          if (!ok) return;
          await st.seed(true);
          toast('good', 'Đã nạp dữ liệu mẫu.');
        } else if (act === 'reset') {
          const ok = await confirmBox({ title: 'Xóa toàn bộ dữ liệu?', message: html`<p>Thao tác này xóa bồn, nguyên liệu và giao dịch ${st.shared ? 'trong kho Supabase dùng chung' : 'trên trình duyệt này'}, rồi tạo lại 26 bồn trống (101–126) để bạn cấu hình.</p>${st.shared ? html`<p><strong>Mọi máy đều mất dữ liệu này.</strong> Muốn lấy lại phải chạy lệnh trên Supabase — hãy sao lưu trước.</p>` : html`<p><strong>Không thể hoàn tác.</strong> Hãy sao lưu trước.</p>`}`, confirmText: 'Xóa toàn bộ', danger: true });
          if (!ok) return;
          await st.seed(false);
          toast('good', 'Đã xóa toàn bộ dữ liệu.');
        }
      });
      drawData();
    },
    update() { if (this._draw) this._draw(); },
  };
})();
