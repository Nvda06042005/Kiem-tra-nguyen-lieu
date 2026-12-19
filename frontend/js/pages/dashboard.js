/*
 * KovaNano — Trang Tổng quan: chọn kỳ (xem lại nhiều năm, như tra lịch sử) → tổng tồn, đã dùng, đã nạp trong kỳ và
 * bảng tồn kho của MỌI bồn trong cơ sở dữ liệu: tồn đầu kỳ, nạp, xuất, điều chỉnh, đo mức, tồn cuối kỳ.
 * Không còn khối "Cần chú ý", "Sắp hết trong 3 ngày" hay biểu đồ — số liệu từng bồn xem trong bảng.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { html, icon, tankName } = KN.ui;

  const S = { range: { preset: '30d' } };

  function banners() {
    const st = KN.store;
    if (st.txAll().length || !KN.api.can.write()) return '';
    return html`<div class="banner tone-info">${icon('info')}<div><strong>Bắt đầu sử dụng:</strong>
      vào <a href="#/tanks">Bồn chứa</a> kiểm tra kích thước từng bồn, rồi ghi <strong>Đo mức</strong> mỗi bồn một lần để có tồn
      đầu kỳ; sau đó chỉ cần ghi phiếu <strong>Nạp</strong> và <strong>Xuất dùng</strong>.</div></div>`;
  }

  /** Số liệu kỳ đang chọn của từng bồn (mọi bồn trong cơ sở dữ liệu, kể cả bồn chưa có số liệu). */
  function data() {
    const st = KN.store;
    const kf = st.keyOf();
    const { from, to } = KN.ui.rangeNow(S.range);
    const rows = st.tanksSorted().map((t) => {
      const m = st.metrics(t.id);
      const ledger = st.replayOf(t.id).rows;
      // Có số liệu khi đã có giao dịch từ trước tới hết kỳ (tồn mang sang hoặc ghi trong kỳ)
      const known = ledger.length > 0 && kf(ledger[0].tx.ts) <= to;
      const s = C.periodSummary(ledger, from, to, kf);
      const meas = s.init + s.measVar;
      const pct = known && m.capL > 0 ? (s.close / m.density / m.capL) * 100 : null;
      return { t, m, s, meas, known, pct };
    });
    return { from, to, rows, days: C.daysBetweenKeys(from, to) + 1 };
  }

  function tiles(D) {
    const known = D.rows.filter((r) => r.known);
    const sum = (f) => known.reduce((a, r) => a + f(r), 0);
    const tile = (ic, label, value, sub, href) => {
      const inner = html`<div class="tile-top"><div class="tile-label">${label}</div><span class="tile-ic tone-info" aria-hidden="true">${icon(ic)}</span></div><div class="tile-value">${value}</div><div class="tile-sub">${sub}</div>`;
      return href ? html`<a class="tile tile-link" href="${href}">${inner}</a>` : html`<div class="tile">${inner}</div>`;
    };
    return html`
      ${tile('database', 'Tổng tồn cuối kỳ', fmt.kg(sum((r) => r.s.close), 0), `${known.length}/${D.rows.length} bồn có số liệu · đến hết ${fmt.dayKey(D.to)}`)}
      ${tile('activity', 'Tiêu thụ trong kỳ', fmt.kg(sum((r) => r.s.usage), 0), `${fmt.n(sum((r) => r.s.usageCount), 0)} phiếu xuất dùng · ${D.days} ngày`, '#/consumption')}
      ${tile('truck', 'Nạp trong kỳ', fmt.kg(sum((r) => r.s.refill), 0), `${fmt.n(sum((r) => r.s.refillCount), 0)} lần nạp`, '#/refills')}`;
  }

  function table(D) {
    if (!D.rows.length) {
      return KN.ui.empty('Chưa có bồn nào', 'Thêm bồn ở mục Bồn chứa.', html`<a class="btn" href="#/tanks">${icon('tank')}Bồn chứa</a>`);
    }
    const known = D.rows.filter((r) => r.known);
    const sum = (f) => known.reduce((a, r) => a + f(r), 0);
    const n1 = (v) => (Math.abs(v) < 1e-9 ? '0' : fmt.n(v, 1));
    const sg = (v) => (Math.abs(v) < 1e-9 ? '0' : fmt.signed(v, '', 1));
    return html`
      <div class="table-wrap">
        <table class="data overview-table">
          <caption class="sr-only">Tồn kho từng bồn từ ${fmt.dayKey(D.from)} đến ${fmt.dayKey(D.to)} (kg)</caption>
          <thead><tr>
            <th scope="col">Bồn</th>
            <th scope="col" class="num">Tồn đầu kỳ</th>
            <th scope="col" class="num">Nạp</th>
            <th scope="col" class="num">Xuất</th>
            <th scope="col" class="num">Điều chỉnh</th>
            <th scope="col" class="num" title="Tồn ghi bằng đo mức lần đầu và chênh lệch khi đo lại">Đo mức ±</th>
            <th scope="col" class="num">Tồn cuối kỳ</th>
            <th scope="col" class="num">Mức cuối kỳ</th>
          </tr></thead>
          <tbody>${D.rows.map((r) => {
            const label = C.tankLabel(r.t);
            const link = html`<a href="#/tank/${encodeURIComponent(r.t.id)}">${r.t.code}</a>${label ? html` <span class="muted">${label}</span>` : ''}`;
            if (!r.known) {
              return html`<tr class="row-dim"><th scope="row">${link}</th><td colspan="7" class="muted">Chưa có số liệu đến ngày ${fmt.dayKey(D.to)}</td></tr>`;
            }
            return html`<tr>
              <th scope="row">${link}</th>
              <td class="num">${n1(r.s.open)}</td>
              <td class="num">${n1(r.s.refill)}</td>
              <td class="num">${n1(r.s.usage)}</td>
              <td class="num">${sg(r.s.adj)}</td>
              <td class="num">${sg(r.meas)}</td>
              <td class="num strong">${n1(r.s.close)}</td>
              <td class="num">${r.pct == null ? '—' : fmt.pct(r.pct)}</td>
            </tr>`;
          })}</tbody>
          <tfoot><tr>
            <th scope="row">Tổng ${known.length} bồn</th>
            <td class="num">${n1(sum((r) => r.s.open))}</td>
            <td class="num">${n1(sum((r) => r.s.refill))}</td>
            <td class="num">${n1(sum((r) => r.s.usage))}</td>
            <td class="num">${sg(sum((r) => r.s.adj))}</td>
            <td class="num">${sg(sum((r) => r.meas))}</td>
            <td class="num strong">${n1(sum((r) => r.s.close))}</td>
            <td></td>
          </tr></tfoot>
        </table>
      </div>
      <p class="muted small">Đơn vị kg. Tồn cuối kỳ = tồn đầu kỳ + nạp − xuất ± điều chỉnh ± đo mức. Cột “Đo mức ±”: lần đo đầu tiên của bồn
        (ghi tồn đầu) và phần chênh lệch khi đo lại so với sổ.</p>`;
  }

  /** Excel: đúng các cột của bảng Tổng quan, các ô chỉ số ở phần đầu, dòng tổng như chân bảng. */
  function exportOverview(D) {
    const known = D.rows.filter((r) => r.known);
    const sum = (fn) => known.reduce((a, r) => a + fn(r), 0);
    const range = `${fmt.dayKey(D.from)} – ${fmt.dayKey(D.to)}`;
    KN.ui.exportXlsx(`Tong_quan_${D.from}_${D.to}.xlsx`, {
      title: 'Báo cáo tồn kho theo kỳ',
      subtitle: `Từ ngày ${fmt.dayKey(D.from)} đến ngày ${fmt.dayKey(D.to)}`,
      meta: [
        ['Kỳ báo cáo', `${range} (${D.days} ngày)`],
        ['Tổng tồn cuối kỳ', `${fmt.kg(sum((r) => r.s.close), 0)} · ${known.length}/${D.rows.length} bồn có số liệu`],
        ['Tiêu thụ trong kỳ', `${fmt.kg(sum((r) => r.s.usage), 0)} · ${fmt.n(sum((r) => r.s.usageCount), 0)} phiếu xuất dùng`],
        ['Nạp trong kỳ', `${fmt.kg(sum((r) => r.s.refill), 0)} · ${fmt.n(sum((r) => r.s.refillCount), 0)} lần nạp`],
      ],
    }, [{
      name: 'Tổng quan',
      section: 'Tồn kho từng bồn (kg)',
      note: 'Đơn vị kg. Tồn cuối kỳ = tồn đầu kỳ + nạp − xuất ± điều chỉnh ± đo mức. Cột “Đo mức ±”: lần đo đầu tiên của bồn (ghi tồn đầu) và phần chênh lệch khi đo lại so với sổ.',
      columns: [
        { header: 'Bồn', width: 11, type: 'text' },
        { header: 'Tồn đầu kỳ', width: 13, type: 'number', decimals: 1 },
        { header: 'Nạp', width: 12, type: 'number', decimals: 1 },
        { header: 'Xuất', width: 12, type: 'number', decimals: 1 },
        { header: 'Điều chỉnh', width: 12, type: 'number', decimals: 1, signed: true },
        { header: 'Đo mức ±', width: 12, type: 'number', decimals: 1, signed: true },
        { header: 'Tồn cuối kỳ', width: 13, type: 'number', decimals: 1 },
        { header: 'Mức cuối kỳ', width: 11, type: 'number', decimals: 1, pct: true },
      ],
      rows: D.rows.map((r) => {
        const name = [r.t.code, C.tankLabel(r.t)].filter(Boolean).join(' ');
        return r.known
          ? [name, r.s.open, r.s.refill, r.s.usage, r.s.adj, r.meas, r.s.close, r.pct]
          : [name, { span: `Chưa có số liệu đến ngày ${fmt.dayKey(D.to)}` }];
      }),
      totals: [`Tổng ${known.length} bồn`, sum((r) => r.s.open), sum((r) => r.s.refill), sum((r) => r.s.usage), sum((r) => r.s.adj),
        sum((r) => r.meas), sum((r) => r.s.close), null],
      empty: 'Chưa có bồn nào.',
    }]);
  }

  KN.pages = KN.pages || {};
  KN.pages.dashboard = {
    title: 'Tổng quan',
    render() {
      return html`
        <div class="banners" data-slot="banners"></div>
        <section class="card filters" aria-label="Chọn kỳ xem">
          <div class="toolbar">
            ${KN.ui.rangeControls(S.range, 'db')}
            <div class="toolbar-end"><button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button></div>
          </div>
        </section>
        <section class="tiles" data-slot="tiles" aria-label="Chỉ số trong kỳ"></section>
        <section class="card">
          <header class="card-head wrap"><div><h2>Tồn kho từng bồn</h2><p class="card-sub" data-slot="period"></p></div></header>
          <div data-slot="table"></div>
        </section>`;
    },
    mount(root) {
      KN.ui.bindRange(root, S.range, () => this.update(root));
      root.querySelector('[data-act="xlsx"]').addEventListener('click', () => exportOverview(data()));
      this.update(root);
    },
    update(root) {
      const D = data();
      root.querySelector('[data-slot="banners"]').innerHTML = html`${banners()}`;
      root.querySelector('[data-slot="tiles"]').innerHTML = tiles(D);
      root.querySelector('[data-slot="period"]').textContent = `Từ ${fmt.dayKey(D.from)} đến ${fmt.dayKey(D.to)} · ${D.days} ngày · tất cả ${D.rows.length} bồn`;
      root.querySelector('[data-slot="table"]').innerHTML = table(D);
    },
  };
})();
