/* KovaNano — Trang Tổng quan */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, badge, empty } = KN.ui;
  const state = { filter: 'all', material: '' };
  const ATTN = new Set(['reorder', 'low', 'critical', 'empty', 'over']);

  const shapeText = (t) => {
    if (t.shape === 'vcyl') return 'Trụ đứng · ' + (C.BOTTOM_TYPES[t.bottom] || C.BOTTOM_TYPES.flat).label.toLowerCase();
    if (t.shape === 'hcyl') return 'Trụ ngang · đầu ' + (C.HEAD_TYPES[t.heads] || C.HEAD_TYPES.flat).label.toLowerCase();
    if (t.shape === 'rect') return 'Hộp chữ nhật';
    return 'Theo barem';
  };
  KN.shapeText = shapeText;

  function banners() {
    const st = KN.store;
    const out = [];
    const canWrite = KN.api.can.write();
    if (!st.txAll().length && canWrite) {
      const configured = st.tanks().some((t) => t.materialId);
      out.push(html`<div class="banner tone-info">${icon('info')}<div><strong>Bắt đầu sử dụng:</strong>
        ${st.materials().length ? '' : html`thêm <a href="#/materials">nguyên liệu</a> (khối lượng riêng); `}${configured ? '' : html`vào <a href="#/tanks">Bồn chứa</a> nhập kích thước thật và gán nguyên liệu; `}rồi ghi <strong>Đo kiểm</strong> từng bồn để có tồn đầu kỳ.</div>
        ${KN.api.can.admin() ? html`<a class="btn btn-sm" href="#/users">${icon('userPlus')}Tạo tài khoản cho nhân viên</a>` : ''}</div>`);
    }
    // Dữ liệu đã nằm trên máy chủ; quản trị viên vẫn nên giữ thêm bản sao lưu định kỳ
    const last = Date.parse(KN.app.lastBackupAt() || '') || 0;
    if (KN.api.can.admin() && st.txAll().length > 0 && Date.now() - last > 14 * 864e5) {
      out.push(html`<div class="banner tone-neutral">${icon('download')}<div>${last ? html`Lần sao lưu gần nhất trên máy này: ${fmt.dt(last)}.` : 'Máy này chưa tải file sao lưu lần nào.'} Nên tải file sao lưu định kỳ (2 tuần/lần) và cất ở nơi an toàn.</div><button type="button" class="btn btn-sm" data-action="backup">Sao lưu ngay</button></div>`);
    }
    return out;
  }

  function tiles(all, totalLedger, todayKey) {
    const st = KN.store;
    const s = st.settings;
    const withData = all.filter((m) => m.hasData);
    const stock = withData.reduce((a, m) => a + m.balanceKg, 0);
    const capL = all.reduce((a, m) => a + m.capL, 0);
    const volL = withData.reduce((a, m) => a + Math.max(0, m.volL), 0);
    const today = totalLedger.find((d) => d.key === todayKey);
    const done = totalLedger.filter((d) => d.key !== todayKey);
    const avg = done.length ? done.reduce((a, d) => a + d.consumption, 0) / done.length : 0;
    const last7 = totalLedger.slice(-7);
    const refill7 = last7.reduce((a, d) => a + d.refill, 0);
    const refill7n = last7.reduce((a, d) => a + d.refillCount, 0);
    const attn = all.filter((m) => ATTN.has(m.status));
    const crit = attn.filter((m) => m.status === 'critical' || m.status === 'empty' || m.status === 'over').length;
    const low = attn.filter((m) => m.status === 'low').length;
    const reo = attn.filter((m) => m.status === 'reorder').length;
    const soon = all.filter((m) => m.daysLeft != null && Number.isFinite(m.daysLeft) && m.daysLeft <= s.forecastWarnDays).length;
    const tile = (ic, tone, label, value, sub, href) => {
      const inner = html`<div class="tile-top"><div class="tile-label">${label}</div><span class="tile-ic tone-${tone}" aria-hidden="true">${icon(ic)}</span></div><div class="tile-value">${value}</div><div class="tile-sub">${sub}</div>`;
      return href ? html`<a class="tile tile-link" href="${href}">${inner}</a>` : html`<div class="tile">${inner}</div>`;
    };
    return html`
      ${tile('database', 'info', 'Tổng tồn trong bồn', fmt.kg(stock, 0), `${withData.length}/${all.length} bồn có dữ liệu · ${fmt.pct(capL ? (volL / capL) * 100 : 0)} tổng dung tích`)}
      ${tile('activity', 'info', 'Tiêu thụ hôm nay', fmt.kg(today ? today.consumption : 0, 0), `TB ${done.length} ngày trước: ${fmt.kg(avg, 0)}/ngày`, '#/consumption')}
      ${tile('truck', 'info', 'Nạp 7 ngày qua', fmt.kg(refill7, 0), `${refill7n} lần nạp`, '#/refills')}
      ${tile(attn.length ? 'alert' : 'check', crit ? 'critical' : attn.length ? 'serious' : 'good', 'Bồn cần chú ý', String(attn.length), `${crit} khẩn · ${low} mức thấp · ${reo} cần nạp sớm`, '#/tanks?f=attention')}
      ${tile('clock', soon ? 'warning' : 'good', `Sắp hết trong ${s.forecastWarnDays} ngày`, String(soon), `Theo TB tiêu thụ ${s.avgWindowDays} ngày`)}`;
  }

  function alerts(all) {
    const s = KN.store.settings;
    const list = all
      .filter((m) => ATTN.has(m.status) || (m.daysLeft != null && Number.isFinite(m.daysLeft) && m.daysLeft <= s.forecastWarnDays))
      .sort((a, b) => b.info.rank - a.info.rank || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
    if (!all.length) return empty('Chưa có bồn nào', 'Khởi tạo kho dữ liệu hoặc thêm bồn ở mục Bồn chứa.');
    if (all.every((m) => m.status === 'nodata')) return empty('Chưa có số liệu tồn', 'Đo mức hoặc ghi lần nạp đầu tiên cho từng bồn để bắt đầu theo dõi và cảnh báo.');
    if (!list.length) return html`<div class="all-good">${icon('check')}<div><strong>Tất cả bồn ở mức an toàn.</strong><p class="muted">Không có bồn dưới ngưỡng hay sắp hết trong ${s.forecastWarnDays} ngày tới.</p></div></div>`;
    return html`<ul class="alert-list">${list.slice(0, 8).map((m) => html`
      <li class="alert-row">
        ${badge(m.status)}
        <div class="alert-main">
          <a href="#/tank/${encodeURIComponent(m.tank.id)}"><strong>${m.tank.code}</strong> · ${m.material ? m.material.name : 'Chưa gán nguyên liệu'}</a>
          <div class="muted small">${m.status === 'over'
            ? html`${fmt.pct(m.pct)} — vượt mức nạp an toàn ${fmt.n(m.maxFillPct, 0)}%`
            : html`${fmt.pct(m.pct)} · ${fmt.kg(m.balanceKg)} · còn ${fmt.days(m.daysLeft)}${m.emptyAt ? html` · hết khoảng ${fmt.dtShort(m.emptyAt)}` : ''}`}</div>
        </div>
        ${m.status === 'over' ? '' : html`<button type="button" class="btn btn-sm" data-action="refill" data-tank="${m.tank.id}">${icon('refill')}Nạp</button>`}
      </li>`)}</ul>
      ${list.length > 8 ? html`<p class="muted small">… và ${list.length - 8} bồn khác.</p>` : ''}`;
  }

  const tankCard = (m) => KN.charts.station(m);

  function grid(all) {
    let list = all;
    if (state.filter === 'attention') list = list.filter((m) => ATTN.has(m.status));
    if (state.material) list = list.filter((m) => m.tank.materialId === state.material);
    if (!list.length) return empty('Không có bồn phù hợp', 'Thử bỏ bộ lọc.');
    return list.map(tankCard);
  }

  function drawGrid(root, all) {
    const list = all || KN.store.tanksSorted().map((t) => KN.store.metrics(t.id));
    root.querySelector('[data-slot="grid"]').innerHTML = html`${grid(list)}`;
  }

  function chart(root, totalLedger, todayKey) {
    const done = totalLedger.filter((d) => d.key !== todayKey);
    const avg = done.length ? done.reduce((a, d) => a + d.consumption, 0) / done.length : null;
    KN.charts.barChart(root.querySelector('[data-slot="chart"]'), {
      height: 230,
      unit: 'kg',
      ariaLabel: 'Tiêu thụ theo ngày, tất cả bồn, 14 ngày gần nhất',
      refLine: avg != null ? { value: avg, label: `TB ${done.length} ngày: ${fmt.kg(avg, 0)}` } : null,
      data: totalLedger.map((d) => ({
        label: fmt.dayShort(d.key),
        value: d.consumption,
        partial: d.key === todayKey,
        tipTitle: `${fmt.weekday(d.key)} ${fmt.dayKey(d.key)}${d.key === todayKey ? ' (đang trong ngày)' : ''}`,
        tip: [
          { value: fmt.kg(d.consumption), label: 'tiêu thụ thực tế' },
          { value: fmt.kg(d.usage), label: 'xuất đã ghi' },
          { value: fmt.kg(d.refill), label: `nạp vào (${d.refillCount} lần)` },
        ],
      })),
      onClick: () => { location.hash = '#/consumption'; },
    });
  }

  KN.pages = KN.pages || {};
  KN.pages.dashboard = {
    title: 'Tổng quan',
    render() {
      const mats = KN.store.materials().filter((m) => KN.store.tanks().some((t) => t.materialId === m.id));
      return html`
        <div class="banners" data-slot="banners"></div>
        <section class="tiles" data-slot="tiles" aria-label="Chỉ số chính"></section>
        <div class="grid-2">
          <section class="card">
            <header class="card-head"><h2>Cần chú ý</h2><a class="link" href="#/tanks?f=attention">Tất cả bồn ${icon('chevronRight')}</a></header>
            <div data-slot="alerts"></div>
          </section>
          <section class="card">
            <header class="card-head"><div><h2>Tiêu thụ theo ngày</h2><p class="card-sub">Tất cả bồn · 14 ngày gần nhất và hôm nay · kg</p></div><a class="link" href="#/consumption">Báo cáo chi tiết ${icon('chevronRight')}</a></header>
            <div class="chart" data-slot="chart"></div>
          </section>
        </div>
        <section class="card">
          <header class="card-head wrap">
            <div><h2>Mức bồn hiện tại</h2><p class="card-sub">Mỗi bồn: % dung tích, tồn kg và thể tích — bấm vào bồn để xem chi tiết. <a class="link" href="#/monitor">Mở màn hình giám sát ${icon('chevronRight')}</a></p></div>
            <div class="head-tools">
              <div class="chips" role="group" aria-label="Lọc bồn">
                <button type="button" class="chip" data-filter="all" aria-pressed="${String(state.filter === 'all')}">Tất cả</button>
                <button type="button" class="chip" data-filter="attention" aria-pressed="${String(state.filter === 'attention')}">Cần chú ý</button>
              </div>
              <label class="sr-only" for="dash-mat">Lọc theo nguyên liệu</label>
              <select id="dash-mat" class="select-sm">${html`<option value="">Tất cả nguyên liệu</option>`}${mats.map((m) => html`<option value="${m.id}" ${state.material === m.id ? 'selected' : ''}>${m.code} — ${m.name}</option>`)}</select>
            </div>
          </header>
          <div class="station-grid" data-slot="grid"></div>
        </section>`;
    },
    mount(root) {
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-filter]');
        if (!b) return;
        state.filter = b.dataset.filter;
        root.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        drawGrid(root);
      });
      root.querySelector('#dash-mat').addEventListener('change', (e) => {
        state.material = e.target.value;
        drawGrid(root);
      });
      this.update(root);
    },
    update(root) {
      const st = KN.store;
      const now = Date.now();
      const all = st.tanksSorted().map((t) => st.metrics(t.id, now));
      const todayKey = st.keyOf()(now);
      const { total } = st.ledgers(st.tanks().map((t) => t.id), C.addDays(todayKey, -14), todayKey);
      root.querySelector('[data-slot="banners"]').innerHTML = html`${banners()}`;
      root.querySelector('[data-slot="tiles"]').innerHTML = tiles(all, total, todayKey);
      root.querySelector('[data-slot="alerts"]').innerHTML = alerts(all);
      drawGrid(root, all);
      chart(root, total, todayKey);
    },
  };
})();
