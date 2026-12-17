/* KovaNano — Trang Nguyên liệu */
(function () {
  'use strict';
  const KN = window.KN;
  const fmt = KN.fmt;
  const { html, icon, empty } = KN.ui;

  function rows() {
    const st = KN.store;
    const mets = st.tanksSorted().map((t) => st.metrics(t.id));
    return [...st.materials()]
      .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }))
      .map((m) => {
        const ms = mets.filter((x) => x.tank.materialId === m.id);
        const data = ms.filter((x) => x.hasData);
        const adus = data.filter((x) => x.adu != null);
        const kg = data.reduce((a, x) => a + x.balanceKg, 0);
        const usable = data.reduce((a, x) => a + x.usableKg, 0);
        const adu = adus.length ? adus.reduce((a, x) => a + x.adu, 0) : null;
        return {
          m, tanks: ms, kg, usable, adu,
          L: data.reduce((a, x) => a + x.volL, 0),
          capL: ms.reduce((a, x) => a + x.capL, 0),
          ullKg: data.reduce((a, x) => a + x.ullageKg, 0),
          days: adu == null ? null : adu > 1e-9 ? usable / adu : Infinity,
          worst: ms.reduce((w, x) => (!w || x.info.rank > w.info.rank ? x : w), null),
        };
      });
  }

  function body() {
    const list = rows();
    const unassigned = KN.store.tanks().filter((t) => !t.materialId || !KN.store.material(t.materialId));
    if (!list.length) return empty('Chưa có nguyên liệu', 'Thêm nguyên liệu với khối lượng riêng để quy đổi kg ↔ lít.', html`<button type="button" class="btn btn-primary" data-action="material-new">${icon('plus')}Thêm nguyên liệu</button>`);
    return html`
      <div class="table-wrap"><table class="data">
        <caption class="sr-only">Danh mục nguyên liệu và tồn kho theo nguyên liệu</caption>
        <thead><tr>
          <th>Mã</th><th>Tên nguyên liệu</th><th class="num">KLR (kg/L)</th><th class="num">Chờ hàng</th><th class="num">Dự phòng</th>
          <th>Bồn đang chứa</th><th class="num">Tồn (kg)</th><th class="num">Thể tích (L)</th><th class="num">Còn nạp được (kg)</th>
          <th class="num">TB tiêu thụ/ngày (kg)</th><th class="num">Đủ dùng</th><th class="actions"><span class="sr-only">Sửa</span></th>
        </tr></thead>
        <tbody>${list.map((r) => html`<tr>
          <td class="strong">${r.m.code}</td>
          <td>${r.m.name}${r.m.note ? html`<div class="muted small">${r.m.note}</div>` : ''}</td>
          <td class="num">${fmt.fixed(r.m.density, 3)}</td>
          <td class="num">${fmt.n(r.m.leadTimeDays || 0)} ngày</td>
          <td class="num">${fmt.n(r.m.safetyDays || 0)} ngày</td>
          <td>${r.tanks.length ? html`<span class="tank-links">${r.tanks.map((x) => html`<a href="#/tank/${encodeURIComponent(x.tank.id)}" class="tag tone-${x.info.tone}" title="${x.tank.code}: ${x.info.label}">${x.tank.code}</a>`)}</span>` : html`<span class="muted">Chưa có bồn</span>`}</td>
          <td class="num strong">${r.tanks.length ? fmt.n(r.kg, 0) : '—'}</td>
          <td class="num">${r.tanks.length ? fmt.n(r.L, 0) : '—'}</td>
          <td class="num">${r.tanks.length ? fmt.n(r.ullKg, 0) : '—'}</td>
          <td class="num">${r.adu == null ? '—' : fmt.n(r.adu, 1)}</td>
          <td class="num">${fmt.days(r.days)}</td>
          <td class="actions"><button type="button" class="btn btn-sm btn-ghost" data-action="material-edit" data-id="${r.m.id}" title="Sửa ${r.m.code}">${icon('pencil')}<span class="sr-only">Sửa nguyên liệu ${r.m.code}</span></button></td>
        </tr>`)}</tbody>
      </table></div>
      ${unassigned.length ? html`<p class="muted small">${unassigned.length} bồn chưa gán nguyên liệu: ${unassigned.map((t) => t.code).join(', ')}. Các bồn này tạm dùng KLR = 1,000 kg/L.</p>` : ''}
      <p class="muted small">Đủ dùng = (tồn − thể tích chết) / tổng TB tiêu thụ/ngày của các bồn cùng nguyên liệu. Điểm cần nạp của từng bồn = TB tiêu thụ/ngày × (chờ hàng + dự phòng) + thể tích chết.</p>`;
  }

  function exportMaterials() {
    const list = rows();
    KN.ui.exportXlsx(`Nguyen_lieu_${KN.ui.stamp()}.xlsx`, [{
      name: 'Nguyên liệu',
      title: 'DANH MỤC & TỒN KHO THEO NGUYÊN LIỆU',
      note: `Thời điểm: ${fmt.dt(Date.now())}`,
      columns: [
        { header: 'Mã', type: 'text', width: 9 },
        { header: 'Tên nguyên liệu', type: 'text', width: 28 },
        { header: 'KLR (kg/L)', type: 'number', decimals: 3, width: 11 },
        { header: 'Chờ hàng (ngày)', type: 'number', decimals: 1, width: 12 },
        { header: 'Dự phòng (ngày)', type: 'number', decimals: 1, width: 12 },
        { header: 'Bồn đang chứa', type: 'text', width: 24 },
        { header: 'Tồn (kg)', type: 'number', decimals: 1, width: 12 },
        { header: 'Thể tích (L)', type: 'number', decimals: 1, width: 12 },
        { header: 'Dung tích (L)', type: 'number', decimals: 0, width: 12 },
        { header: 'TB tiêu thụ/ngày (kg)', type: 'number', decimals: 1, width: 15 },
        { header: 'Đủ dùng (ngày)', type: 'number', decimals: 1, width: 12 },
        { header: 'Ghi chú', type: 'text', width: 30 },
      ],
      rows: list.map((r) => [r.m.code, r.m.name, r.m.density, r.m.leadTimeDays || 0, r.m.safetyDays || 0, r.tanks.map((x) => x.tank.code).join(', '), r.kg, r.L, r.capL, r.adu, r.days != null && Number.isFinite(r.days) ? r.days : null, r.m.note || '']),
    }]);
  }

  KN.pages.materials = {
    title: 'Nguyên liệu',
    render() {
      return html`
        <section class="card">
          <div class="toolbar">
            <p class="muted grow">Khối lượng riêng (KLR) dùng để quy đổi giữa thể tích đo được trong bồn (L) và khối lượng (kg). Thời gian chờ hàng và dự phòng dùng để tính điểm cần nạp.</p>
            <div class="toolbar-end">
              <button type="button" class="btn" data-act="xlsx">${icon('sheet')}Xuất Excel</button>
              <button type="button" class="btn btn-primary" data-action="material-new">${icon('plus')}Thêm nguyên liệu</button>
            </div>
          </div>
          <div data-slot="body">${body()}</div>
        </section>`;
    },
    mount(root) {
      root.querySelector('[data-act="xlsx"]').addEventListener('click', exportMaterials);
    },
    update(root) {
      root.querySelector('[data-slot="body"]').innerHTML = body();
    },
  };
})();
