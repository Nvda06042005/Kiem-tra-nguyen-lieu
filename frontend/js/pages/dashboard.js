/*
 * KovaNano — Trang Tổng quan: chọn kỳ (xem lại nhiều năm, như tra lịch sử) → tổng tồn kho trong kỳ viết thành phép tính
 * như báo cáo nhập – xuất – tồn (Tồn đầu kỳ + Nạp vào − Xuất dùng ± Đo mức, điều chỉnh = Tồn cuối kỳ; các số cộng lại
 * khớp nhau và khớp dòng tổng của bảng) và bảng tồn kho của MỌI bồn trong cơ sở dữ liệu.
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

  /**
   * Tổng các bồn trong kỳ thành 5 bước của phép tính tồn kho (dùng chung cho trang web và file Excel — cùng chữ, cùng số).
   * Chỉ cộng bồn đã có số liệu; số làm tròn như dòng tổng của bảng (tối đa 1 chữ số thập phân).
   */
  function flowSteps(D) {
    const known = D.rows.filter((r) => r.known);
    const sum = (f) => known.reduce((a, r) => a + f(r), 0);
    const init = sum((r) => r.s.init), measVar = sum((r) => r.s.measVar), adj = sum((r) => r.s.adj);
    const refillN = sum((r) => r.s.refillCount), usageN = sum((r) => r.s.usageCount);
    const sg = (v) => fmt.signed(v, 'kg', 1);
    const parts = [[init, 'đo lần đầu'], [measVar, 'đo lại'], [adj, 'điều chỉnh']]
      .filter(([v]) => Math.abs(v) >= 0.05).map(([v, l]) => `${l} ${sg(v)}`).join(' · ');
    const today = KN.store.keyOf()(Date.now());
    return [
      { op: '', label: 'Tồn đầu kỳ', value: sum((r) => r.s.open), sub: `Có trong bồn lúc đầu ngày ${fmt.dayKey(D.from)}` },
      { op: '+', say: 'cộng', label: 'Nạp vào', value: sum((r) => r.s.refill), href: '#/refills',
        sub: refillN ? `${fmt.n(refillN, 0)} lần nạp` : 'Không nạp lần nào' },
      { op: '−', say: 'trừ', label: 'Xuất dùng', value: sum((r) => r.s.usage), href: '#/consumption',
        sub: usageN ? `${fmt.n(usageN, 0)} lần xuất cho sản xuất` : 'Không xuất lần nào' },
      { op: '±', say: 'cộng trừ', label: 'Đo mức, điều chỉnh', value: init + measVar + adj, signed: true, href: '#/log',
        sub: parts ? parts.charAt(0).toUpperCase() + parts.slice(1) : 'Không có chênh lệch' },
      { op: '=', say: 'bằng', label: 'Tồn cuối kỳ', value: sum((r) => r.s.close), total: true,
        sub: D.to >= today ? 'Đang có trong bồn lúc này' : `Có trong bồn cuối ngày ${fmt.dayKey(D.to)}`,
        xlSub: D.to >= today ? 'Có trong bồn lúc lập báo cáo' : undefined },
    ];
  }
  /** Bồn được cộng: "Cộng 5/34 bồn đã có số liệu; 29 bồn chưa có số liệu nên chưa tính." */
  function coverage(D) {
    const known = D.rows.filter((r) => r.known).length;
    const all = D.rows.length;
    const off = D.rows.filter((r) => !r.known && !C.tankActive(r.t)).length;
    if (!known) return `Chưa bồn nào có số liệu đến ngày ${fmt.dayKey(D.to)} — ghi Đo mức mỗi bồn một lần để bắt đầu.`;
    return known === all ? `Cộng đủ ${all} bồn.` : `Cộng ${known}/${all} bồn đã có số liệu; ${all - known} bồn chưa có số liệu nên chưa tính${off ? ` (trong đó ${off} bồn không dùng)` : ''}.`;
  }
  const flowNum = (st) => (Math.abs(st.value) < 0.05 ? '0' : st.signed ? fmt.signed(st.value, '', 1) : fmt.n(st.value, 1));

  /**
   * Khối "Tổng tồn kho trong kỳ": 5 ô nối bằng dấu + − ± = (màn hình hẹp: thành danh sách dọc như phiếu tính).
   * Ô Nạp / Xuất / Đo mức bấm được để xem chi tiết. Dòng cuối: bao nhiêu bồn được cộng.
   */
  function flow(D) {
    const steps = flowSteps(D);
    return html`
      <ol class="flow" aria-label="Tồn cuối kỳ = tồn đầu kỳ + nạp vào − xuất dùng ± đo mức, điều chỉnh">${steps.map((st) => {
        const inner = html`<span class="flow-label">${st.say ? html`<span class="sr-only">${st.say} </span>` : ''}${st.label}</span>
          <span class="flow-value">${flowNum(st)}<span class="flow-unit"> kg</span></span>
          <span class="flow-sub">${st.sub}</span>`;
        return html`<li class="flow-item${st.total ? ' is-total' : ''}">
          <span class="flow-op${st.op ? '' : ' is-blank'}" aria-hidden="true">${st.op}</span>
          ${st.href ? html`<a class="flow-step" href="${st.href}">${inner}</a>` : html`<div class="flow-step">${inner}</div>`}
        </li>`;
      })}</ol>
      <p class="flow-note">${icon('info')}<span>${coverage(D)} Số của từng bồn xem ở bảng bên dưới.</span></p>`;
  }

  /** Chữ ở dòng của bồn chưa có số liệu (trang web và file Excel). */
  const noData = (D) => `Chưa có số liệu đến ngày ${fmt.dayKey(D.to)}`;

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
            const off = !C.tankActive(r.t);
            const link = html`<a href="#/tank/${encodeURIComponent(r.t.id)}">${r.t.code}</a>${label ? html` <span class="muted">${label}</span>` : ''}${off
              ? html` <span class="off-mark" title="Bồn không dùng">${icon('cross')}<span>Không dùng</span></span>` : ''}`;
            if (!r.known) {
              return html`<tr class="row-dim"><th scope="row">${link}</th><td colspan="7" class="muted">${noData(D)}</td></tr>`;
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
    // Phần đầu báo cáo: cùng 5 bước, cùng chữ và số như khối "Tổng tồn kho trong kỳ" trên trang
    KN.ui.exportXlsx(`Tong_quan_${D.from}_${D.to}.xlsx`, {
      title: 'Báo cáo tồn kho theo kỳ',
      subtitle: `Từ ngày ${fmt.dayKey(D.from)} đến ngày ${fmt.dayKey(D.to)}`,
      meta: [
        ['Kỳ báo cáo', `${range} (${D.days} ngày)`],
        ...flowSteps(D).map((st) => [`${st.op ? st.op + ' ' : ''}${st.label}`, `${flowNum(st)} kg · ${st.xlSub || st.sub}`]),
        ['Số bồn được cộng', coverage(D)],
      ],
    }, [{
      name: 'Tổng quan',
      section: 'Tồn kho từng bồn (kg)',
      note: 'Đơn vị kg. Tồn cuối kỳ = tồn đầu kỳ + nạp − xuất ± điều chỉnh ± đo mức. Cột “Đo mức ±”: lần đo đầu tiên của bồn (ghi tồn đầu) và phần chênh lệch khi đo lại so với sổ.',
      columns: [
        { header: 'Bồn', width: D.rows.some((r) => !C.tankActive(r.t)) ? 17 : 11, type: 'text' },
        { header: 'Tồn đầu kỳ', width: 13, type: 'number', decimals: 1 },
        { header: 'Nạp', width: 12, type: 'number', decimals: 1 },
        { header: 'Xuất', width: 12, type: 'number', decimals: 1 },
        { header: 'Điều chỉnh', width: 12, type: 'number', decimals: 1, signed: true },
        { header: 'Đo mức ±', width: 12, type: 'number', decimals: 1, signed: true },
        { header: 'Tồn cuối kỳ', width: 13, type: 'number', decimals: 1 },
        { header: 'Mức cuối kỳ', width: 11, type: 'number', decimals: 1, pct: true },
      ],
      rows: D.rows.map((r) => {
        const name = [r.t.code, C.tankLabel(r.t), C.tankActive(r.t) ? '' : '(không dùng)'].filter(Boolean).join(' ');
        return r.known
          ? [name, r.s.open, r.s.refill, r.s.usage, r.s.adj, r.meas, r.s.close, r.pct]
          : [name, { span: noData(D) }];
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
        <section class="card flow-card" aria-labelledby="db-flow-h">
          <header class="card-head wrap"><div><h2 id="db-flow-h">Tổng tồn kho trong kỳ</h2><p class="card-sub" data-slot="flow-period"></p></div></header>
          <div data-slot="flow"></div>
        </section>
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
      root.querySelector('[data-slot="flow-period"]').textContent = `Từ ${fmt.dayKey(D.from)} đến ${fmt.dayKey(D.to)} · ${D.days} ngày · đơn vị kg`;
      root.querySelector('[data-slot="flow"]').innerHTML = flow(D);
      root.querySelector('[data-slot="period"]').textContent = `Từ ${fmt.dayKey(D.from)} đến ${fmt.dayKey(D.to)} · ${D.days} ngày · tất cả ${D.rows.length} bồn`;
      root.querySelector('[data-slot="table"]').innerHTML = table(D);
    },
  };
})();
