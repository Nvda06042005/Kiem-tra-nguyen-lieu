/* KovaNano — Trang Cài đặt & sao lưu (không có trên menu; mở bằng địa chỉ #/settings) */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, toast, confirmBox } = KN.ui;

  function dataCard() {
    const st = KN.store;
    const admin = KN.api.can.admin();
    return html`
      <dl class="kv cols-2">
        <div><dt>Nơi lưu</dt><dd>PostgreSQL trên máy chủ (Supabase) — mọi máy dùng chung, cập nhật tức thì</dd></div>
        <div><dt>Số liệu</dt><dd>${st.tanksSorted().length} bồn · ${fmt.n(st.txAll().length, 0)} giao dịch</dd></div>
        <div><dt>Sao lưu tự động</dt><dd>Máy chủ tự sao lưu toàn bộ dữ liệu mỗi ngày</dd></div>
        <div><dt>Nhật ký thay đổi</dt><dd>Máy chủ ghi lại mọi lần thêm/sửa/xóa kèm người thực hiện</dd></div>
      </dl>
      <div class="btn-row">
        <button type="button" class="btn" data-action="backup">${icon('download')}Tải file sao lưu (.json)</button>
        ${admin ? html`<button type="button" class="btn" data-act="import">${icon('upload')}Khôi phục từ file sao lưu…</button>
        <input type="file" id="st-import" accept=".json,application/json" hidden>` : ''}
      </div>
      <p class="muted small">File sao lưu chứa toàn bộ cấu hình bồn và giao dịch.
        ${admin ? html`Khôi phục sẽ <strong>thay thế toàn bộ</strong> dữ liệu trên máy chủ cho mọi máy.` : 'Chỉ quản trị viên khôi phục được từ file sao lưu.'}</p>`;
  }

  /* ---------------- Bản sao lưu tự động trên máy chủ ---------------- */
  let serverList = null; // { backups, keep, max_mb, min_keep } | { error } | null (đang tải)
  /** Danh sách dài (giữ tới 365 bản): hiện trước chừng này bản mới nhất, bấm "Hiện tất cả" để xem hết */
  const FIRST_ROWS = 14;
  let showAll = false;
  const mb = (bytes) => `${fmt.n(bytes / 1048576, bytes >= 100 * 1048576 ? 0 : 1)} MB`;

  /** Bản sao lưu của máy chủ (dạng dòng như /api/data) → file sao lưu của trang (cùng dạng nút "Tải file sao lưu"). */
  function backupFile(d) {
    return { app: 'KovaNano-TMS', schema: KN.store.SCHEMA, exportedAt: d.createdAt, settings: d.settings || {}, ...window.KNDbMap.fromRows(d) };
  }

  function serverCard() {
    if (!KN.api.can.admin()) return html`<p class="muted">Máy chủ tự sao lưu toàn bộ dữ liệu mỗi ngày. Chỉ quản trị viên xem và khôi phục được các bản sao lưu.</p>`;
    if (!serverList) return html`<p class="muted">Đang tải danh sách bản sao lưu…</p>`;
    if (serverList.error) {
      return html`<div class="callout tone-warning">${icon('alert')}<div>Chưa tải được danh sách bản sao lưu: ${serverList.error}</div></div>
        <div class="btn-row"><button type="button" class="btn btn-sm" data-act="bk-reload">${icon('refresh')}Thử lại</button></div>`;
    }
    const list = serverList.backups;
    const keep = serverList.keep;
    const used = list.reduce((a, b) => a + (+b.stored_bytes || 0), 0);
    const cap = +serverList.max_mb > 0 ? +serverList.max_mb : 0;
    const shown = showAll ? list : list.slice(0, FIRST_ROWS);
    const oldest = list.length ? list[list.length - 1].day : null;
    return html`
      <p class="muted small">Mỗi ngày (giờ Việt Nam) máy chủ chụp toàn bộ dữ liệu một lần — lúc máy chủ chạy lần đầu trong ngày — và giữ
        ${keep >= 365 && keep % 365 === 0 ? `${keep / 365} năm (${fmt.n(keep, 0)} bản gần nhất)` : `${fmt.n(keep, 0)} bản gần nhất`}: khôi phục được về dữ liệu của bất kỳ ngày nào trong khoảng đó.</p>
      ${list.length ? html`<p class="small">Đang có <strong>${fmt.n(list.length, 0)}</strong> bản sao lưu, cũ nhất ngày ${fmt.dayKey(oldest)} ·
        dung lượng <strong>${mb(used)}</strong>${cap ? html` / giới hạn ${fmt.n(cap, 0)} MB` : ''}.</p>` : ''}
      ${cap && used > cap * 1048576 * 0.8 ? html`<div class="callout tone-warning">${icon('alert')}<div>Các bản sao lưu đã dùng gần hết giới hạn ${fmt.n(cap, 0)} MB —
        khi vượt, máy chủ bỏ bớt các bản cũ nhất (luôn giữ ít nhất ${fmt.n(serverList.min_keep || 30, 0)} bản gần nhất). Tải file các bản cũ cần giữ về máy.</div></div>` : ''}
      ${list.length
        ? html`<div class="table-wrap">
            <table class="data">
              <thead><tr><th scope="col">Sao lưu lúc</th><th scope="col" class="num">Mã bồn</th><th scope="col" class="num">Giao dịch</th><th scope="col" class="num">Dung lượng</th><th scope="col" class="actions"><span class="sr-only">Thao tác</span></th></tr></thead>
              <tbody>${shown.map((b) => html`<tr>
                <td>${fmt.dt(b.created_at)}</td>
                <td class="num">${fmt.n(b.tanks, 0)}</td><td class="num">${fmt.n(b.tx, 0)}</td>
                <td class="num">${fmt.n(Math.max(1, b.stored_bytes / 1024), 0)} KB</td>
                <td class="actions"><button type="button" class="btn btn-sm" data-act="bk-get" data-day="${b.day}">${icon('download')}Tải file</button>
                  <button type="button" class="btn btn-sm btn-danger-ghost" data-act="bk-restore" data-day="${b.day}">Khôi phục…</button></td>
              </tr>`)}</tbody>
            </table>
          </div>`
        : html`<p class="muted">Chưa có bản sao lưu nào — máy chủ tạo bản đầu tiên ít phút sau khi khởi động.</p>`}
      <div class="btn-row"><button type="button" class="btn" data-act="bk-now">${icon('cloudUp')}Sao lưu ngay trên máy chủ</button>
        ${list.length > FIRST_ROWS ? html`<button type="button" class="btn btn-ghost" data-act="bk-all" aria-expanded="${showAll ? 'true' : 'false'}">${showAll
          ? `Chỉ hiện ${FIRST_ROWS} bản mới nhất` : `Hiện tất cả ${fmt.n(list.length, 0)} bản`}</button>` : ''}</div>`;
  }

  /** Hỏi rồi khôi phục dữ liệu (file tải lên hoặc bản sao lưu của máy chủ): thay toàn bộ dữ liệu trên máy chủ trong một lần ghi. */
  async function restore(obj, source) {
    const st = KN.store;
    let parsed;
    try {
      parsed = st.parseBackup(obj);
    } catch (er) {
      toast('critical', er.message);
      return;
    }
    const ok = await confirmBox({
      title: 'Khôi phục dữ liệu?',
      message: html`<p>${source} — sao lưu lúc ${obj.exportedAt ? fmt.dt(obj.exportedAt) : '—'}: ${parsed.tanks.length} mã bồn, ${fmt.n(parsed.tx.length, 0)} giao dịch${parsed.demo ? ` (bỏ ${fmt.n(parsed.demo, 0)} giao dịch mẫu của bản cũ)` : ''}.</p>
        <p>Toàn bộ dữ liệu hiện tại trên máy chủ sẽ bị <strong>thay thế</strong> — mọi máy đều thấy dữ liệu này. Dữ liệu hiện tại vẫn còn trong bản sao lưu tự động của hôm nay và nhật ký thay đổi.</p>`,
      confirmText: 'Khôi phục',
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await st.importData(obj);
      toast('good', `Đã khôi phục ${r.tanks} mã bồn, ${fmt.n(r.tx, 0)} giao dịch${r.dropped ? ` (bỏ qua ${r.dropped} dòng lỗi)` : ''}.`, 6500);
    } catch (er) {
      toast('critical', 'Không khôi phục được: ' + er.message, 8000);
    }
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
                <div class="field"><label for="st-plant">Tên nhà máy / xưởng</label><input id="st-plant" name="plantName" value="${s.plantName || ''}" maxlength="80"><div class="help">Hiển thị trên tiêu đề tab trình duyệt và ở đầu các file Excel báo cáo.</div></div>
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
                  <div class="field"><label for="st-hour">Ngày sản xuất bắt đầu lúc</label>
                    <select id="st-hour" name="dayStartHour">${hours.map((h) => html`<option value="${h}" ${s.dayStartHour === h ? 'selected' : ''}>${KN.ui.pad(h)}:00${h === 0 ? ' (nửa đêm)' : ''}</option>`)}</select>
                    <div class="help">Giao dịch trước giờ này được tính vào ngày hôm trước.</div></div>
                  <div class="field"><label for="st-tol">Ngưỡng cảnh báo chênh lệch đo (%)</label>
                    <input id="st-tol" name="varianceTolPct" type="text" inputmode="decimal" value="${KN.forms.fnum(s.varianceTolPct)}">
                    <div class="help">Cảnh báo khi số đo lệch so với sổ sách từ mức này trở lên.</div><div class="field-error" data-err="varianceTolPct"></div></div>
                </div>
                ${admin ? html`<div class="btn-row"><button type="submit" class="btn btn-primary">Lưu thông số</button></div>` : ''}
              </fieldset>
            </form>
          </section>
        </div>
        <section class="card">
          <header class="card-head"><h2>Dữ liệu & sao lưu</h2></header>
          <div data-slot="data">${dataCard()}</div>
        </section>
        <section class="card">
          <header class="card-head"><h2>Sao lưu tự động trên máy chủ</h2></header>
          <div data-slot="server-backups">${serverCard()}</div>
        </section>`;
    },
    mount(root) {
      const st = KN.store;
      root.querySelector('[data-form="general"]').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target.elements;
        try {
          await st.saveSettings({ plantName: f.plantName.value.trim() || KN.ui.BRAND });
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
        let bad = false;
        const err = (n, m) => { form.querySelector(`[data-err="${n}"]`).textContent = m || ''; f[n].setAttribute('aria-invalid', m ? 'true' : 'false'); if (m) bad = true; };
        err('varianceTolPct', tol > 0 && tol <= 50 ? '' : 'Nhập số trong khoảng 0,1 – 50.');
        if (bad) { form.querySelector('[aria-invalid="true"]').focus(); return; }
        try {
          await st.saveSettings({ dayStartHour: +f.dayStartHour.value, varianceTolPct: tol });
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
        await restore(obj, html`File <strong>${file.name}</strong>`);
      });

      const slot = () => root.querySelector('[data-slot="server-backups"]');
      const paint = () => { const el = slot(); if (el && el.isConnected) el.innerHTML = String(serverCard()); };
      async function load() {
        if (!KN.api.can.admin()) return;
        try {
          serverList = await KN.api.backups.list();
        } catch (er) {
          serverList = { error: er.message };
        }
        paint();
      }
      serverList = null;
      showAll = false;
      load();

      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'import') { root.querySelector('#st-import').click(); return; }
        if (act === 'bk-reload') { serverList = null; paint(); load(); return; }
        if (act === 'bk-all') {
          showAll = !showAll;
          paint();
          const again = root.querySelector('[data-act="bk-all"]');
          if (again) again.focus();
          return;
        }
        if (!['bk-now', 'bk-get', 'bk-restore'].includes(act) || b.disabled) return;
        b.disabled = true;
        try {
          if (act === 'bk-now') {
            const r = await KN.api.backups.now();
            toast('good', `Đã sao lưu trên máy chủ: ${r.backup.tanks} mã bồn, ${fmt.n(r.backup.tx, 0)} giao dịch.`);
            await load();
            return;
          }
          const obj = backupFile(await KN.api.backups.get(b.dataset.day));
          if (act === 'bk-get') {
            const name = `KovaNano_saoluu_maychu_${b.dataset.day}.json`;
            KN.ui.downloadText(name, JSON.stringify(obj));
            toast('good', `Đã tải file ${name} (${fmt.n(obj.tx.length, 0)} giao dịch).`);
          } else {
            await restore(obj, html`Bản sao lưu tự động của máy chủ ngày <strong>${fmt.dayKey(b.dataset.day)}</strong>`);
          }
        } catch (er) {
          toast('critical', er.message, 6500);
        } finally {
          if (b.isConnected) b.disabled = false;
        }
      });
    },
    update(root) {
      const slot = root.querySelector('[data-slot="data"]');
      if (slot && slot.isConnected) slot.innerHTML = String(dataCard());
    },
  };
})();
