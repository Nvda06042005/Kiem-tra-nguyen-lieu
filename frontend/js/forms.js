/*
 * KovaNano — Các form nhập liệu (hộp thoại): giao dịch nạp/xuất/đo/điều chỉnh, bồn (thêm, sửa, xóa), ngưỡng cảnh báo.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, modal, toast, confirmBox, toInputDT, fromInputDT, readNum, tankOptions, tankName, listText } = KN.ui;
  const st = () => KN.store;

  /** Số → chuỗi hiện trong ô nhập (dấu phẩy thập phân); rỗng nếu không phải số. */
  const fnum = (v) => (v == null || v === '' || !Number.isFinite(+v) ? '' : String(+v).replace('.', ','));
  /** Bảng hiệu chuẩn bồn [[mm, L], …] → văn bản 2 cột cách nhau bằng Tab (dán được vào / từ Excel). */
  function tableToText(rows) {
    return (rows || []).map((r) => `${fnum(r[0])}\t${fnum(r[1])}`).join('\n');
  }

  /* ------------------------------------------------------------------ *
   *  Ngưỡng cảnh báo (nút gạt) — dùng chung cho phiếu Đo mức, form bồn và hộp thoại "Cảnh báo bồn".
   *  Bật: báo "Dưới ngưỡng" khi tồn còn dưới số kg đã đặt (không bắt buộc) và luôn báo "Gần hết" khi bồn còn
   *  từ 5% thể tích trở xuống. Tắt: không báo hai mức này (vẫn báo "Hết" và "Vượt mức nạp").
   *  Ngưỡng chỉ nhập theo kg; ngay dưới ô tự hiện số kg đó bằng bao nhiêu % thể tích bồn (alertHint).
   *  Lưu trong bồn: tank.alert = { on, kg, unit: 'kg' } (ngưỡng cũ đặt theo tấn — unit 't' — nay cũng hiện theo kg).
   * ------------------------------------------------------------------ */
  const alertNorm = (a) => (a && typeof a === 'object'
    ? { on: a.on === true, kg: +a.kg > 0 ? Math.round(+a.kg * 1000) / 1000 : null, unit: 'kg' }
    : { on: false, kg: null, unit: 'kg' });
  const alertSame = (a, b) => {
    const x = alertNorm(a), y = alertNorm(b);
    return x.on === y.on && x.kg === y.kg;
  };
  const alertShown = (v) => (v.kg == null ? '' : fnum(v.kg));

  function alertFields(a, idp) {
    const v = alertNorm(a);
    const id = (n) => `${idp}-al-${n}`;
    return html`
      <div class="alert-box" data-slot="alert">
        <label class="switch">
          <input type="checkbox" role="switch" name="alertOn" data-al="on" ${v.on ? 'checked' : ''}>
          <span class="switch-track" aria-hidden="true"></span>
          <span>Đặt ngưỡng cảnh báo</span>
          <span class="switch-state" aria-hidden="true" data-al="state">${v.on ? 'Đang bật' : 'Đang tắt'}</span>
        </label>
        <div class="alert-body" data-al="body" ${v.on ? '' : 'hidden'}>
          <div class="field">
            <label for="${id('kg')}">Báo khi tồn trong bồn còn dưới</label>
            <div class="input-group">
              <input id="${id('kg')}" name="alertKg" data-al="kg" type="text" inputmode="decimal" autocomplete="off" value="${alertShown(v)}" placeholder="Để trống nếu không cần" aria-describedby="${id('unit')} ${id('hint')} ${id('err')}">
              <span class="input-unit" id="${id('unit')}">kg</span>
            </div>
            <div class="al-hint" id="${id('hint')}" data-al="hint" aria-live="polite"></div>
            <div class="field-error" id="${id('err')}" data-err="alertKg"></div>
          </div>
          <p class="alert-note">${icon('alert')}<span data-al="near">Bồn còn từ <strong>${C.NEAR_EMPTY_PCT}%</strong> thể tích trở xuống thì luôn báo <strong>Gần hết</strong>.</span></p>
        </div>
      </div>`;
  }
  /** Phần tử trong khung ngưỡng (box: khung data-slot="alert" của alertFields). */
  const inAlert = (box, name) => box.querySelector(`[data-al="${name}"]`);
  /** Đổi ô ngưỡng theo bồn khác (phiếu Đo mức: đổi bồn đang chọn). */
  function setAlertFields(box, a) {
    const v = alertNorm(a);
    inAlert(box, 'on').checked = v.on;
    inAlert(box, 'kg').value = alertShown(v);
    syncAlert(box);
  }
  /**
   * Dòng ngay dưới ô ngưỡng: số kg đã nhập bằng bao nhiêu % thể tích bồn; dòng "Gần hết" kèm số kg của mức 5%.
   * ctx: { capL: dung tích bồn (L, 0 = chưa có kích thước), density: tỉ trọng (kg/L), name: tên bồn }.
   */
  function alertHint(box, ctx) {
    const hint = inAlert(box, 'hint');
    const capKg = ctx && ctx.capL > 0 ? ctx.capL * (ctx.density > 0 ? ctx.density : 1) : 0;
    const tank = ctx && ctx.name ? `bồn ${ctx.name}` : 'bồn';
    inAlert(box, 'near').innerHTML = String(html`Bồn còn từ <strong>${C.NEAR_EMPTY_PCT}%</strong> thể tích${
      capKg ? ` (≈ ${fmt.kg((capKg * C.NEAR_EMPTY_PCT) / 100, 0)})` : ''} trở xuống thì luôn báo <strong>Gần hết</strong>.`);
    const text = inAlert(box, 'kg').value.trim();
    const kg = text ? C.parseNumber(text) : NaN;
    let out = '', warn = false;
    if (!text || !(kg > 0)) {
      if (!text && capKg) out = html`<span class="muted">Nhập số kg — sẽ hiện bằng bao nhiêu % thể tích ${tank} (bồn đầy ≈ ${fmt.kg(capKg, 0)}).</span>`;
    } else if (!capKg) {
      out = html`<span class="muted">Chưa tính được % — ${tank} chưa có kích thước (thể tích V).</span>`;
    } else {
      const p = (kg / capKg) * 100;
      const pt = fmt.pct(p, p < 10 ? 1 : 0);
      warn = p >= 100 || p <= C.NEAR_EMPTY_PCT;
      out = html`→ bằng <strong>${pt}</strong> thể tích ${tank} <span class="muted">(bồn đầy ≈ ${fmt.kg(capKg, 0)})</span>${
        p >= 100 ? html`. Lớn hơn cả bồn đầy — bồn sẽ luôn báo “Dưới ngưỡng”.`
        : p <= C.NEAR_EMPTY_PCT ? html`. Thấp hơn mức Gần hết ${C.NEAR_EMPTY_PCT}% — bồn sẽ báo “Gần hết” trước.` : ''}`;
    }
    hint.classList.toggle('is-warn', warn);
    hint.innerHTML = String(out);
  }
  function syncAlert(box) {
    const on = inAlert(box, 'on').checked;
    inAlert(box, 'body').hidden = !on;
    inAlert(box, 'state').textContent = on ? 'Đang bật' : 'Đang tắt';
  }
  /** Gạt nút trong form (sự kiện change) → mở / thu phần nhập ngưỡng của đúng khung đó. */
  function onAlertChange(e) {
    if (e.target.dataset.al === 'on') syncAlert(e.target.closest('.alert-box'));
  }
  /** Đọc ngưỡng từ khung → { value: { on, kg, unit } } hoặc { error }. Nút gạt tắt thì bỏ qua lỗi ô số (giữ số cũ nếu hợp lệ). */
  function readAlert(box) {
    const on = inAlert(box, 'on').checked;
    const unit = 'kg';
    const text = inAlert(box, 'kg').value.trim();
    if (!text) return { value: { on, kg: null, unit } };
    const n = C.parseNumber(text);
    if (!(Number.isFinite(n) && n > 0)) return on ? { error: 'Nhập số kg lớn hơn 0, hoặc để trống nếu chỉ cần báo gần hết.' } : { value: { on, kg: null, unit } };
    return { value: { on, kg: Math.round(n * 1000) / 1000, unit } };
  }
  /** Sau khi lưu phiếu: bồn chạm ngưỡng cảnh báo hoặc hết → báo ngay. */
  function alertToast(tankId) {
    const m = st().metrics(tankId);
    if (!m || !m.hasData) return;
    const name = `Bồn ${tankName(m.tank)}`;
    if (m.status === 'empty') toast('critical', `${name} đã hết.`, 7000);
    else if (m.status === 'critical') toast('critical', `${name} gần hết: còn ${fmt.pct(m.pct)} thể tích (${fmt.kg(Math.max(0, m.balanceKg), 0)}).`, 7000);
    else if (m.status === 'low') toast('warning', `${name} dưới ngưỡng cảnh báo: còn ${fmt.kg(Math.max(0, m.balanceKg), 0)} — ${KN.ui.alertText(m.alert, m).toLowerCase()}.`, 7000);
  }

  /* ------------------------------------------------------------------ *
   *  Quy cách nạp (VD bồn 101: 1 phuy = 200 kg) — khung trong hộp thoại "Quy cách nạp" (mở từ trang Quy cách nạp và phiếu Nạp).
   *  Của cả mã bồn; lưu trong bồn: tank.pack = { type: 'phuy' | 'tote' | 'jumbo', kg } (xem C.packNorm). Chọn "Không": phiếu Nạp
   *  không có ô Số phuy / Số tote / Số bao jumbo. Bao jumbo không có số kg hay gặp: xưởng tự nhập kg mỗi bao.
   * ------------------------------------------------------------------ */
  const PACK_CHOICES = [['', 'Không'], ['phuy', 'Phuy'], ['tote', 'Tote'], ['jumbo', 'Bao jumbo']];
  const packSame = (a, b) => JSON.stringify(C.packNorm(a)) === JSON.stringify(C.packNorm(b));
  function packFields(p) {
    const v = C.packNorm(p);
    const type = v ? v.type : '';
    const kg = (v || C.PACK_TYPES.phuy).kg; // chưa khai báo: điền sẵn số hay gặp (phuy 200 kg)
    return html`
      <fieldset class="pack-box">
        <legend>Quy cách nạp</legend>
        <div class="segmented">
          ${PACK_CHOICES.map(([k, l]) => html`<label class="seg"><input type="radio" name="packType" value="${k}" data-pk="type" ${k === type ? 'checked' : ''}><span>${l}</span></label>`)}
        </div>
        <div class="pack-body" data-pk="body" ${type ? '' : 'hidden'}>
          <div class="field">
            <label for="tp-pk-kg">Mỗi <span data-pk="word">${C.packWord(type || 'phuy')}</span> nặng</label>
            <div class="input-group">
              <input id="tp-pk-kg" name="packKg" data-pk="kg" type="text" inputmode="decimal" autocomplete="off" value="${fnum(kg)}" aria-describedby="tp-pk-kg-err">
              <span class="input-unit">kg</span>
            </div>
            <div class="field-error" id="tp-pk-kg-err" data-err="packKg"></div>
          </div>
        </div>
        <div class="pack-sum muted" data-pk="sum" aria-live="polite"></div>
      </fieldset>`;
  }
  const inPack = (box, name) => box.querySelector(`[data-pk="${name}"]`);
  const packTypeOf = (box) => { const r = box.querySelector('[data-pk="type"]:checked'); return r ? r.value : ''; };
  /**
   * Đọc quy cách từ khung → { value, error }: value = { type, kg } · null (chọn "Không") · undefined (số chưa hợp lệ);
   * error: lỗi ô kg (final: báo cả khi còn trống).
   */
  function readPack(box, final) {
    const type = packTypeOf(box);
    if (!type) return { value: null, error: '' };
    const text = inPack(box, 'kg').value.trim();
    const kg = C.parseNumber(text);
    const word = C.packWord(type);
    const error = kg > 100000 ? `Một ${word} tối đa 100.000 kg.`
      : !(kg > 0) && (final || text) ? `Nhập khối lượng mỗi ${word} (kg), lớn hơn 0.` : '';
    return { value: C.packNorm({ type, kg }) || undefined, error };
  }
  /** Vẽ lại khung theo loại đang chọn: tên phuy / tote / bao jumbo trong nhãn, lỗi ô kg, câu giải thích. */
  function packShow(box, final) {
    const type = packTypeOf(box);
    const word = C.packWord(type || 'phuy');
    inPack(box, 'body').hidden = !type;
    inPack(box, 'word').textContent = word;
    const r = readPack(box, final);
    box.querySelector('[data-err="packKg"]').textContent = r.error;
    inPack(box, 'kg').setAttribute('aria-invalid', r.error ? 'true' : 'false');
    inPack(box, 'sum').textContent = !type ? 'Hàng về bằng phuy, tote hay bao jumbo thì chọn ở trên — khi nhập kg trên phiếu Nạp chọn được số phuy, tote, bao jumbo.'
      : r.value ? `Phiếu Nạp có ô Số ${word}: chọn số ${word} thì số kg tự điền.` : '';
    return r;
  }
  /**
   * Bấm Phuy / Tote / Bao jumbo: ô kg còn để số điền sẵn của loại kia (hoặc trống) thì đổi sang số hay gặp của loại vừa chọn; bao
   * jumbo không có số hay gặp → để trống cho xưởng tự nhập.
   */
  function onPackChange(e) {
    if (e.target.dataset.pk !== 'type') return;
    const box = e.target.closest('.pack-box');
    const type = packTypeOf(box);
    if (type) {
      const el = inPack(box, 'kg');
      const kg = C.parseNumber(el.value);
      const preset = C.PACK_TYPES[type].kg;
      if (!el.value.trim() || Object.values(C.PACK_TYPES).some((d) => d.kg > 0 && d.kg === kg)) el.value = preset ? fnum(preset) : '';
    }
    packShow(box, false);
  }

  /**
   * Hộp thoại khai báo quy cách nạp của mã chứa bồn tankId (mở từ trang Quy cách nạp hoặc phiếu Nạp). Mã gồm nhiều bồn: quy cách
   * dùng chung cho mọi bồn của mã. Trả về Promise<boolean>: true nếu đã lưu.
   */
  function openPack(tankId) {
    const store = st();
    const t = store.tank(tankId);
    if (!t) return Promise.resolve(false);
    const many = store.unitsOf(store.codeOf(t.id)).length;
    return new Promise((resolve) => {
      let saved = false;
      modal({
        title: `Quy cách nạp ${many > 1 ? 'mã' : 'bồn'} ${t.code}`,
        size: 'sm',
        body: html`${packFields(t.pack)}
          <p class="help">${many > 1 ? `Dùng chung cho cả ${many} bồn của mã ${t.code}. ` : ''}Sửa hoặc bỏ sau ở trang Quy cách nạp (menu Sổ kho). Phiếu đã ghi giữ nguyên số kg.</p>`,
        footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon('package')}Lưu quy cách</button>`,
        onMount: (dlg, f) => {
          const box = f.querySelector('.pack-box');
          packShow(box, false);
          f.addEventListener('input', () => packShow(box, false));
          f.addEventListener('change', onPackChange);
          // Chưa khai báo: con trỏ vào lựa chọn hay gặp — bồn Jumbo là Bao jumbo, bồn khác là Phuy
          const first = C.bagTank(t) ? 'jumbo' : 'phuy';
          (C.packNorm(t.pack) ? f.elements.packKg : box.querySelector(`[data-pk="type"][value="${first}"]`)).setAttribute('autofocus', '');
        },
        onSubmit: async (f, dlg) => {
          const r = packShow(f.querySelector('.pack-box'), true);
          if (r.value === undefined) {
            const bad = f.querySelector('[aria-invalid="true"]');
            if (bad) bad.focus();
            return;
          }
          const cur = store.tank(tankId);
          if (!cur) { dlg.close(); return; }
          if (!packSame(r.value, cur.pack)) {
            try {
              await store.saveTank({ ...cur, pack: r.value || undefined });
            } catch (e) {
              toast('critical', e.message);
              return;
            }
          }
          saved = true;
          toast('good', r.value ? `Đã lưu quy cách nạp ${many > 1 ? 'mã' : 'bồn'} ${cur.code}: ${KN.ui.packText(r.value)}.` : `Đã bỏ quy cách nạp ${many > 1 ? 'mã' : 'bồn'} ${cur.code}.`);
          dlg.close();
        },
        onClose: () => resolve(saved),
      });
    });
  }

  /* ------------------------------------------------------------------ *
   *  Giao dịch: nạp / xuất dùng / đo mức / điều chỉnh
   * ------------------------------------------------------------------ */
  const TITLES = { refill: 'Nạp nguyên liệu vào bồn', usage: 'Xuất nguyên liệu cho sản xuất', measure: 'Đo mức bồn', adjust: 'Điều chỉnh tồn bồn' };
  const SUBMIT = { refill: 'Lưu phiếu nạp', usage: 'Lưu phiếu xuất', measure: 'Lưu kết quả đo', adjust: 'Lưu điều chỉnh' };
  const MODES = [
    ['height', 'Chiều cao chất lỏng', 'mm'],
    ['ullage', 'Khoảng trống', 'mm'],
    ['volume', 'Thể tích', 'L'],
    ['mass', 'Khối lượng', 'kg'],
  ];
  let lastMode = 'height';
  const CONV_HELP = 'Nhập theo kg, tấn hoặc lít — lít quy đổi theo tỉ trọng của bồn (lấy ở lần đo mức gần nhất).';
  const UNITS = [['kg', 'kg'], ['t', 'tấn'], ['L', 'L']];
  const tons = (kg) => `${fmt.n(kg / 1000, 2)} tấn`;
  const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  /** Số nhập theo đơn vị → kg: tấn làm tròn tới gam (0,05 tấn = đúng 50 kg), lít theo tỉ trọng. */
  const unitToKg = (q, unit, dens) => (unit === 'kg' ? q : unit === 't' ? round(q * 1000, 3) : q * dens);
  /** Một dòng nhập của bảng đo bồn (giống bảng Excel của xưởng); green = ô xanh nhập số đo; dưới tên ô có chỗ cho một câu nhắc ngắn. */
  const xlRow = (name, label, unit, green, required = true) => html`
    <tr class="${green ? 'xl-in' : ''}">
      <th scope="row"><label for="xl-${name}">${label}</label><div class="xl-note" id="xl-${name}-note" data-note="${name}"></div></th>
      <td class="xl-num"><input id="xl-${name}" name="${name}" type="text" inputmode="decimal" autocomplete="off" aria-required="${required ? 'true' : 'false'}" aria-describedby="xl-${name}-note xl-${name}-err">
        <div class="field-error" id="xl-${name}-err" data-err="${name}"></div></td>
      <td>${unit}</td>
    </tr>`;
  /** Ghi câu nhắc dưới tên ô name của một bảng kích thước. */
  const setNote = (form, name, text) => { form.querySelector(`[data-note="${name}"]`).textContent = text; };
  /** Câu nhắc của ô kích thước chưa ai nhập. Đường kính bồn do xưởng tự nhập: để trống như vậy, không tự điền, không gợi ý số. */
  const NO_DATA = 'chưa có dữ liệu';

  /**
   * Phiếu giao dịch không có ô số lô, nhà cung cấp, số chứng từ, người thực hiện (tên người làm), số mẻ / lệnh sản xuất,
   * sản phẩm, lý do điều chỉnh, ghi chú — bỏ theo yêu cầu của xưởng; phiếu Xuất dùng chỉ ghi khối lượng, phiếu Điều chỉnh
   * chỉ ghi lượng tăng / giảm. Giao dịch cũ đã có các thông tin này vẫn giữ nguyên trong cơ sở dữ liệu (số lô, nhà cung
   * cấp, chứng từ, số mẻ, sản phẩm, lý do, ghi chú vẫn hiện ở cột "Chi tiết").
   * tankId: bồn chọn sẵn ("t101", "t117~2"); id của mã gồm nhiều bồn ("t117") thì chỉ chọn sẵn khi đang dùng đúng một bồn.
   */
  function openTx(type, tankId) {
    const store = st();
    if (!store.tanksSorted().some((t) => store.geoOf(t).valid)) {
      toast('warning', 'Chưa có bồn nào được cấu hình kích thước hợp lệ.');
      return;
    }
    const asked = tankId ? store.tank(tankId) : null;
    const own = asked && !asked.part ? store.unitsOf(asked) : [asked];
    const pick = own.length > 1 ? own.filter(C.tankActive) : own;
    const preset = pick.length === 1 && pick[0] && store.geoOf(pick[0]).valid ? pick[0].id : '';
    const qtyLabel = { refill: 'Lượng nạp', usage: 'Khối lượng', adjust: 'Lượng điều chỉnh' }[type];
    const body = html`
      <div class="form-grid">
        <div class="field">
          <label for="tx-tank">Bồn <span class="req" aria-hidden="true">*</span></label>
          <select id="tx-tank" name="tankId" required>${preset ? '' : html`<option value="">— Chọn bồn —</option>`}${tankOptions(preset, { onlyValid: true })}</select>
          <div class="field-error" data-err="tankId"></div>
        </div>
        <div class="field">
          <label for="tx-ts">Thời gian <span class="req" aria-hidden="true">*</span></label>
          <input type="datetime-local" id="tx-ts" name="ts" value="${toInputDT(Date.now())}" required>
          <div class="field-error" data-err="ts"></div>
        </div>
      </div>
      <div class="tank-brief" data-slot="brief"></div>
      ${type === 'refill' ? html`<div data-slot="room" aria-live="polite"></div>` : ''}
      ${type === 'measure'
        ? html`
          <div class="xl-wrap" data-slot="sheet">
            <table class="xl-sheet">
              <caption>KHỐI LƯỢNG TRONG BỒN <span data-slot="xl-code">—</span></caption>
              <thead><tr><th scope="col">BỒN <span data-slot="xl-code2"></span></th><th scope="col">GIÁ TRỊ</th><th scope="col">ĐƠN VỊ</th></tr></thead>
              <tbody>
                ${xlRow('xlV', 'THỂ TÍCH BỒN (V)', 'm³')}
                ${xlRow('xlD', 'ĐƯỜNG KÍNH BỒN', 'm')}
                <tr><th scope="row">BÁN KÍNH BỒN</th><td class="xl-num"><output data-slot="xl-r">—</output></td><td>m</td></tr>
                ${xlRow('xlTall', 'CHIỀU CAO BỒN', 'm')}
                ${xlRow('xlH', 'CHIỀU CAO PHẦN ĐO ĐƯỢC', 'cm', true)}
                <tr><th scope="row">CHIỀU CAO CÒN LẠI<div class="xl-note">chiều cao bồn − phần đo được</div></th><td class="xl-num"><output data-slot="xl-left">—</output></td><td>cm</td></tr>
                ${xlRow('xlDen', 'TỈ TRỌNG CẦN TÍNH', 'g/cm³', true)}
                <tr class="xl-out"><th scope="row">KHỐI LƯỢNG TRONG BỒN</th><td class="xl-num"><output data-slot="xl-m" aria-live="polite">—</output></td><td>tấn</td></tr>
              </tbody>
            </table>
            <div class="xl-formula" data-slot="xl-formula"></div>
            <p class="help">Ô xanh: nhập số đo. Chiều cao phần đo được: đo từ miệng bồn xuống tới mặt chất lỏng (phần trống), đơn vị cm — nhập đúng số đã đo, không giới hạn.
              Phần còn lại = chiều cao bồn − phần đo được. Thể tích, đường kính, chiều cao bồn là số đã lưu của bồn — chưa đúng thì sửa ngay trong bảng
              (lưu vào bồn cùng kết quả đo), chưa có thì nhập vào.</p>
            <label class="xl-save" data-slot="xl-save" hidden><input type="checkbox" name="xlSave" checked> <span data-slot="xl-save-text"></span></label>
          </div>
          <div data-slot="modes" hidden>
            <fieldset class="seg-field">
              <legend>Cách nhập kết quả đo</legend>
              <div class="segmented">
                ${MODES.map(([v, l]) => html`<label class="seg"><input type="radio" name="mode" value="${v}" ${v === lastMode ? 'checked' : ''}><span>${l}</span></label>`)}
              </div>
            </fieldset>
            <div class="field">
              <label for="tx-val"><span data-slot="val-label"></span> <span class="req" aria-hidden="true">*</span></label>
              <input id="tx-val" name="value" type="text" inputmode="decimal" autocomplete="off">
              <div class="help" data-slot="val-help"></div>
              <div class="field-error" data-err="value"></div>
            </div>
            <div data-slot="mres"></div>
          </div>
          <div data-slot="bags" hidden>
            <div class="form-grid three">
              <div class="field">
                <label for="tx-bag-n">Số bao nguyên <span class="req" aria-hidden="true">*</span></label>
                <div class="stepper">
                  <button type="button" class="btn" data-bag-step="-1" aria-label="Bớt 1 bao">${icon('minus')}</button>
                  <input id="tx-bag-n" name="bagN" type="text" inputmode="numeric" autocomplete="off" placeholder="0" aria-describedby="tx-bag-n-help tx-bag-n-err">
                  <button type="button" class="btn" data-bag-step="1" aria-label="Thêm 1 bao">${icon('plus')}</button>
                </div>
                <div class="help" id="tx-bag-n-help">Đếm số bao còn nguyên, chưa mở.</div>
                <div class="field-error" id="tx-bag-n-err" data-err="bagN"></div>
              </div>
              <div class="field">
                <label for="tx-bag-kg">Mỗi bao nặng</label>
                <div class="input-group">
                  <input id="tx-bag-kg" name="bagKg" type="text" inputmode="decimal" autocomplete="off" aria-describedby="tx-bag-kg-help tx-bag-kg-err">
                  <span class="input-unit">kg</span>
                </div>
                <div class="help" id="tx-bag-kg-help" data-slot="bag-kg-help"></div>
                <div class="field-error" id="tx-bag-kg-err" data-err="bagKg"></div>
              </div>
              <div class="field">
                <label for="tx-bag-rest">Bao đang dùng dở</label>
                <div class="input-group">
                  <input id="tx-bag-rest" name="bagRest" type="text" inputmode="decimal" autocomplete="off" placeholder="0" aria-describedby="tx-bag-rest-help tx-bag-rest-err">
                  <span class="input-unit">kg</span>
                </div>
                <div class="help" id="tx-bag-rest-help">Số kg còn trong bao đã mở (nhiều bao dở thì cộng lại). Không có thì để trống.</div>
                <div class="field-error" id="tx-bag-rest-err" data-err="bagRest"></div>
              </div>
            </div>
            <div class="xl-formula" data-slot="bag-res" aria-live="polite"></div>
            <label class="xl-save" data-slot="bag-save" hidden><input type="checkbox" name="bagSave" checked> <span data-slot="bag-save-text"></span></label>
          </div>`
        : html`
          ${type === 'adjust' ? html`
            <fieldset class="seg-field dir-field" aria-describedby="tx-dir-help">
              <legend>Tồn trong bồn cần <span class="req" aria-hidden="true">*</span></legend>
              <div class="dir-pick">
                <label class="dir-opt"><input type="radio" name="dir" value="up" required><span>${icon('plus')}Tăng tồn (+)</span></label>
                <label class="dir-opt"><input type="radio" name="dir" value="down"><span>${icon('minus')}Giảm tồn (−)</span></label>
              </div>
              <div class="help" id="tx-dir-help">Chọn <strong>Tăng</strong> khi trong bồn thực tế nhiều hơn số trên phần mềm, <strong>Giảm</strong> khi ít hơn.</div>
              <div class="field-error" data-err="dir"></div>
            </fieldset>` : ''}
          <div data-slot="qty-row">
            <div class="field">
              <label for="tx-qty"><span data-slot="qty-label">${qtyLabel}</span> <span class="req" aria-hidden="true">*</span></label>
              <div class="input-group">
                <input id="tx-qty" name="qty" type="text" inputmode="decimal" required autocomplete="off" placeholder="0">
                <select name="unit" aria-label="Đơn vị">${UNITS.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select>
              </div>
              <div class="help" data-slot="conv">${CONV_HELP}</div>
              <div class="field-error" data-err="qty"></div>
            </div>
            ${type === 'refill' ? html`
            <div class="field" data-slot="pack-field" hidden>
              <label for="tx-pack-n" data-slot="pack-label"></label>
              <div class="stepper">
                <button type="button" class="btn" data-step="-1">${icon('minus')}</button>
                <input id="tx-pack-n" name="packN" type="text" inputmode="decimal" autocomplete="off" placeholder="0" aria-describedby="tx-pack-note tx-pack-err">
                <button type="button" class="btn" data-step="1">${icon('plus')}</button>
              </div>
              <div class="help" id="tx-pack-note" data-slot="pack-note"></div>
              <div class="field-error" id="tx-pack-err" data-err="packN"></div>
            </div>` : ''}
          </div>
          ${type === 'refill' ? html`<div class="pack-line" data-slot="pack-line"></div>` : ''}`}
      <div data-slot="preview" aria-live="polite"></div>
      ${type === 'measure' ? alertFields(null, 'tx') : ''}`;

    let form;
    const E = (name) => form.elements[name];
    const slot = (n) => form.querySelector(`[data-slot="${n}"]`);
    const setErr = (name, msg) => {
      const el = form.querySelector(`[data-err="${name}"]`);
      if (el) el.textContent = msg || '';
      const input = E(name);
      if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      else if (input && input.length) [...input].forEach((r) => r.setAttribute('aria-invalid', msg ? 'true' : 'false'));
    };
    /** Phiếu Điều chỉnh: hướng đang chọn — 1 tăng, −1 giảm, 0 chưa chọn. */
    const dirSign = () => {
      const d = form.querySelector('[name="dir"]:checked');
      return d ? (d.value === 'down' ? -1 : 1) : 0;
    };
    /** Gõ dấu "−" / "+" trước số ở phiếu Điều chỉnh → tự chọn Giảm / Tăng và bỏ dấu (ô số lượng luôn là số dương). */
    function takeSign() {
      if (type !== 'adjust') return;
      const el = E('qty');
      const m = /^\s*([-−+])\s*/.exec(el.value);
      if (!m) return;
      el.value = el.value.slice(m[0].length);
      const r = form.querySelector(`[name="dir"][value="${m[1] === '+' ? 'up' : 'down'}"]`);
      if (r) r.checked = true;
    }

    /*
     * Phiếu Nạp của bồn đã khai báo quy cách nạp: ô "Số phuy" (tote, bao jumbo) đứng cạnh ô số lượng, hai ô đi cùng nhau.
     *   - Chọn số phuy → ô số lượng tự điền số phuy × kg mỗi phuy, theo đơn vị đang chọn.
     *   - Gõ số lượng → số phuy tự hiện khi đúng số nguyên lần (800 kg → 4); cân thực tế lệch chút ít (780 kg) thì giữ số phuy đã
     *     chọn; chưa rõ thì để trống, chọn số phuy sau vẫn giữ số cân đã gõ (C.packCount, C.packNear).
     */
    let spec = null;      // quy cách nạp của bồn đang chọn; null: chưa khai báo, chưa chọn bồn, phiếu loại khác
    let specDens = 1;     // tỉ trọng của bồn đang chọn
    let specKey;          // bồn + quy cách + tỉ trọng đang hiện
    let picked = 0;       // số phuy / tote người dùng đã chọn (0: chưa chọn)
    let typed = null;     // số lượng người dùng tự gõ gần nhất { text, q }, theo đơn vị đang chọn
    let filled = null;    // ô số lượng đang là số tự điền { n, kg } — dùng đúng số kg này, không lệch vì làm tròn khi viết ra tấn, lít

    const qtyKg = (dens) => (filled ? filled.kg : unitToKg(readNum(E('qty')), E('unit').value, dens));
    /** Số trong ô Số phuy: 0 khi để trống, NaN khi gõ sai. */
    const readCount = () => {
      const text = E('packN').value.trim();
      const n = text ? C.parseNumber(text) : 0;
      return n >= 0 ? n : NaN;
    };
    const showCount = (n) => { E('packN').value = n > 0 ? fnum(n) : ''; };
    /** Ô số lượng = n phuy × kg mỗi phuy. */
    function fillQty(n) {
      const kg = round(n * spec.kg, 3);
      const unit = E('unit').value;
      E('qty').value = fnum(unit === 'kg' ? kg : unit === 't' ? round(kg / 1000, 6) : round(kg / specDens, 3));
      filled = { n, kg };
    }
    /** Ô Số phuy theo số lượng đang có. */
    const countFromQty = () => showCount(C.packCount(spec, qtyKg(specDens), picked));

    /** Đổi bồn, đổi quy cách của bồn đang chọn, bồn vừa có tỉ trọng mới → vẽ lại ô Số phuy và dòng quy cách, tính lại số đang tự điền. */
    function syncPack(t) {
      if (type !== 'refill') return;
      const p = C.packOf(t);
      const dens = t ? store.densityOf(t) : 1;
      const key = JSON.stringify([t ? t.id : '', p, dens]);
      if (key === specKey) return;
      const same = !!(p && spec && p.type === spec.type);
      spec = p;
      specDens = dens;
      specKey = key;
      slot('qty-row').classList.toggle('form-grid', !!p);
      slot('pack-field').hidden = !p;
      if (p) {
        const word = C.packWord(p.type);
        slot('pack-label').textContent = `Số ${word}`;
        form.querySelector('[data-step="-1"]').setAttribute('aria-label', `Bớt 1 ${word}`);
        form.querySelector('[data-step="1"]').setAttribute('aria-label', `Thêm 1 ${word}`);
      }
      slot('pack-line').innerHTML = !t ? ''
        : p ? html`${icon('package')}<span>Quy cách nạp: <strong>${KN.ui.packText(p)}</strong></span><button type="button" class="link-btn" data-act="pack" aria-label="Sửa quy cách nạp ${t.code}">Sửa</button>`
          : html`${icon('package')}<button type="button" class="link-btn" data-act="pack">Khai báo quy cách nạp</button><span class="muted">— để chọn số phuy, tote, bao jumbo khi nhập kg</span>`;
      if (filled && same) { fillQty(filled.n); return; } // vẫn chừng đó phuy, số kg theo quy cách của bồn này
      if (filled) { typed = { text: E('qty').value, q: readNum(E('qty')) }; filled = null; }
      if (!same) picked = 0;
      countFromQty();
    }

    /** Người dùng chọn n phuy / tote (0 hoặc số sai: bỏ chọn) → ô số lượng đi theo. */
    function pickCount(n) {
      picked = n > 0 ? n : 0;
      const kg = typed ? unitToKg(typed.q, E('unit').value, specDens) : NaN;
      if (!picked) {
        if (filled) { E('qty').value = ''; filled = null; }
      } else if (C.packNear(spec, kg, picked) && !C.packWhole(spec, kg)) { // đã gõ số cân thực tế của chừng đó phuy → giữ
        E('qty').value = typed.text;
        filled = null;
      } else fillQty(picked);
    }
    /** Nút − / +: tới số nguyên kế tiếp; ô đang trống mà đã gõ kg thì bắt đầu từ số phuy gần nhất (780 kg → 4). */
    function stepCount(d) {
      const now = readCount() || 0;
      const n = now ? (d > 0 ? Math.floor(now) + 1 : Math.ceil(now) - 1) : d > 0 ? Math.round(qtyKg(specDens) / spec.kg) || 1 : 0;
      if (!n && filled) typed = null; // bấm − về 0: làm lại từ đầu, quên số cân đã gõ trước đó
      pickCount(n);
      showCount(n);
    }
    /** Dòng dưới ô Số phuy: phép tính (kèm số kg của phiếu khi cân thực tế khác), hoặc số kg đang nhập khoảng bao nhiêu phuy. */
    function packNote(n, kg) {
      const total = n > 0 ? round(n * spec.kg, 3) : 0;
      const word = C.packWord(spec.type);
      slot('pack-note').textContent = n > 0
        ? `${fmt.n(n, 3)} ${word} × ${fmt.kg(spec.kg)} = ${fmt.kg(total)}${kg > 0 && Math.abs(kg - total) > spec.kg * 1e-4 ? ` — phiếu ghi ${fmt.kg(kg)}` : ''}`
        : kg > 0 ? `≈ ${fmt.n(kg / spec.kg, 2)} ${word}` : `Chọn số ${word} thì số kg tự điền.`;
      form.querySelector('[data-step="-1"]').setAttribute('aria-disabled', String(!(n > 0)));
    }

    /**
     * Cách đo của bồn: 'bags' — bồn Jumbo (hàng để nguyên trong bao jumbo, C.bagTank) đếm bao; 'sheet' — bồn trụ đứng đo theo bảng
     * (cách tính xưởng chốt); 'modes' — hình dạng khác nhập theo các cách cũ.
     */
    const wayOf = (t) => (t && C.bagTank(t) ? 'bags' : !t || t.shape === 'vcyl' ? 'sheet' : 'modes');
    const useSheet = (t) => wayOf(t) === 'sheet';
    let sheetFor = null; // id bồn đã điền sẵn thể tích, đường kính, tỉ trọng vào bảng
    let bagFor = null;   // id bồn đã điền sẵn kg mỗi bao
    let alertFor = null; // id bồn đã điền ngưỡng cảnh báo

    function showSheet(t) {
      const way = wayOf(t);
      slot('sheet').hidden = way !== 'sheet';
      slot('modes').hidden = way !== 'modes';
      slot('bags').hidden = way !== 'bags';
      slot('xl-code').textContent = t ? C.tankRef(t) : '—';
      slot('xl-code2').textContent = t ? C.tankRef(t) : '';
      return way === 'sheet';
    }

    /** kg mỗi bao điền sẵn: quy cách nạp "bao jumbo" của bồn, chưa có thì số của lần đếm bao gần nhất; không có thì để trống. */
    function prefillBags(t) {
      bagFor = t.id;
      const p = C.packOf(t);
      const last = store.txOfTank(t.id).map(C.txBags).filter((b) => b && b.kg > 0).pop();
      E('bagKg').value = p && p.type === 'jumbo' ? fnum(p.kg) : last ? fnum(last.kg) : '';
    }

    /**
     * Đếm bao (bồn Jumbo, C.bagMass): khối lượng = số bao nguyên × kg mỗi bao + số kg còn trong bao đang dùng dở. kg mỗi bao khác quy
     * cách nạp của bồn (hoặc chưa khai báo) → hỏi lưu vào quy cách nạp (mặc định có). Trả về phần giao dịch + quy cách mới (nếu lưu).
     */
    function computeBags(t, geo, dens, final) {
      if (t.id !== bagFor) prefillBags(t);
      const nText = E('bagN').value.trim(), kgText = E('bagKg').value.trim(), restText = E('bagRest').value.trim();
      const n = nText ? C.parseNumber(nText) : NaN;
      const kg = kgText ? C.parseNumber(kgText) : NaN;
      const rest = restText ? C.parseNumber(restText) : 0;
      const p = C.packOf(t);
      let ok = true;
      if (!nText) {
        if (final) setErr('bagN', 'Nhập số bao nguyên — không còn bao nguyên nào thì nhập 0.');
        ok = false;
      } else if (!(n >= 0) || !Number.isInteger(n)) {
        setErr('bagN', 'Số bao là số nguyên, từ 0 trở lên.');
        ok = false;
      }
      const needKg = !kgText && n > 0;
      if (kgText && !(kg > 0 && kg <= 100000)) {
        setErr('bagKg', 'Mỗi bao nặng phải lớn hơn 0, tối đa 100.000 kg.');
        ok = false;
      } else if (needKg) {
        if (final) setErr('bagKg', 'Nhập số kg mỗi bao.');
        ok = false;
      }
      if (!(rest >= 0)) {
        setErr('bagRest', 'Nhập số kg từ 0 trở lên, hoặc để trống.');
        ok = false;
      }
      form.querySelector('[data-bag-step="-1"]').setAttribute('aria-disabled', String(!(n > 0)));
      slot('bag-kg-help').textContent = p && p.type === 'jumbo' ? `Theo quy cách nạp: ${KN.ui.packText(p)}.`
        : 'Nhập số kg ghi trên bao (bao nào cũng nặng như nhau).';
      const total = ok ? C.bagMass(n, kg, rest) : NaN;
      if (!Number.isFinite(total)) ok = false;
      const capL = geo.valid ? geo.capacityL : 0;
      slot('bag-res').innerHTML = html`
        <div><span class="muted">Công thức:</span> Khối lượng = Số bao nguyên × Kg mỗi bao + Kg bao dở</div>
        ${ok ? html`<div class="xl-calc">Khối lượng = ${fmt.n(n, 0)} × ${fmt.n(kg > 0 ? kg : 0, 3)} + ${fmt.n(rest, 3)} = <strong>${fmt.kg(total)}</strong> = ${tons(total)}</div>
            ${capL > 0 ? html`<div class="muted">Chiếm ${fmt.pct((total / dens / capL) * 100)} sức chứa của bồn (thể tích ${fmt.n(capL / 1000, 3)} m³, tỉ trọng ${fmt.n(dens, 3)}).</div>` : ''}`
          : needKg ? html`<div class="muted">Nhập số kg mỗi bao để tính khối lượng.</div>` : ''}`;
      // kg mỗi bao mới (chưa khai báo quy cách, hoặc khác quy cách bao jumbo đang lưu) → hỏi lưu vào quy cách nạp của mã
      const offer = ok && kg > 0 && (!p || p.type === 'jumbo') && !(p && Math.abs(p.kg - kg) < 0.0005);
      slot('bag-save').hidden = !offer;
      if (offer) {
        const many = store.unitsOf(store.codeOf(t.id)).length > 1;
        slot('bag-save-text').innerHTML = html`Lưu quy cách nạp <strong>1 bao jumbo = ${fmt.kg(kg)}</strong> cho ${many ? 'mã' : 'bồn'} <strong>${t.code}</strong>
          <span class="muted">(${p ? `đang lưu: ${KN.ui.packText(p)}` : 'chưa khai báo'})</span> — phiếu Nạp chọn được số bao, lần đếm sau tự điền số kg này`;
      }
      if (!ok) return null;
      const volumeL = total / dens;
      return {
        pack: offer && E('bagSave').checked ? { type: 'jumbo', kg: round(kg, 3) } : null,
        fields: {
          measuredKg: total,
          volumeL: round(volumeL, 3),
          heightMm: geo.valid ? round(Math.max(0, geo.heightAt(Math.min(volumeL, geo.capacityL))), 3) : 0,
          input: { mode: 'bags', n, kg: kg > 0 ? round(kg, 3) : 0, rest: round(rest, 3) },
        },
      };
    }

    /**
     * Điền sẵn V, đường kính, chiều cao bồn đã lưu của bồn (chưa nhập đường kính lần nào thì để trống; chiều cao bồn: số đã lưu, chưa
     * lưu thì theo loại bồn, chưa có thì để trống); tỉ trọng theo lần đo bảng gần nhất của bồn.
     */
    function prefillSheet(t, geo) {
      sheetFor = t.id;
      const last = store.txOfTank(t.id).filter((x) => x.type === 'measure' && x.input && x.input.mode === 'sheet' && x.density > 0).pop();
      E('xlV').value = geo.valid ? fnum(round(geo.capacityL / 1000, 3)) : '';
      E('xlD').value = t.D > 0 && !t.noD ? fnum(round(t.D / 1000, 4)) : '';
      E('xlTall').value = C.tankHeight(t) > 0 ? fnum(round(C.tankHeight(t) / 1000, 3)) : '';
      E('xlDen').value = fnum(last ? last.density : '');
    }

    /**
     * Bảng đo (cách tính xưởng chốt 22/12/2026, C.sheetMass): phần còn lại = chiều cao bồn − h; khối lượng (tấn) = 3,14 × r × r ×
     * (phần còn lại ÷ 100) × tỉ trọng. Trả về phần giao dịch + kích thước bồn mới (nếu lưu).
     */
    function computeSheet(t, geo, final) {
      if (t.id !== sheetFor) prefillSheet(t, geo);
      const V = readNum(E('xlV'));
      const H = readNum(E('xlTall')); // chiều cao bồn (m): số đã lưu của bồn, sửa được; chưa có thì phải nhập
      const Dm = readNum(E('xlD'));
      const hCm = readNum(E('xlH'));
      const d = readNum(E('xlDen'));
      let ok = true;
      const check = (name, v, good, bad, empty) => {
        const typed = E(name).value.trim() !== '';
        if (!Number.isFinite(v)) {
          if (final || typed) setErr(name, typed ? 'Nhập số hợp lệ.' : empty);
          ok = false;
        } else if (!good(v)) {
          setErr(name, bad);
          ok = false;
        }
      };
      check('xlV', V, (v) => v > 0, 'Thể tích bồn phải lớn hơn 0.', 'Nhập thể tích bồn.');
      check('xlD', Dm, (v) => v > 0, 'Đường kính phải lớn hơn 0.', 'Nhập đường kính bồn.');
      check('xlTall', H, (v) => v > 0 && v <= 50, 'Nhập chiều cao bồn theo mét, lớn hơn 0 (VD 1,85).', 'Nhập chiều cao bồn — phần còn lại = chiều cao bồn − phần đo được.');
      check('xlH', hCm, (v) => v >= 0, 'Chiều cao không được âm.', 'Nhập chiều cao phần đo được.');
      check('xlDen', d, (v) => v > 0 && v < 25, 'Tỉ trọng phải lớn hơn 0 (g/cm³).', 'Nhập tỉ trọng.');
      slot('xl-r').textContent = Dm > 0 ? fmt.n(Dm / 2, 4) : '—';
      setNote(form, 'xlD', t.noD && !E('xlD').value.trim() ? NO_DATA : '');
      setNote(form, 'xlTall', E('xlTall').value.trim() ? '' : NO_DATA);
      const s = ok ? C.sheetMass(V, Dm, hCm, d, H) : null;
      // Số đo không bị chặn: xưởng đo từ trên xuống tới mặt chất lỏng, có lúc sâu hơn chiều cao bồn → tính tới đáy bồn, 0 tấn
      const top = H * 100; // chiều cao bồn (cm)
      const past = !!s && hCm > top + 1e-9;
      slot('xl-left').textContent = s ? fmt.n(s.leftCm, 2) : '—';
      slot('xl-m').textContent = s ? fmt.fixed(s.tons, 2) : '—';
      const n4 = (v) => fmt.n(v, 4);
      const n2 = (v) => fmt.n(v, 2);
      slot('xl-formula').innerHTML = html`
        <div><span class="muted">Công thức:</span> Phần còn lại = Chiều cao bồn − h; Khối lượng = 3,14 × r × r × (Phần còn lại ÷ 100) × Tỉ trọng</div>
        ${s
          ? html`${past ? html`<div class="xl-calc">Số đo ${n2(hCm)} cm sâu hơn chiều cao bồn (${n2(top)} cm) nên tính tới đáy bồn: còn lại 0 cm, khối lượng <strong>0 tấn</strong>.
              Bồn cao hơn ${n2(top)} cm thì sửa ô Chiều cao bồn ở trên.</div>`
            : s.empty ? html`<div class="xl-calc">Đo tới đáy bồn (${n2(top)} cm): bồn hết, khối lượng <strong>0 tấn</strong>.</div>`
            : html`<div class="xl-calc">Phần còn lại = ${n2(top)} − ${n2(hCm)} = <strong>${n2(s.leftCm)} cm</strong></div>
              <div class="xl-calc">Khối lượng = 3,14 × ${n4(s.r)} × ${n4(s.r)} × (${n2(s.leftCm)} ÷ 100) × ${n4(d)} = <strong>${fmt.fixed(s.tons, 2)} tấn</strong> = ${fmt.kg(s.kg, 1)}</div>`}
            <div class="muted">Thể tích còn trong bồn: ${fmt.n(s.paintM3, 3)} m³ (${fmt.pct(s.pct)} thể tích bồn)</div>
            ${s.paintM3 > V * 1.002 ? html`<div class="text-warning">Nhiều hơn thể tích bồn đang lưu (${fmt.n(V, 3)} m³): bồn đường kính ${fmt.n(Dm, 4)} m, cao ${fmt.n(H, 3)} m
              chứa tới ${fmt.n(s.area * H, 3)} m³ khi đầy tới miệng. Nếu chưa đúng, kiểm tra lại thể tích, đường kính hoặc chiều cao bồn.</div>` : ''}`
          : !E('xlTall').value.trim() ? html`<div class="muted">Bồn chưa có chiều cao: nhập chiều cao bồn (m) để tính phần còn lại.</div>` : ''}`;

      // Thể tích / đường kính / chiều cao bồn khác cấu hình bồn → hỏi lưu vào cấu hình (mặc định có), ghi cùng kết quả đo
      const capM3 = geo.valid ? geo.capacityL / 1000 : 0;
      const H0 = C.tankHeight(t); // chiều cao bồn đang lưu (mm; chưa lưu thì theo loại bồn)
      const sizeChanged = ok && (Math.abs(V - capM3) > 0.0005 || !!t.noD || Math.abs(Dm * 1000 - (+t.D || 0)) > 0.05);
      const tallChanged = ok && Math.abs(H * 1000 - H0) > 0.5;
      const changed = sizeChanged || tallChanged;
      const what = [sizeChanged ? 'thể tích' : '', sizeChanged ? 'đường kính' : '', tallChanged ? 'chiều cao' : ''].filter(Boolean);
      slot('xl-save').hidden = !changed;
      if (changed) {
        const items = [sizeChanged ? `thể tích ${fmt.n(V, 3)} m³` : '', sizeChanged ? `đường kính ${fmt.n(Dm, 4)} m` : '', tallChanged ? `chiều cao bồn ${fmt.n(H, 3)} m` : ''].filter(Boolean);
        const now = [sizeChanged ? `${fmt.n(capM3, 3)} m³` : '', sizeChanged ? (t.noD ? 'chưa có đường kính' : `${fmt.n((+t.D || 0) / 1000, 4)} m`) : '',
          tallChanged ? (H0 ? `cao ${fmt.n(H0 / 1000, 3)} m` : 'chưa có chiều cao bồn') : ''].filter(Boolean);
        const list = items.length > 1 ? `${items.slice(0, -1).join(', ')} và ${items[items.length - 1]}` : items[0];
        // Đường kính / chiều cao bồn đổi → các phiếu Đo mức đã ghi của bồn tính lại theo số mới khi lưu (store.putTank)
        const dims = { D: round(Dm, 4), H: round(H, 3) };
        const dims0 = C.sheetDims(t);
        const redoN = dims.D !== dims0.D || dims.H !== dims0.H ? store.txOfTank(t.id).filter((x) => C.sheetRedo(x, dims)).length : 0;
        slot('xl-save-text').innerHTML = html`Lưu ${list} vào cấu hình bồn <strong>${C.tankRef(t)}</strong>
          <span class="muted">(đang lưu: ${now.join(' · ')})</span>${redoN
            ? html` — <strong>${fmt.n(redoN, 0)} phiếu Đo mức đã ghi</strong> của bồn sẽ tính lại theo số mới` : ''}`;
      }
      if (!ok) return null;
      let sized = null;
      if (changed && E('xlSave').checked) {
        if (sizeChanged) {
          sized = C.resizeTank(t, round(Dm * 1000, 3), round(V * 1000, 3));
          if (!sized) {
            setErr('xlV', 'Thể tích quá nhỏ so với đường kính và kiểu đáy của bồn.');
            return null;
          }
        }
        if (tallChanged) sized = { ...(sized || t), refHeightMm: round(H * 1000, 1) };
      }
      const g = sized ? C.geometry(sized) : geo;
      const volumeL = s.paintM3 * 1000;
      return {
        tank: sized,
        what: sized ? `${what.join(', ')} bồn` : '',
        geo: g,
        density: d,
        fields: {
          density: d,
          measuredKg: Math.round(s.tons * 1e6) / 1000,
          volumeL: Math.round(volumeL * 1000) / 1000,
          heightMm: Math.round(s.leftCm * 1e4) / 1000, // mức tính từ đáy (mm) = phần còn lại
          input: { mode: 'sheet', V, D: Dm, H, hCm, density: d },
        },
      };
    }

    function compute(final) {
      ['tankId', 'ts', 'qty', 'packN', 'dir', 'value', 'xlV', 'xlD', 'xlTall', 'xlH', 'xlDen', 'bagN', 'bagKg', 'bagRest', 'alertKg'].forEach((n) => setErr(n, ''));
      takeSign();
      const t = store.tank(E('tankId').value);
      syncPack(t);
      if (type === 'measure') {
        showSheet(t);
        // Ngưỡng cảnh báo theo bồn đang chọn (chưa chọn bồn thì ẩn)
        slot('alert').hidden = !t;
        if (t && t.id !== alertFor) { alertFor = t.id; setAlertFields(slot('alert'), t.alert); }
      }
      const room = slot('room'); // chỉ phiếu nạp: bồn còn trống bao nhiêu
      if (!t) {
        slot('brief').innerHTML = html`<p class="muted">Chọn bồn để xem tồn hiện tại và mức còn nạp được.</p>`;
        if (room) room.innerHTML = '';
        slot('preview').innerHTML = '';
        if (final) setErr('tankId', 'Hãy chọn bồn.');
        return null;
      }
      const geo = store.geoOf(t);
      const dens = store.densityOf(t);
      const cur = store.metrics(t.id);
      if (type === 'measure') {
        // Ngưỡng cảnh báo: % thể tích theo V và tỉ trọng đang nhập ở bảng đo (chưa nhập → theo cấu hình bồn)
        const sheetOn = useSheet(t);
        const vIn = sheetOn ? readNum(E('xlV')) : NaN;
        const dIn = sheetOn ? readNum(E('xlDen')) : NaN;
        alertHint(slot('alert'), { capL: vIn > 0 ? vIn * 1000 : geo.valid ? geo.capacityL : 0, density: dIn > 0 && dIn < 25 ? dIn : dens, name: C.tankRef(t) });
      }
      slot('brief').innerHTML = briefHtml(t, geo, dens, cur, !!room);
      if (room) room.innerHTML = roomNote(t, geo, dens, cur);
      const tsMs = fromInputDT(E('ts').value);
      if (!Number.isFinite(tsMs)) { setErr('ts', 'Nhập thời gian hợp lệ.'); return null; }
      const tx = { type, tankId: t.id, ts: new Date(tsMs).toISOString(), density: dens };
      let valid = true;
      let geoP = geo;    // hình học để tính % trong phần xem trước (kích thước mới nếu lưu cùng kết quả đo)
      let densP = dens;  // tỉ trọng bồn sau khi lưu
      let newTank = null;
      let newWhat = '';
      let newPack = null; // quy cách nạp bao jumbo lưu cùng kết quả đếm bao
      if (type === 'measure' && wayOf(t) === 'bags') {
        const res = computeBags(t, geo, dens, final);
        if (!res) { slot('preview').innerHTML = ''; return null; }
        Object.assign(tx, res.fields);
        newPack = res.pack;
      } else if (type === 'measure' && useSheet(t)) {
        const res = computeSheet(t, geo, final);
        if (!res) { slot('preview').innerHTML = ''; return null; }
        Object.assign(tx, res.fields);
        newTank = res.tank;
        newWhat = res.what;
        geoP = res.geo;
        densP = res.density;
      } else if (type === 'measure') {
        const mode = form.querySelector('[name="mode"]:checked').value;
        const unit = MODES.find((m) => m[0] === mode)[2];
        const refH = t.refHeightMm > 0 ? t.refHeightMm : geo.maxH;
        slot('val-label').textContent = `${MODES.find((m) => m[0] === mode)[1]} (${unit})`;
        slot('val-help').textContent = {
          height: 'Đo từ đáy bồn (điểm thấp nhất) lên mặt chất lỏng — bằng thước nhúng hoặc đầu đo mức.',
          ullage: `Đo từ điểm tham chiếu trên miệng bồn xuống mặt chất lỏng. Chiều cao tham chiếu = ${fmt.mm(refH)} → chiều cao chất lỏng = ${fmt.n(refH, 0)} − khoảng trống.`,
          volume: 'Thể tích đọc từ đồng hồ/lưu lượng kế hoặc bảng hiệu chuẩn bồn.',
          mass: 'Khối lượng từ cân bồn (loadcell) hoặc cân bàn.',
        }[mode];
        const v = readNum(E('value'));
        let h, V, kg;
        if (Number.isFinite(v)) {
          if (mode === 'height') { h = v; V = geo.volumeAt(h); }
          else if (mode === 'ullage') { h = refH - v; V = geo.volumeAt(h); }
          else if (mode === 'volume') { V = v; h = geo.heightAt(V); }
          else { kg = v; V = kg / dens; h = geo.heightAt(V); }
          if (kg == null) kg = V * dens;
          if (v < 0) { setErr('value', 'Giá trị không được âm.'); valid = false; }
          else if (h < 0) { setErr('value', 'Khoảng trống lớn hơn chiều cao tham chiếu.'); valid = false; }
          else if (h > geo.maxH + 0.5 || V > geo.capacityL * 1.002) { setErr('value', `Vượt chiều cao/dung tích bồn (${fmt.mm(geo.maxH)} · ${fmt.L(geo.capacityL)}).`); valid = false; }
        } else {
          valid = false;
          if (final) setErr('value', 'Nhập kết quả đo.');
        }
        slot('mres').innerHTML = valid
          ? html`<div class="calc-strip">
              <div><span>Chiều cao</span><strong>${fmt.mm(h)}</strong></div>
              <div><span>Thể tích</span><strong>${fmt.L(V)}</strong></div>
              <div><span>Khối lượng</span><strong>${fmt.kg(kg)}</strong></div>
              <div><span>% dung tích</span><strong>${fmt.pct((V / geo.capacityL) * 100)}</strong></div>
            </div>`
          : '';
        if (!valid) { slot('preview').innerHTML = ''; return null; }
        Object.assign(tx, { measuredKg: Math.max(0, kg), heightMm: Math.max(0, h), volumeL: Math.max(0, V), input: { mode, value: v } });
      } else {
        const q = readNum(E('qty'));
        const unit = E('unit').value;
        const sign = type === 'adjust' ? dirSign() : 1;
        if (type === 'adjust') slot('qty-label').textContent = sign > 0 ? 'Lượng tăng thêm' : sign < 0 ? 'Lượng giảm bớt' : qtyLabel;
        if (type === 'adjust' && !sign && final) setErr('dir', 'Chọn Tăng tồn hay Giảm tồn.');
        const kg = qtyKg(dens);
        const count = spec ? readCount() : 0; // số phuy / tote của phiếu Nạp
        if (spec) packNote(count, kg);
        if (Number.isNaN(count)) setErr('packN', `Nhập số ${C.packWord(spec.type)} lớn hơn 0, hoặc để trống.`);
        if (!Number.isFinite(q) || q <= 0) {
          slot('conv').textContent = CONV_HELP;
          if (final || (E('qty').value.trim() && !Number.isFinite(q))) setErr('qty', `Nhập ${qtyLabel.toLowerCase()} lớn hơn 0.`);
          slot('preview').innerHTML = '';
          return null;
        }
        if (Number.isNaN(count)) { slot('preview').innerHTML = ''; return null; }
        const L = unit === 'L' && !filled ? q : kg / dens;
        const klr = `(KLR ${fmt.n(dens, 3)} kg/L)`;
        slot('conv').textContent = unit === 'kg' ? `= ${fmt.L(L)} ${klr}` : unit === 't' ? `= ${fmt.kg(kg)} = ${fmt.L(L)} ${klr}` : `= ${fmt.kg(kg)} ${klr}`;
        if (!sign) {
          slot('preview').innerHTML = html`<div class="callout tone-info" data-need-dir>${icon('info')}<div>Chọn <strong>Tăng tồn</strong> hoặc <strong>Giảm tồn</strong> ở trên để xem tồn sau điều chỉnh.</div></div>`;
          return null;
        }
        Object.assign(tx, { qtyKg: sign * kg, qtyL: sign * L, unit });
        // Số phuy đã chọn và quy cách lúc nạp ghi kèm phiếu (đổi quy cách sau này phiếu cũ vẫn đọc đúng); qtyKg là số kg đã nhập
        if (count) tx.input = { mode: 'pack', n: count, type: spec.type, kg: spec.kg };
      }
      const chk = store.checkTx(tx, newTank ? { tank: newTank } : undefined);
      const r = chk.row;
      const pctOf = (kg) => (geoP.capacityL > 0 ? (kg / densP / geoP.capacityL) * 100 : 0);
      const LBL = {
        refill: ['Tồn trước khi nạp', 'Nạp thêm', 'Tồn sau khi nạp'],
        usage: ['Tồn trước khi xuất', 'Xuất ra', 'Tồn còn lại'],
        adjust: ['Tồn trước điều chỉnh', r && r.delta < 0 ? 'Giảm bớt' : 'Tăng thêm', 'Tồn sau điều chỉnh'],
        measure: ['Tồn theo sổ', r && r.opening ? 'Tồn đầu kỳ' : 'Chênh lệch so với sổ', 'Tồn sau khi đo'],
      }[type];
      slot('preview').innerHTML = html`
        ${r
          ? html`<div class="calc-strip">
              <div><span>${LBL[0]}</span><strong>${fmt.kg(r.before)}</strong><em>${fmt.pct(pctOf(r.before))}</em></div>
              <div><span>${LBL[1]}</span>
                <strong>${type === 'measure' && r.opening ? fmt.kg(r.after) : fmt.signed(r.delta, 'kg')}</strong>
                <em>${type === 'measure' && !r.opening && r.before > 0 ? fmt.signed((r.variance / r.before) * 100, '%', 2) : ''}</em></div>
              <div><span>${LBL[2]}</span><strong>${fmt.kg(r.after)}</strong><em>${fmt.pct(pctOf(r.after))}${type === 'refill' && geoP.capacityL > 0
                ? ` · còn trống ${tons(Math.max(0, geoP.capacityL * densP - r.after))}` : ''}</em></div>
            </div>`
          : ''}
        ${type === 'measure' && r && r.opening ? html`<div class="callout tone-info">${icon('info')}<div>Đây là lần đo đầu tiên của bồn — được ghi nhận là <strong>tồn đầu kỳ</strong>.</div></div>` : ''}
        ${chk.errors.map((e) => html`<div class="callout tone-critical">${icon('octagon')}<div>${e}</div></div>`)}
        ${chk.warnings.map((w) => html`<div class="callout tone-warning">${icon('alert')}<div>${w}</div></div>`)}`;
      let alert = null;
      if (type === 'measure') {
        const al = readAlert(slot('alert'));
        if (al.error) {
          if (final || E('alertKg').value.trim()) setErr('alertKg', al.error);
          return null;
        }
        alert = al.value;
      }
      return { tx, chk, tank: newTank, tankWhat: newWhat, alert, pack: newPack };
    }

    /**
     * Khung thông tin đầu phiếu — vài câu ngắn, mỗi câu một con số: trong bồn đang có bao nhiêu (bao nhiêu % bồn),
     * còn chứa thêm được bao nhiêu nữa là đầy (đầy = 100% thể tích bồn, như bảng Excel của xưởng). Phiếu nạp đã có
     * khung "Bồn còn trống" riêng (roomNote) nên không lặp lại câu thứ hai.
     */
    function briefHtml(t, geo, dens, cur, hasRoom) {
      const fullKg = geo.valid ? geo.capacityL * dens : 0;
      const roomKg = Math.max(0, fullKg - Math.max(0, cur.balanceKg));
      const now = !cur.hasData
        ? html`<div>Bồn chưa có số liệu tồn${type === 'measure' ? ' — lần đo này được ghi là tồn đầu kỳ.' : ' — nên ghi “Đo mức” một lần trước.'}</div>`
        : html`<div>${type === 'measure' ? 'Theo sổ, trong bồn đang có' : 'Trong bồn đang có'} <strong>${fmt.kg(Math.max(0, cur.balanceKg))}</strong>
            — khoảng <strong>${fmt.pct(Math.max(0, cur.pct))}</strong> bồn.</div>`;
      const more = hasRoom || !cur.hasData || !geo.valid ? ''
        : roomKg < 0.5 ? html`<div>Bồn đã đầy.</div>`
          : html`<div>Còn chứa thêm được khoảng <strong>${fmt.kg(roomKg, roomKg >= 100 ? 0 : 1)}</strong> nữa là đầy bồn.</div>`;
      const basis = hasRoom || !geo.valid ? ''
        : html`<div class="muted small">Bồn đầy chứa được khoảng ${fmt.kg(fullKg, 0)} (thể tích ${fmt.n(geo.capacityL / 1000, 3)} m³, tỉ trọng ${fmt.n(dens, 3)}).</div>`;
      return html`
        ${KN.charts.tankSvg(cur, { w: 54, h: 64 })}
        <div class="brief-text">
          <div><strong>Bồn ${tankName(t)}</strong>${!cur.active ? html` ${KN.ui.badge('off')}` : cur.alert ? html` <span class="muted">· ${icon('bell')} ${KN.ui.alertText(cur.alert, cur)}</span>` : ''}</div>
          ${now}${more}${basis}
        </div>`;
    }

    /**
     * Phiếu nạp: phần còn trống của bồn tính ra khối lượng (đến đầy bồn = 100% thể tích bồn) để biết cần nạp bao nhiêu,
     * không cần đo. Còn trống = thể tích bồn × tỉ trọng − khối lượng tồn (như bảng Excel: V × tỉ trọng − khối lượng trong bồn).
     */
    function roomNote(t, geo, dens, cur) {
      if (!geo.valid) return '';
      const fullKg = geo.capacityL * dens;
      const emptyKg = Math.max(0, fullKg - Math.max(0, cur.balanceKg));
      const basis = `Tính theo thể tích bồn ${fmt.n(geo.capacityL / 1000, 3)} m³ và tỉ trọng ${fmt.n(dens, 3)}.`;
      // Bồn có quy cách nạp: phần trống vừa bao nhiêu phuy / tote / bao jumbo nguyên
      const fitLine = (kg, lead) => {
        const f = C.packFit(t, kg);
        if (!f) return '';
        const word = C.packWord(f.type);
        return f.items ? html`<div data-fit>${lead} vừa <strong>${fmt.n(f.items, 0)} ${word}</strong> (${fmt.kg(f.items * f.kg)}).</div>`
          : html`<div data-fit>Không còn đủ chỗ cho 1 ${word} (${fmt.kg(f.kg)}).</div>`;
      };
      if (!cur.hasData) {
        return html`<div class="callout tone-info" data-room>${icon('info')}<div>
          <div>Bồn chưa có số liệu. Nếu bồn đang rỗng thì nạp <strong>${tons(fullKg)}</strong> (${fmt.kg(fullKg)}) là đầy bồn;
            nếu bồn chưa rỗng, ghi “Đo mức” một lần trước để biết phần còn trống.</div>
          ${fitLine(fullKg, 'Theo quy cách nạp, bồn rỗng')}
          <div class="muted small">${basis}</div></div></div>`;
      }
      if (emptyKg < 0.5) {
        return html`<div class="callout tone-warning" data-room>${icon('alert')}<div>Bồn đã đầy (${fmt.pct(cur.pct)} thể tích bồn) — không nạp thêm được.</div></div>`;
      }
      const safe = cur.maxFillPct < 100 ? `Mức nạp an toàn ${fmt.n(cur.maxFillPct, 0)}%: nên nạp tối đa ${tons(Math.max(0, cur.ullageKg))}. ` : '';
      return html`<div class="callout tone-info" data-room>${icon('info')}<div>
        <div>Bồn còn trống khoảng <strong>${tons(emptyKg)}</strong> (${fmt.kg(emptyKg)}) — nạp thêm chừng đó là đầy bồn.</div>
        ${fitLine(emptyKg, 'Theo quy cách nạp, phần trống')}
        <div class="muted small">${safe}${basis}</div></div></div>`;
    }

    modal({
      title: TITLES[type],
      size: 'lg',
      body,
      footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon(type === 'measure' ? 'measure' : type)}${SUBMIT[type]}</button>`,
      onMount: (dlg, f) => {
        form = f;
        compute(false);
        const update = KN.ui.debounce(() => compute(false), 120);
        if (type === 'refill') {
          // Số lượng ↔ số phuy: hai ô đổi theo nhau ngay khi gõ (đứng trước lần tính chậm lại của compute bên dưới)
          form.addEventListener('input', (e) => {
            syncPack(store.tank(E('tankId').value));
            if (e.target === E('qty')) {
              const text = e.target.value;
              typed = text.trim() ? { text, q: readNum(e.target) } : null;
              filled = null;
              countFromQty();
            } else if (e.target === E('unit')) {
              // Số tự điền thì viết lại theo đơn vị mới, vẫn chừng đó phuy; số tự gõ thì hiểu theo đơn vị mới
              if (filled) { typed = null; fillQty(filled.n); } else countFromQty();
            } else if (e.target === E('packN')) pickCount(readCount());
          });
          const step = (d) => { syncPack(store.tank(E('tankId').value)); if (spec) { stepCount(d); compute(false); } };
          form.addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b) step(+b.dataset.step); });
          E('packN').addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            step(e.key === 'ArrowUp' ? 1 : -1);
          });
        }
        if (type === 'measure') {
          // Ô Số bao nguyên (bồn Jumbo): nút − / + và phím ↑ / ↓ tới số nguyên kế tiếp, không dưới 0
          const bagStep = (d) => {
            const now = C.parseNumber(E('bagN').value);
            const at = Number.isFinite(now) && now >= 0 ? now : 0;
            E('bagN').value = String(Math.max(0, d > 0 ? Math.floor(at) + 1 : Math.ceil(at) - 1));
            compute(false);
          };
          form.addEventListener('click', (e) => { const b = e.target.closest('[data-bag-step]'); if (b) bagStep(+b.dataset.bagStep); });
          E('bagN').addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            bagStep(e.key === 'ArrowUp' ? 1 : -1);
          });
        }
        form.addEventListener('input', update);
        form.addEventListener('change', (e) => {
          if (e.target.name === 'mode') {
            lastMode = e.target.value;
            E('value').value = '';
            E('value').focus();
          }
          onAlertChange(e);
          update();
        });
        // Phiếu Nạp: "Khai báo quy cách nạp" / "Sửa" → hộp thoại Quy cách nạp; lưu xong thì chọn số phuy được ngay
        form.addEventListener('click', async (e) => {
          if (!e.target.closest('[data-act="pack"]')) return;
          const t = store.tank(E('tankId').value);
          if (!t || !(await openPack(t.id)) || !dlg.open) return;
          compute(false);
          const el = spec ? E('packN') : E('qty');
          el.focus();
          el.select();
        });
        // Đã chọn sẵn bồn → con trỏ vào ô cần nhập (hộp thoại đặt con trỏ vào phần tử [autofocus] sau onMount); bồn chưa có
        // đường kính thì vào ô đường kính trước
        if (preset) {
          const t = store.tank(preset);
          const way = wayOf(t);
          const target = type === 'adjust' ? form.querySelector('[name="dir"]') : type !== 'measure' ? E('qty')
            : way === 'bags' ? E('bagN') : way === 'modes' ? E('value') : t.noD ? E('xlD') : E('xlH');
          target.setAttribute('autofocus', '');
        }
      },
      onSubmit: async (f, dlg) => {
        const r = compute(true);
        if (!r) {
          const bad = form.querySelector('[aria-invalid="true"]');
          if (bad) bad.focus();
          return;
        }
        if (r.chk.errors.length) { toast('critical', r.chk.errors[0]); return; }
        if (r.chk.warnings.length) {
          const go = await confirmBox({
            title: 'Kiểm tra lại trước khi lưu',
            message: html`${r.chk.warnings.map((w) => html`<p>${w}</p>`)}<p>Bạn vẫn muốn lưu?</p>`,
            confirmText: 'Vẫn lưu',
            tone: 'warning',
          });
          if (!go) return;
        }
        // Đổi ngưỡng cảnh báo → lưu vào bồn cùng lần ghi kết quả đo (kèm kích thước mới nếu có)
        const before = store.tank(r.tx.tankId);
        const alertChanged = !!r.alert && !alertSame(r.alert, before && before.alert);
        let tankSave = alertChanged ? { ...(r.tank || before), alert: r.alert } : r.tank;
        if (r.pack) tankSave = { ...(tankSave || before), pack: r.pack }; // kg mỗi bao jumbo → quy cách nạp của mã
        try {
          if (tankSave) await store.addMeasure(r.tx, tankSave);
          else await store.addTx(r.tx);
        } catch (e) {
          toast('critical', e.message);
          return;
        }
        const t = store.tank(r.tx.tankId);
        const was = alertNorm(before && before.alert).on;
        const alertMsg = !alertChanged ? '' : r.alert.on ? (was ? 'đổi ngưỡng cảnh báo' : 'bật cảnh báo') : was ? 'tắt cảnh báo' : '';
        const redoN = r.tank ? store.lastRecalc() : 0; // phiếu đo cũ của bồn tính lại theo đường kính / chiều cao mới
        const extras = [r.tank ? `cập nhật ${r.tankWhat || 'kích thước bồn'}` : '', alertMsg, redoN ? `tính lại ${fmt.n(redoN, 0)} phiếu đo cũ theo số mới` : '',
          r.pack ? `lưu quy cách nạp ${KN.ui.packText(r.pack)}` : ''].filter(Boolean).join(', ');
        const name = C.tankRef(t);
        const byPack = KN.ui.txPackText(r.tx);
        const msg = {
          refill: `Đã lưu phiếu nạp ${fmt.kg(r.tx.qtyKg)}${byPack ? ` (${byPack})` : ''} vào bồn ${name}.`,
          usage: `Đã xuất ${fmt.kg(r.tx.qtyKg)} từ bồn ${name}.`,
          measure: r.tx.input && r.tx.input.mode === 'sheet'
            ? `Đã lưu kết quả đo bồn ${name}: ${fmt.fixed(r.tx.measuredKg / 1000, 2)} tấn (${fmt.kg(r.tx.measuredKg)})${extras ? ` và ${extras}` : ''}.`
            : C.txBags(r.tx)
              ? `Đã lưu kết quả đếm bao ${name}: ${KN.ui.txBagsText(r.tx)} = ${fmt.kg(r.tx.measuredKg)}${extras ? ` và ${extras}` : ''}.`
              : `Đã lưu kết quả đo bồn ${name}: ${fmt.kg(r.tx.measuredKg)}${extras ? ` và ${extras}` : ''}.`,
          adjust: `Đã ${r.tx.qtyKg < 0 ? 'giảm' : 'tăng'} tồn bồn ${name} ${fmt.kg(Math.abs(r.tx.qtyKg))} (${fmt.kg(r.chk.row.before)} → ${fmt.kg(r.chk.row.after)}).`,
        }[type];
        toast('good', msg);
        alertToast(t.id);
        dlg.close();
      },
    });
  }

  /* ------------------------------------------------------------------ *
   *  Bồn — một form gọn giống bảng đo mức cho cả ba việc:
   *    openTank()                   thêm mã bồn mới (gõ mã đã có → bồn được thêm vào mã đó)
   *    openTank(id)                 sửa một bồn ("t101", "t117~2")
   *    openTank(id, { add: true })  thêm một bồn nữa (bồn, tote, phuy) vào mã đã có
   *  Loại bồn chọn bằng hình; cỡ không có hình sẵn (VD 10 m³) thì gõ thẳng thể tích. Mã gồm nhiều bồn: mỗi lần sửa một bồn, mã
   *  bồn và nhóm giám sát dùng chung cho cả mã.
   *  Thông tin cũ của bồn (tên, nguyên liệu, vị trí, ghi chú, kiểu đáy/đầu bồn, ngưỡng %, thể tích chết, điểm đo
   *  tham chiếu) không còn hiện trong form nhưng vẫn giữ nguyên khi lưu.
   * ------------------------------------------------------------------ */
  const groupOptions = (sel) => Object.entries(C.TANK_GROUPS).map(([k, v]) => html`<option value="${k}" ${k === sel ? 'selected' : ''}>${v.label}</option>`);
  const kindOptions = (sel) => Object.entries(C.TANK_KINDS).map(([k, v]) => html`<option value="${k}" ${k === sel ? 'selected' : ''}>${v.label}</option>`);
  /** mm → chuỗi mét trong ô nhập; mét → mm (làm tròn tới micromet để 1,2 m = đúng 1200 mm). */
  const toM = (mm) => (+mm > 0 ? fnum(round(+mm / 1000, 4)) : '');
  const fromM = (m) => Math.round(m * 1e6) / 1e3;
  /** Dòng nhập của bảng kích thước (giống bảng đo mức): tên thông số | ô nhập | đơn vị. */
  const dimRow = (shape, name, label, unit, value) => html`
    <tr data-dim="${shape}">
      <th scope="row"><label for="t-${shape}${name}">${label}</label><div class="xl-note" id="t-${shape}${name}-note" data-note="${shape}${name}"></div></th>
      <td class="xl-num"><input id="t-${shape}${name}" name="${shape}${name}" type="text" inputmode="decimal" autocomplete="off" value="${value}" aria-describedby="t-${shape}${name}-note t-${shape}${name}-err">
        <div class="field-error" id="t-${shape}${name}-err" data-err="${shape}${name}"></div></td>
      <td>${unit}</td>
    </tr>`;
  const outRow = (shape, slotName, label, unit) => html`
    <tr data-dim="${shape}"><th scope="row">${label}</th><td class="xl-num"><output data-slot="${slotName}">—</output></td><td>${unit}</td></tr>`;
  const DIM_INPUTS = { vcyl: ['vcylV', 'vcylD', 'vcylH'], hcyl: ['hcylD', 'hcylL'], rect: ['rectL', 'rectW', 'rectH'], table: ['table'] };
  /** Tên theo cỡ của một bồn: "10m3", "Tote"; chưa chọn loại thì theo thể tích ("1,7m3"). */
  const sizeName = (t) => t.partName || C.sizeName(C.tankModels(t)[0], st().geoOf(t).capacityL);

  function openTank(tankId, { add = false } = {}) {
    const store = st();
    const t = tankId && !add ? store.unit(tankId) : null;   // bồn đang sửa
    const into = tankId && add ? store.codeOf(tankId) : null; // mã nhận thêm bồn
    if (tankId && !t && !into) return;
    const full = !into; // thêm bồn vào mã đã có chỉ cần hình và kích thước
    const mates = t ? store.unitsOf(store.codeOf(t.id)).filter((u) => u.id !== t.id) : []; // các bồn khác của mã
    const base = t || { ...store.TANK_DEFAULTS };
    const shape0 = Object.prototype.hasOwnProperty.call(C.SHAPES, base.shape) ? base.shape : 'vcyl';
    const geo0 = t ? store.geoOf(t) : null;
    const model0 = C.tankModels(base)[0] || '';
    const txCount = t ? store.txOfTank(t.id).length : 0;
    const dens = t ? store.densityOf(t) : 1;
    // Không có ô chọn hình dạng: bồn mới là trụ đứng (V, đường kính như bảng đo); bồn đã có hình dạng khác từ trước giữ
    // nguyên hình dạng đó (ô ẩn "shape"). Chỉ điền sẵn kích thước của hình dạng đang dùng (bồn mới: để trống).
    const pre = (shape, mm) => (t && shape0 === shape ? toM(mm) : '');
    const V0 = t && shape0 === 'vcyl' && geo0.valid ? fnum(round(geo0.capacityL / 1000, 3)) : '';
    const H0 = t ? toM(C.tankHeight(t)) : ''; // chiều cao bồn đang có (đã khai báo, hoặc theo loại bồn)
    const D0 = t && shape0 === 'vcyl' && !base.noD ? toM(base.D) : ''; // đường kính đang lưu của bồn ('' = chưa có)
    const names = into ? store.unitsOf(into).map(sizeName) : [];
    const PICK_H = 66; // chiều cao khung hình trong ô chọn (px, khớp .mp-pic)
    const card = (value, img, name, sub) => html`
            <label class="mp-opt"><input type="radio" name="model" value="${value}">
              <span class="mp-card"><span class="mp-pic" data-pic="${value}">${img}</span><span class="mp-name">${name}</span><span class="mp-m3">${sub}</span></span></label>`;
    const body = html`
      ${into ? html`<div class="callout tone-info">${icon('info')}<div>Mã <strong>${into.code}</strong> đang có ${fmt.n(names.length, 0)} bồn: ${listText(names)}. Bồn mới là một bồn riêng trong mã này: nạp, xuất, đo mức, cảnh báo riêng.</div></div>` : html`
      <div class="form-grid three">
        <div class="field">
          <label for="t-code">Mã bồn <span class="req" aria-hidden="true">*</span></label>
          <input id="t-code" name="code" value="${base.code || ''}" maxlength="20" required autocomplete="off" aria-describedby="t-code-err">
          <div class="field-error" id="t-code-err" data-err="code"></div>
        </div>
        <div class="field">
          <label for="t-group">Nhóm giám sát</label>
          <select id="t-group" name="group">${groupOptions(C.tankGroup(base))}</select>
        </div>
        <div class="field">
          <label for="t-kind">Loại</label>
          <select id="t-kind" name="kind" aria-describedby="t-kind-help">${kindOptions(C.tankKind(base))}</select>
          <div class="help" id="t-kind-help">Lỏng, bột, tote, phuy hay jumbo — hiện trên thẻ bồn, lọc được ở Màn hình giám sát.</div>
        </div>
      </div>
      <div data-slot="code-note" aria-live="polite">${mates.length ? html`<p class="help code-note">Mã bồn và nhóm giám sát dùng chung cho cả ${fmt.n(mates.length + 1, 0)} bồn của mã ${t.code}; các mục còn lại là của riêng bồn ${sizeName(t)}.</p>` : ''}</div>
      <div class="use-field">
        <label class="switch">
          <input type="checkbox" role="switch" name="active" ${C.tankActive(base) ? 'checked' : ''} aria-describedby="t-use-help">
          <span class="use-track" aria-hidden="true">${KN.ui.useKnob()}</span>
          <span>Sử dụng bồn</span>
          <span class="switch-state" aria-hidden="true" data-slot="use-state"></span>
        </label>
        <div class="help" id="t-use-help" data-slot="use-help"></div>
      </div>`}
      <fieldset class="pick-field" aria-describedby="t-model-help">
        <legend>Hình dạng bồn</legend>
        <div class="model-pick">
          ${Object.entries(C.TANK_MODELS).map(([k, v]) => card(k, KN.charts.picImg(k, PICK_H), v.label, v.m3 ? `${fmt.n(v.m3, 1)} m³` : 'gõ số m³'))}
          ${card('size', KN.charts.picImg('6m3', PICK_H, true), html`<span data-slot="size-name">Cỡ khác</span>`, 'gõ số m³')}
        </div>
        <div class="help" id="t-model-help">Bấm hình để chọn, thể tích và chiều cao tự điền theo loại (bồn 2m3 điền cả đường kính 1,274 m). Jumbo và cỡ khác (VD 10 m³): gõ số m³ vào ô Thể tích bồn bên dưới.</div>
      </fieldset>
      <input type="hidden" name="shape" value="${shape0}">
      <div class="tank-dims">
        <div class="tank-dims-in">
          <table class="xl-sheet" data-dims>
            <caption>KÍCH THƯỚC BỒN <span data-slot="cap-code"></span></caption>
            <thead><tr><th scope="col">THÔNG SỐ</th><th scope="col">GIÁ TRỊ</th><th scope="col">ĐƠN VỊ</th></tr></thead>
            <tbody>
              ${dimRow('vcyl', 'V', 'THỂ TÍCH BỒN (V)', 'm³', V0)}
              ${dimRow('vcyl', 'D', 'ĐƯỜNG KÍNH BỒN', 'm', D0)}
              ${outRow('vcyl', 'o-r', 'BÁN KÍNH BỒN', 'm')}
              ${dimRow('vcyl', 'H', 'CHIỀU CAO BỒN', 'm', H0)}
              ${dimRow('hcyl', 'D', 'ĐƯỜNG KÍNH BỒN', 'm', pre('hcyl', base.D))}
              ${dimRow('hcyl', 'L', 'CHIỀU DÀI BỒN', 'm', pre('hcyl', base.L))}
              ${outRow('hcyl', 'o-hv', 'THỂ TÍCH BỒN (tính ra)', 'm³')}
              ${dimRow('rect', 'L', 'CHIỀU DÀI', 'm', pre('rect', base.L))}
              ${dimRow('rect', 'W', 'CHIỀU RỘNG', 'm', pre('rect', base.W))}
              ${dimRow('rect', 'H', 'CHIỀU CAO', 'm', pre('rect', base.H))}
              ${outRow('rect', 'o-rv', 'THỂ TÍCH BỒN (tính ra)', 'm³')}
            </tbody>
          </table>
          <div class="help" data-dim="vcyl" data-slot="dim-help">Chưa có đường kính, chiều cao thì để trống, nhập sau cũng được.</div>
          <div class="help" data-slot="bag-help" hidden>Jumbo (hàng để nguyên trong bao jumbo): không cần đường kính, chiều cao — đo mức bằng đếm bao.
            Thể tích bồn là sức chứa của chỗ để bao, dùng để tính % (1 m³ ứng với 1.000 kg khi tỉ trọng là 1).</div>
          <div class="help redo-note" data-slot="redo-note" role="status" hidden></div>
          <div class="field" data-dim="table">
            <label for="t-table">Bảng hiệu chuẩn: mỗi dòng "chiều cao (mm) [Tab] thể tích (L)"</label>
            <textarea id="t-table" name="table" rows="8" spellcheck="false" placeholder="0&#9;0&#10;100&#9;52,5&#10;200&#9;148,3" aria-describedby="t-table-err">${shape0 === 'table' ? tableToText(base.table) : ''}</textarea>
            <div class="help">Dán 2 cột từ Excel (biên bản hiệu chuẩn bồn); giữa các dòng nội suy tuyến tính.</div>
            <div class="field-error" id="t-table-err" data-err="table"></div>
          </div>
        </div>
        <div class="geo-prev" data-slot="geo-prev"></div>
      </div>
      ${full ? alertFields(base.alert, 't') : ''}
      ${t && txCount ? html`<div class="callout tone-info">${icon('info')}<div>Bồn đã có ${fmt.n(txCount, 0)} giao dịch. Đổi kích thước không đổi tồn (kg) đã ghi, chỉ đổi cách quy ra chiều cao và % dung tích.</div></div>` : ''}`;

    let form;
    let picked = model0;     // hình đang chọn: mã loại bồn · 'size' = cỡ tự nhập (theo V) · '' = chưa chọn
    let heightTyped = false; // chiều cao tự theo loại bồn cho tới khi người dùng tự gõ
    let diaTyped = false;    // đường kính người dùng đã gõ trong form này: không bao giờ bị thay
    let groupPicked = t ? C.tankGroup(base) : ''; // '' = nhóm tự theo mã bồn cho tới khi người dùng tự chọn
    // Loại chưa chọn riêng: tự theo hình bồn (tote / phuy) và nhóm (chất rắn → bột) cho tới khi người dùng tự chọn
    let kindTouched = !!(t && Object.prototype.hasOwnProperty.call(C.TANK_KINDS, t.kind));
    const E = () => form.elements;
    const slot = (n) => form.querySelector(`[data-slot="${n}"]`);
    const setErr = (name, msg) => {
      const el = form.querySelector(`[data-err="${name}"]`);
      if (el) el.textContent = msg || '';
      const input = E()[name];
      if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    };
    /** Thêm mã mới mà gõ đúng một mã đã có → mã đó (bồn sẽ được thêm vào mã); còn lại → null. */
    const existing = () => {
      const code = full && !t ? E().code.value.trim().toLowerCase() : '';
      return (code && store.tanks().find((x) => String(x.code).toLowerCase() === code)) || null;
    };
    /** Loại bồn theo hình đang chọn và thể tích đang nhập ('' = chưa rõ): gõ 10 ở bồn 7m3 → "10m3". */
    const modelNow = () => {
      if (E().shape.value !== 'vcyl') return '';
      const V = C.parseNumber(E().vcylV.value);
      if (picked === 'size') return C.modelForVolume('', V);
      if (!picked && t && E().vcylV.value === V0) return ''; // bồn cũ chưa gán loại: chưa đổi thể tích thì vẫn để vậy
      return C.modelForVolume(picked, V);
    };
    const kindDefault = () => C.defaultKind({ code: E().code.value.trim(), group: E().group.value, models: [modelNow()] });

    /** Đọc kích thước theo hình dạng đang dùng → { g (bồn với kích thước mới), geo, errs }. final: báo cả ô còn trống. */
    function readDims(final) {
      const F = E();
      const shape = F.shape.value;
      const errs = {};
      const need = (name, label) => {
        const x = C.parseNumber(F[name].value);
        if (Number.isFinite(x) && x > 0) return x;
        const typed = F[name].value.trim() !== '';
        if (final || typed) errs[name] = typed ? `${label} phải là số lớn hơn 0.` : `Nhập ${label.toLowerCase()}.`;
        return NaN;
      };
      const maybe = (name, label) => (F[name].value.trim() ? need(name, label) : 0); // ô được để trống
      let g = null;
      if (shape === 'vcyl') {
        const V = need('vcylV', 'Thể tích bồn');
        const bag = modelNow() === 'jumbo'; // Jumbo: đo bằng đếm bao, không cần đường kính, chiều cao
        const D = bag ? 0 : maybe('vcylD', 'Đường kính bồn'), H = bag ? 0 : maybe('vcylH', 'Chiều cao bồn');
        if (V > 0 && D >= 0 && H >= 0) {
          g = C.resizeTank({ ...base, models: [modelNow()], refHeightMm: fromM(H) }, fromM(D), Math.round(V * 1e6) / 1e3);
          if (!g) errs.vcylV = 'Thể tích quá nhỏ so với đường kính bồn.';
        }
      } else if (shape === 'hcyl') {
        const D = need('hcylD', 'Đường kính bồn'), L = need('hcylL', 'Chiều dài bồn');
        if (D > 0 && L > 0) g = { ...base, shape, D: fromM(D), L: fromM(L) };
      } else if (shape === 'rect') {
        const L = need('rectL', 'Chiều dài'), W = need('rectW', 'Chiều rộng'), H = need('rectH', 'Chiều cao');
        if (L > 0 && W > 0 && H > 0) g = { ...base, shape, L: fromM(L), W: fromM(W), H: fromM(H) };
      } else {
        const parsed = C.parseTableText(F.table.value);
        if (parsed.rows.length || final) g = { ...base, shape, table: parsed.rows };
        if (parsed.bad.length) errs.table = `Dòng không đọc được: ${parsed.bad.slice(0, 8).join(', ')}.`;
      }
      const geo = g ? C.geometry(g) : null;
      if (geo && !geo.valid) {
        errs[DIM_INPUTS[shape][0]] = geo.errors.join(' ') || 'Kích thước không hợp lệ.';
        return { g: null, geo: null, errs };
      }
      return { g, geo, errs };
    }

    function refresh(final) {
      const F = E();
      const shape = F.shape.value;
      form.querySelectorAll('[data-dim]').forEach((el) => { el.hidden = el.dataset.dim !== shape; });
      form.querySelector('[data-dims]').hidden = shape === 'table';
      Object.values(DIM_INPUTS).flat().forEach((n) => setErr(n, ''));
      const key = modelNow();
      const info = C.modelInfo(key);
      // Jumbo: không có ô đường kính, bán kính, chiều cao (đo mức bằng đếm bao)
      const bag = shape === 'vcyl' && key === 'jumbo';
      [F.vcylD, F.vcylH, slot('o-r')].forEach((el) => { el.closest('tr').hidden = shape !== 'vcyl' || bag; });
      slot('dim-help').hidden = bag || shape !== 'vcyl';
      slot('bag-help').hidden = !bag;
      // Đổi loại bồn (bấm hình, gõ thể tích cỡ khác) → chiều cao của loại mới; về loại cũ thì trả lại số đang lưu của bồn
      if (shape === 'vcyl' && !heightTyped) {
        const h = t && key === model0 ? H0 : toM(info && info.h);
        if (F.vcylH.value !== h) F.vcylH.value = h;
      }
      // Đường kính: loại xưởng đã cho số (2m3: 1,274 m) thì điền số đó; loại khác giữ số đang lưu của bồn (bồn mới: để trống)
      if (shape === 'vcyl' && !diaTyped) {
        const dia = info && info.d && !(t && key === model0) ? toM(info.d) : D0;
        if (F.vcylD.value !== dia) F.vcylD.value = dia;
      }
      const { g, geo, errs } = readDims(final);
      Object.entries(errs).forEach(([n, msg]) => setErr(n, msg));
      const dup = existing();
      const code = into ? into.code : F.code.value.trim();
      // Nhóm: gõ mã đã có thì theo mã đó, chưa tự chọn thì theo mã bồn
      if (full) F.group.value = dup ? C.tankGroup(dup) : groupPicked || C.tankGroup({ code });
      // Ô hình đang chọn theo đúng loại sẽ lưu: gõ 10 ở bồn 7m3 → chuyển sang "Cỡ khác" (10m3), gõ lại 7 → về hình 7m3
      const at = picked === 'size' || (info ? info.custom : t) ? 'size' : key;
      form.querySelectorAll('[name="model"]').forEach((r) => { r.checked = r.value === at; });
      slot('size-name').textContent = info && info.custom ? info.label : 'Cỡ khác';
      const sizePic = String(KN.charts.picImg(info && info.custom ? key : '6m3', PICK_H, true));
      const picBox = form.querySelector('[data-pic="size"]');
      if (picBox.knPic !== sizePic) { picBox.innerHTML = sizePic; picBox.knPic = sizePic; }
      if (full && !kindTouched) F.kind.value = kindDefault();
      slot('cap-code').textContent = [code, info && (into || dup || mates.length) ? info.label : ''].filter(Boolean).join(' — ');
      const D = C.parseNumber(F.vcylD.value);
      slot('o-r').textContent = D > 0 ? fmt.n(D / 2, 4) : '—';
      for (const n of ['vcylD', 'vcylH']) setNote(form, n, t && shape0 === 'vcyl' && !F[n].value.trim() ? NO_DATA : '');
      // Đổi đường kính / chiều cao bồn → khi lưu, các phiếu Đo mức đã ghi của bồn tính lại theo số mới (store.putTank): báo trước
      let redoN = 0;
      if (t && shape === 'vcyl' && !bag) {
        const Dm = C.parseNumber(F.vcylD.value), Hm = C.parseNumber(F.vcylH.value);
        const dims = { D: Dm > 0 ? round(Dm, 4) : 0, H: Hm > 0 ? round(Hm, 3) : 0 };
        const cur = C.sheetDims(t);
        if (dims.D > 0 && dims.H > 0 && (dims.D !== cur.D || dims.H !== cur.H)) redoN = store.txOfTank(t.id).filter((x) => C.sheetRedo(x, dims)).length;
      }
      const redo = slot('redo-note');
      redo.hidden = !redoN;
      redo.textContent = redoN ? `Lưu thì ${fmt.n(redoN, 0)} phiếu Đo mức đã ghi của bồn này được tính lại theo đường kính, chiều cao mới.` : '';
      const m3 = (on) => (on && geo ? fmt.n(geo.capacityL / 1000, 3) : '—');
      slot('o-hv').textContent = m3(shape === 'hcyl');
      slot('o-rv').textContent = m3(shape === 'rect');
      let alert = null;
      let active = true;
      if (full) {
        alertHint(slot('alert'), { capL: geo ? geo.capacityL : 0, density: dens, name: t ? C.tankRef(t) : code });
        alert = readAlert(slot('alert'));
        active = F.active.checked;
        slot('use-state').textContent = active ? 'Đang dùng' : 'Không dùng';
        slot('use-help').textContent = active ? 'Bồn, tote, phuy hay jumbo tạm không dùng thì tắt nút này.'
          : 'Hiện dấu ✕ đỏ, không cảnh báo. Tồn kho và lịch sử vẫn giữ nguyên.';
        // Gõ mã đã có: bồn này thành một bồn nữa của mã đó (nhóm theo mã đó)
        F.group.disabled = !!dup;
        if (!t) {
          const has = dup ? store.unitsOf(dup).map(sizeName) : [];
          const note = dup ? String(html`<div class="callout tone-info">${icon('info')}<div>Mã <strong>${dup.code}</strong> đã có ${fmt.n(has.length, 0)} bồn: ${listText(has)}. Bấm <strong>Thêm vào mã ${dup.code}</strong> thì bồn này thành một bồn riêng nữa trong mã đó; muốn mã khác thì sửa lại ô Mã bồn.</div></div>`) : '';
          const box = slot('code-note');
          if (box.knNote !== note) { box.innerHTML = note; box.knNote = note; }
          form.querySelector('[type="submit"]').textContent = dup ? `Thêm vào mã ${dup.code}` : 'Thêm bồn';
        }
      }
      const shown = g ? { ...g, code, models: key ? [key] : undefined, partName: undefined } : null;
      slot('geo-prev').innerHTML = !g
        ? html`<p class="muted">${into || !t ? 'Chọn hình hoặc nhập thể tích để xem bồn.' : 'Nhập kích thước để xem hình bồn và dung tích.'}</p>`
        : html`
          ${KN.charts.tankSvg({ geo, tank: shown, alert: C.alertOf({ alert: alert && alert.value }), capL: geo.capacityL, density: 1, hasData: false, status: active ? 'nodata' : 'off', heightMm: 0, pct: 0 }, { size: 'lg', w: 240, h: 190 })}
          <dl class="kv">
            <div><dt>Dung tích bồn</dt><dd><strong>${fmt.n(geo.capacityL / 1000, 3)} m³</strong> (${fmt.L(geo.capacityL)})</dd></div>
            ${C.heightKnown(g) ? html`<div><dt>${shape === 'vcyl' && !C.tankHeight(g) ? 'Chiều cao tính ra' : 'Chiều cao bồn'}</dt><dd>${fmt.n(geo.maxH / 1000, 3)} m</dd></div>` : ''}
          </dl>`;
      return { g, key, alert, active, dup, ok: !!g && !Object.keys(errs).length };
    }

    modal({
      title: into ? `Thêm bồn vào mã ${into.code}` : t ? `Sửa bồn ${C.tankRef(t)}` : 'Thêm bồn mới',
      size: 'tank', // rộng hơn 'lg' để 12 ô hình bồn nằm một hàng (app.css: dialog.modal-tank)
      body,
      footer: html`
        ${t ? html`<button type="button" class="btn btn-danger-ghost" data-act="delete" style="margin-right:auto">${icon('trash')}Xóa bồn</button>` : ''}
        <button type="button" class="btn" data-close>Hủy</button>
        <button type="submit" class="btn btn-primary">${into ? 'Thêm bồn' : t ? 'Lưu' : 'Thêm bồn'}</button>`,
      onMount: (dlg, f) => {
        form = f;
        const update = KN.ui.debounce(() => refresh(false), 120);
        refresh(false);
        form.addEventListener('input', (e) => {
          if (e.target.name === 'model') return; // sự kiện change lo
          if (e.target.name === 'vcylH') heightTyped = true;
          if (e.target.name === 'vcylD') diaTyped = true;
          update();
        });
        form.addEventListener('change', (e) => {
          const n = e.target.name;
          if (n === 'group') groupPicked = e.target.value;
          if (n === 'kind') kindTouched = true;
          onAlertChange(e);
          if (n === 'model') {
            const F = E();
            const k = e.target.value;
            if (k === 'size') {
              // Cỡ khác: con trỏ vào ô Thể tích, gõ số mới là thay luôn số đang có. Bồn cũ không phải trụ đứng → về hình dạng cũ
              if (shape0 !== 'vcyl') { F.shape.value = shape0; picked = ''; }
              else picked = 'size';
            } else {
              picked = k;
              heightTyped = false;
              F.shape.value = 'vcyl';
              // Chọn lại đúng hình cũ thì trả lại thể tích cũ (VD bồn 101 loại 2m3 nhưng V = 2,1 m³). Jumbo không có thể tích chuẩn:
              // không tự điền số — bồn đang có thể tích thì giữ, bồn mới để trống cho xưởng gõ
              const m3 = C.modelInfo(k).m3;
              F.vcylV.value = k === model0 && V0 ? V0 : m3 ? fnum(m3) : V0;
            }
            refresh(false);
            if (picked === 'size' || (picked === 'jumbo' && !F.vcylV.value.trim())) { F.vcylV.focus(); F.vcylV.select(); }
            return;
          }
          update();
        });
        form.addEventListener('click', async (e) => {
          if (e.target.closest('[data-act="delete"]') && await deleteTank(t.id)) dlg.close();
        });
      },
      onSubmit: async (f, dlg) => {
        const F = E();
        const res = refresh(true);
        const target = into || res.dup; // mã nhận thêm bồn
        const code = target ? target.code : F.code.value.trim();
        if (full) {
          setErr('code', code ? '' : 'Nhập mã bồn.');
          setErr('alertKg', res.alert.error || '');
        }
        if (!code || !res.ok || (full && res.alert.error)) {
          const bad = form.querySelector('[aria-invalid="true"]');
          if (bad) bad.focus();
          return;
        }
        const input = { ...res.g, models: res.key ? [res.key] : [], active: res.active };
        if (full) {
          const group = F.group.value;
          // Nhóm, loại trùng giá trị tự gán (nhóm theo mã bồn; loại theo hình bồn, nhóm) thì không lưu → đổi hình bồn sau này
          // loại tự đổi theo
          input.kind = F.kind.value === C.defaultKind({ code, group, models: input.models }) ? undefined : F.kind.value;
          input.alert = res.alert.value;
          // Quy cách nạp khai báo ở trang Quy cách nạp, không ở form này: sửa bồn giữ đúng quy cách đang lưu của mã (đọc lại lúc
          // lưu vì máy khác có thể vừa đổi); mã mới chưa có quy cách
          const stored = t ? store.tank(t.id) : null;
          if (stored && stored.pack) input.pack = stored.pack;
          else delete input.pack;
          if (!target) Object.assign(input, { code, group: group === C.tankGroup({ code }) ? undefined : group });
        }
        try {
          if (target) {
            const id = await store.addTank(target.id, input);
            toast('good', `Đã thêm bồn ${C.tankRef(store.tank(id))}.`);
            dlg.close();
            location.hash = '#/tank/' + encodeURIComponent(id);
            return;
          }
          const saved = await store.saveTank(input);
          const now = t ? store.tank(t.id) : saved;
          const redoN = store.lastRecalc(); // phiếu Đo mức đã ghi tính lại theo đường kính / chiều cao mới
          toast('good', t ? `Đã lưu bồn ${C.tankRef(now)}.${redoN ? ` Đã tính lại ${fmt.n(redoN, 0)} phiếu Đo mức theo đường kính, chiều cao mới.` : ''}` : `Đã thêm bồn ${saved.code}.`);
          dlg.close();
          alertToast(now.id);
        } catch (e) {
          if (full && /Mã bồn/.test(e.message)) { setErr('code', e.message); F.code.focus(); }
          else toast('critical', e.message);
        }
      },
    });
  }

  /**
   * Hỏi lại rồi xóa một bồn cùng giao dịch của bồn đó; các bồn khác của mã giữ nguyên. Đang ở trang của bồn thì về trang của mã
   * (mã còn bồn khác) hoặc danh sách bồn. Trả về true nếu đã xóa.
   */
  async function deleteTank(tankId) {
    const store = st();
    const t = store.unit(tankId);
    if (!t) return false;
    const name = C.tankRef(t);
    const n = store.txOfTank(t.id).length;
    const m = store.metrics(t.id);
    const kg = m.hasData ? Math.max(0, m.balanceKg) : 0;
    const codeId = t.codeId || t.id;
    const mates = store.unitsOf(store.codeOf(t.id)).filter((u) => u.id !== t.id);
    const ok = await confirmBox({
      title: `Xóa bồn ${name}?`,
      message: html`<p>${n ? html`Bồn này cùng <strong>${fmt.n(n, 0)} giao dịch</strong> của bồn sẽ bị xóa${kg >= 0.05 ? html`; số tồn <strong>${fmt.kg(kg, 1)}</strong> không còn tính vào tổng` : ''}.` : 'Bồn này chưa có giao dịch nào.'}${
          mates.length ? ` ${mates.length > 1 ? 'Các bồn' : 'Bồn'} còn lại của mã ${t.code} (${listText(mates.map(sizeName))}) giữ nguyên.` : ''}</p>
        <p class="muted">Chỉ tạm không dùng thì tắt nút gạt của bồn, không cần xóa.</p>`,
      confirmText: 'Xóa bồn',
      danger: true,
    });
    if (!ok) return false;
    try {
      await store.deleteTank(t.id);
    } catch (err) {
      toast('critical', err.message);
      return false;
    }
    toast('good', `Đã xóa bồn ${name}.`);
    if (location.hash.startsWith('#/tank/')) location.hash = store.codeOf(codeId) ? '#/tank/' + encodeURIComponent(codeId) : '#/tanks';
    return true;
  }

  /* ------------------------------------------------------------------ *
   *  Ngưỡng cảnh báo của một bồn (nút gạt ở cột "Cảnh báo" của bảng Bồn chứa)
   * ------------------------------------------------------------------ */
  /** Cảnh báo của bồn đang bật? */
  const alertIsOn = (t) => alertNorm(t && t.alert).on;
  /**
   * Hộp thoại đặt ngưỡng cảnh báo cho một bồn. opts.on: mở với nút gạt đã bật (bấm bật ở bảng — bấm Hủy thì bồn vẫn tắt).
   * Trả về Promise<boolean>: true nếu đã lưu.
   */
  function openAlert(tankId, opts = {}) {
    const store = st();
    const t = store.tank(tankId);
    if (!t) return Promise.resolve(false);
    const start = opts.on ? { ...alertNorm(t.alert), on: true } : alertNorm(t.alert);
    return new Promise((resolve) => {
      let saved = false;
      modal({
        title: `Cảnh báo bồn ${tankName(t)}`,
        size: 'sm',
        body: html`${alertFields(start, 'ta')}
          <p class="help">Bồn chạm ngưỡng thì hiện “Dưới ngưỡng” / “Gần hết” ở Tổng quan, Bồn chứa và Màn hình giám sát. Tắt nút gạt: không báo hai mức này.</p>`,
        footer: html`<button type="button" class="btn" data-close>Hủy</button><button type="submit" class="btn btn-primary">${icon('bell')}Lưu cảnh báo</button>`,
        onMount: (dlg, f) => {
          const m = store.metrics(tankId);
          const hint = () => alertHint(f.querySelector('.alert-box'), { capL: m ? m.capL : 0, density: m ? m.density : 1, name: C.tankRef(t) });
          hint();
          f.addEventListener('input', (e) => { if (e.target.name === 'alertKg') hint(); });
          f.addEventListener('change', onAlertChange);
          if (start.on) f.elements.alertKg.setAttribute('autofocus', '');
        },
        onSubmit: async (f, dlg) => {
          const al = readAlert(f.querySelector('.alert-box'));
          f.querySelector('[data-err="alertKg"]').textContent = al.error || '';
          f.elements.alertKg.setAttribute('aria-invalid', al.error ? 'true' : 'false');
          if (al.error) { f.elements.alertKg.focus(); return; }
          const cur = store.tank(tankId);
          if (!cur) { dlg.close(); return; }
          if (!alertSame(al.value, cur.alert)) {
            try {
              await store.saveTank({ ...cur, alert: al.value });
            } catch (e) {
              toast('critical', e.message);
              return;
            }
          }
          saved = true;
          toast('good', al.value.on ? `Đã bật cảnh báo bồn ${C.tankRef(cur)}: ${KN.ui.alertText(al.value, store.metrics(tankId)).toLowerCase()}.` : `Đã tắt cảnh báo bồn ${C.tankRef(cur)}.`);
          alertToast(tankId);
          dlg.close();
        },
        onClose: () => resolve(saved),
      });
    });
  }
  /** Tắt cảnh báo của một bồn ngay (giữ số ngưỡng để lần bật sau điền sẵn). Trả về true nếu đã lưu. */
  async function alertOff(tankId) {
    const store = st();
    const t = store.tank(tankId);
    if (!t) return false;
    const cur = alertNorm(t.alert);
    if (!cur.on) return true;
    try {
      await store.saveTank({ ...t, alert: { ...cur, on: false } });
    } catch (e) {
      toast('critical', e.message);
      return false;
    }
    toast('good', `Đã tắt cảnh báo bồn ${C.tankRef(t)}.`);
    return true;
  }

  /** Bật / tắt dùng một bồn ngay (nút gạt ở Bồn chứa, Màn hình giám sát, trang chi tiết). Trả về true nếu đã lưu. */
  async function setUse(tankId, on) {
    const store = st();
    try {
      await store.setTankActive(tankId, on);
    } catch (e) {
      toast('critical', e.message);
      return false;
    }
    const m = store.metrics(tankId);
    if (!m) return true;
    const name = C.tankRef(m.tank);
    const kg = m.hasData ? Math.max(0, m.balanceKg) : 0;
    if (on) {
      toast('good', `Bồn ${name}: đang dùng.`, 4200, 'tank-use');
      alertToast(tankId); // dùng lại mà bồn đang dưới ngưỡng / hết → báo ngay
    } else toast('info', `Bồn ${name}: không dùng — tạm ngưng cảnh báo.${kg >= 0.05 ? ` Trong bồn vẫn còn ${fmt.kg(kg, 1)}.` : ''}`, 4200, 'tank-use');
    return true;
  }

  KN.forms = { openTx, openTank, deleteTank, fnum, openAlert, alertOff, alertIsOn, setUse, openPack };
})();
