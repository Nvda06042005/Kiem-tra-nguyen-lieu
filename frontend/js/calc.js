/*
 * KovaNano — Module tính toán bồn & tồn kho nguyên liệu (thuần, không dùng DOM).
 * Chạy được trong trình duyệt (window.KNCalc) và trong Node (require) để kiểm thử.
 *
 * Quy ước đơn vị: kích thước bồn = mm, thể tích = lít (L), khối lượng = kg,
 * khối lượng riêng (KLR) = kg/L.  1 L = 1.000.000 mm³.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KNCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PI = Math.PI;
  const MM3_PER_L = 1e6;
  const EPS = 1e-9;

  const num = (v, d = 0) => {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : d;
  };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  /* ------------------------------------------------------------------ *
   *  HÌNH HỌC BỒN
   * ------------------------------------------------------------------ */

  /** Diện tích hình viên phân (circular segment) cao h trong đường tròn bán kính R. */
  function segmentArea(R, h) {
    if (R <= 0 || h <= 0) return 0;
    if (h >= 2 * R) return PI * R * R;
    const x = R - h;
    return R * R * Math.acos(x / R) - x * Math.sqrt(2 * R * h - h * h);
  }

  /**
   * Kiểu đầu bồn nằm ngang. Thể tích chất lỏng trong MỘT đầu ở mức h:
   *   V = C · (π/6) · h² · (3R − h)      (Neutrium)
   * C = độ sâu tương đương / R: elip 2:1 → 0,5; bán cầu → 1; chỏm cầu ASME F&D ≈ 0,30939.
   */
  const HEAD_TYPES = {
    flat: { label: 'Phẳng', C: () => 0, depth: () => 0 },
    ellip21: { label: 'Elip 2:1', C: () => 0.5, depth: (D) => D / 4 },
    hemi: { label: 'Bán cầu', C: () => 1, depth: (D) => D / 2 },
    tori: { label: 'Chỏm cầu ASME F&D (gần đúng)', C: () => 0.30939, depth: (D) => 0.1693 * D },
    custom: { label: 'Elip — tự nhập độ sâu', C: (D, z) => (D > 0 ? (2 * z) / D : 0), depth: (D, z) => z },
  };

  /** Kiểu đáy bồn trụ đứng. */
  const BOTTOM_TYPES = {
    flat: { label: 'Đáy phẳng' },
    cone: { label: 'Đáy côn' },
    ellip21: { label: 'Đáy elip 2:1' },
    hemi: { label: 'Đáy bán cầu' },
    dish: { label: 'Đáy elip — tự nhập độ sâu' },
  };

  const SHAPES = {
    vcyl: { label: 'Trụ đứng', hint: 'Bồn trụ đứng: đáy phẳng, đáy côn hoặc đáy elip/bán cầu.' },
    hcyl: { label: 'Trụ nằm ngang', hint: 'Bồn trụ nằm ngang: đầu phẳng, elip 2:1, bán cầu hoặc chỏm cầu.' },
    rect: { label: 'Hộp chữ nhật / IBC', hint: 'Bồn, thùng hình hộp; tank IBC 1000 L.' },
    table: { label: 'Theo barem (bảng hiệu chuẩn)', hint: 'Nhập bảng chiều cao → thể tích từ biên bản kiểm định/hiệu chuẩn bồn.' },
  };

  /**
   * Loại bồn của xưởng — tên đúng như mã lưu trong cơ sở dữ liệu (extra.models): hình bồn hiện trên màn hình giám sát
   * (img: ảnh trong assets/tanks) và thể tích danh định m3 (m³) — chọn hình ở form bồn thì tự điền thể tích bồn (sửa được).
   * Thể tích vẫn tính theo hình dạng và kích thước bồn đã lưu.
   * Một mã bồn có thể gồm 2 bồn đặt cạnh nhau (VD bồn 117: 6m3 và 20m3) → models có 2 phần tử, mỗi bồn là một bồn riêng
   * (xem tankUnits).
   */
  const TANK_MODELS = {
    '2m3': { label: '2m3', m3: 2, img: 'bon-2m3.webp' },
    '6m3': { label: '6m3', m3: 6, img: 'bon-6m3.webp' },
    '7m3': { label: '7m3', m3: 7, img: 'bon-7m3.webp' },
    '14m3': { label: '14m3', m3: 14, img: 'bon-14m3.webp' },
    '20m3': { label: '20m3', m3: 20, img: 'bon-20m3.webp' },
    tote: { label: 'Tote', m3: 1, img: 'tote.webp' },
    phuy: { label: 'Phuy', m3: 0.2, img: 'phuy.webp' },
  };
  const MAX_TANK_MODELS = 2;

  /** Các loại bồn hợp lệ của một bồn (bỏ giá trị lạ, tối đa 2). */
  function tankModels(t) {
    const list = t && Array.isArray(t.models) ? t.models : [];
    return list.filter((k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(TANK_MODELS, k)).slice(0, MAX_TANK_MODELS);
  }

  /** Tên loại bồn để hiển thị, VD "6m3 + 20m3"; chưa chọn thì chuỗi rỗng. */
  function tankModelText(t) {
    return tankModels(t).map((k) => TANK_MODELS[k].label).join(' + ');
  }

  /**
   * Nhóm bồn trên Màn hình giám sát (theo danh sách của xưởng):
   *   chất rắn: bồn 214, 215 · pasti: 205 (P3), 206 (PC), 207 (P6), 208 (P5), 218 (PD2), 219 (PA)
   *   chất lỏng: mọi bồn trừ nhóm chất rắn (nên gồm cả các bồn pasti).
   * Bồn mới hoặc bồn muốn đổi nhóm: chọn "Nhóm giám sát" trong cấu hình bồn (lưu ở trường group, cột extra).
   */
  const TANK_GROUPS = {
    liquid: { label: 'Kiểm soát chất lỏng', short: 'Chất lỏng' },
    solid: { label: 'Kiểm soát chất rắn', short: 'Chất rắn' },
    pasti: { label: 'Kiểm soát pasti', short: 'Pasti' },
  };
  const GROUP_OF_CODE = { 214: 'solid', 215: 'solid', 205: 'pasti', 206: 'pasti', 207: 'pasti', 208: 'pasti', 218: 'pasti', 219: 'pasti' };
  /** Tên gọi của bồn pasti ở xưởng. */
  const PASTI_LABELS = { 205: 'P3', 206: 'PC', 207: 'P6', 208: 'P5', 218: 'PD2', 219: 'PA' };
  const codeKey = (t) => String((t && t.code) || '').trim().toLowerCase();

  /** Nhóm của 1 bồn: 'liquid' | 'solid' | 'pasti' (chọn trong cấu hình bồn, chưa chọn thì theo mã bồn). */
  function tankGroup(t) {
    if (t && Object.prototype.hasOwnProperty.call(TANK_GROUPS, t.group)) return t.group;
    return GROUP_OF_CODE[codeKey(t)] || 'liquid';
  }
  /** Bồn có hiện trong nhóm g không — nhóm chất lỏng gồm mọi bồn không thuộc chất rắn. */
  function inGroup(t, g) {
    const own = tankGroup(t);
    return g === 'liquid' ? own !== 'solid' : own === g;
  }
  /**
   * Tên riêng hiện cạnh mã bồn: tên gọi của bồn pasti (VD bồn 208 là "P5"), tên từng bồn của mã gồm 2 bồn (VD "6m3");
   * không có thì chuỗi rỗng.
   */
  function tankLabel(t) {
    return [PASTI_LABELS[codeKey(t)], t && t.partName].filter(Boolean).join(' · ');
  }
  /** Tên bồn viết trong câu: "101"; bồn của mã gồm 2 bồn: "117 (6m3)". */
  const tankRef = (t) => (t && t.partName ? `${t.code} (${t.partName})` : String((t && t.code) || ''));

  /**
   * Loại của bồn (ô "Loại"): Lỏng, Bột, Tote, Phuy — để biết bồn chứa gì / là bồn gì và lọc trên Màn hình giám sát.
   * Chưa chọn thì tự theo hình bồn và nhóm: hình tote → Tote, hình phuy → Phuy, nhóm chất rắn (214, 215) → Bột,
   * còn lại → Lỏng. Chọn khác mặc định thì lưu ở trường kind (cột extra).
   */
  const TANK_KINDS = {
    liquid: { label: 'Lỏng' },
    powder: { label: 'Bột' },
    tote: { label: 'Tote' },
    drum: { label: 'Phuy' },
  };
  function defaultKind(t) {
    const ms = tankModels(t);
    if (ms.includes('tote')) return 'tote';
    if (ms.includes('phuy')) return 'drum';
    return tankGroup(t) === 'solid' ? 'powder' : 'liquid';
  }
  /** Loại của 1 bồn: 'liquid' | 'powder' | 'tote' | 'drum'. */
  function tankKind(t) {
    return t && Object.prototype.hasOwnProperty.call(TANK_KINDS, t.kind) ? t.kind : defaultKind(t);
  }

  /**
   * Bồn đang dùng hay không (nút gạt xanh ✓ / đỏ ✕) — cho mọi mã bồn, kể cả tote và phuy. Chỉ lưu khi tắt:
   * active = false (cột extra); không có trường này là đang dùng. Bồn không dùng có trạng thái "Không dùng", không báo
   * cảnh báo và không tính là bồn cần chú ý; tồn kho, lịch sử giữ nguyên.
   */
  function tankActive(t) {
    return !(t && t.active === false);
  }

  /* ------------------------------------------------------------------ *
   *  MÃ GỒM 2 BỒN (VD 117: 6m3 và 20m3 · 125: 20m3 và 14m3)
   *  Mỗi bồn là một bồn riêng: sổ kho (đo mức, nạp, xuất, điều chỉnh), thể tích, đường kính, ngưỡng cảnh báo, nút bật / tắt.
   *  Trong cơ sở dữ liệu cả mã vẫn là một dòng bồn; phần riêng của từng bồn ở trường parts (cột extra), đúng thứ tự hình:
   *  [{ off: true, capL (L), D (mm), alert }, …]. Giao dịch ghi part = 1 | 2 (cột extra) cho biết là của bồn nào.
   * ------------------------------------------------------------------ */
  /**
   * Phần riêng của hai bồn → [{ i, key, name, m3 (danh định), on, capL (L), D (mm), alert }]; mã chỉ có một bồn → [].
   * capL / D = null khi chưa nhập lần nào. Mã chưa có parts: kích thước chung đang lưu là của một bồn (sizeOwner), ngưỡng
   * cảnh báo chung dùng cho cả hai bồn.
   */
  function tankParts(t) {
    const keys = tankModels(t);
    if (keys.length < 2) return [];
    const own = Array.isArray(t.parts);
    const saved = keys.map((k, i) => (own && t.parts[i] && typeof t.parts[i] === 'object' ? t.parts[i] : {}));
    const both = saved.every((p) => p.off === true); // mã đang bật mà cả hai bồn ghi là tắt (dữ liệu lệch) → coi như dùng cả hai
    const pos = (v) => (num(v) > 0 ? num(v) : null);
    const parts = keys.map((k, i) => ({
      i, key: k, m3: TANK_MODELS[k].m3,
      name: TANK_MODELS[k].label + (keys[0] === keys[1] ? ` số ${i + 1}` : ''),
      on: tankActive(t) && (both || saved[i].off !== true),
      capL: pos(saved[i].capL), D: pos(saved[i].D), alert: saved[i].alert || t.alert || null,
    }));
    const k = own ? -1 : sizeOwner(t);
    if (k >= 0) Object.assign(parts[k], { capL: Math.round(geometry(t).capacityL * 10) / 10, D: num(t.D) });
    return parts;
  }
  /**
   * Kích thước chung đang lưu của mã gồm 2 bồn là của bồn nào (0 | 1): bồn có thể tích danh định gần nhất, lệch tới 20%
   * (VD 6,65 m³ là bồn 6m3); gần với tổng hai bồn hoặc không gần bồn nào → −1.
   */
  function sizeOwner(t) {
    const geo = t.shape === 'vcyl' ? geometry(t) : null;
    if (!geo || !geo.valid) return -1;
    const m3 = tankModels(t).map((k) => TANK_MODELS[k].m3);
    const off = [...m3, m3[0] + m3[1]].map((v) => Math.abs(geo.capacityL / 1000 - v) / v);
    const k = off.indexOf(Math.min(...off));
    return k < 2 && off[k] <= 0.2 ? k : -1;
  }
  /**
   * Phiếu ghi từ khi cả mã còn chung một sổ mà không cho biết bồn nào thì tính cho bồn này (1 | 2): đã chốt trong cấu hình
   * (basePart, cột extra) hoặc bồn mang kích thước chung của mã, không rõ thì bồn thứ nhất.
   */
  const basePart = (t) => (t.basePart === 1 || t.basePart === 2 ? t.basePart : sizeOwner(t) + 1 || 1);
  /** Cấu hình của mã với phần riêng của hai bồn (parts: kết quả tankParts đã sửa). Cả hai bồn tắt thì mã có active = false. */
  function withParts(t, parts) {
    const out = { ...t, basePart: basePart(t) };
    out.parts = parts.map((p) => ({
      ...(p.on ? {} : { off: true }), ...(p.capL > 0 ? { capL: p.capL } : {}), ...(p.D > 0 ? { D: p.D } : {}), ...(p.alert ? { alert: p.alert } : {}),
    }));
    delete out.alert; // ngưỡng cảnh báo đã nằm ở từng bồn
    if (parts.some((p) => p.on)) delete out.active;
    else out.active = false;
    return out;
  }
  /** id của từng bồn trong mã gồm 2 bồn, VD "t117~2" = bồn thứ hai của mã t117. */
  const unitId = (codeId, part) => `${codeId}~${part}`;
  /** id bồn → [id của mã, 1 | 2]; id của mã → [id, 0]. */
  function parseUnitId(id) {
    const m = /^(.+)~([12])$/.exec(String(id == null ? '' : id));
    return m ? [m[1], +m[2]] : [id, 0];
  }
  /**
   * Các bồn của một mã. Mã một bồn → [chính nó]. Mã gồm 2 bồn → 2 đối tượng có đủ trường như một bồn bình thường (dùng được ở
   * mọi chỗ cần một bồn), thêm: codeId (id của mã), part (1 | 2), partName ("6m3"), capL (thể tích, L — chưa nhập thì theo loại
   * bồn), noD = true khi chưa nhập đường kính (D chỉ là số tạm để có dung tích, không hiển thị, không tính chiều cao mức).
   */
  function tankUnits(t) {
    const parts = tankParts(t);
    if (!parts.length) return [t];
    return parts.map((p) => {
      const capL = p.capL || p.m3 * 1000;
      const u = { ...t, id: unitId(t.id, p.i + 1), codeId: t.id, part: p.i + 1, partName: p.name, models: [p.key], alert: p.alert, active: false, noD: true };
      ['parts', 'basePart', ...(p.alert ? [] : ['alert']), ...(p.on ? ['active'] : [])].forEach((k) => { delete u[k]; });
      const sized = p.D ? resizeTank(u, p.D, capL) : null;
      return sized || { ...u, ...resizeTank(u, Math.round(1000 * Math.cbrt(capL / 1000)), capL), noD: true };
    });
  }
  /** Bồn t (trụ đứng) với đường kính Dmm (mm) và thể tích capL (L) mới; null nếu thể tích không đủ cho kiểu đáy bồn. */
  function resizeTank(t, Dmm, capL) {
    if (!t.part) return fitVcyl(t, Dmm, capL);
    const fit = fitVcyl(t, Dmm, capL) || fitVcyl({ ...t, bottom: 'flat' }, Dmm, capL);
    if (!fit) return null;
    const out = { ...fit, capL };
    delete out.noD;
    return out;
  }
  /** Ghép một bồn đã sửa (u: phần tử của tankUnits) vào cấu hình của mã — chỉ ghi thể tích, đường kính khi thật sự đổi. */
  function withUnit(t, u) {
    const cur = tankUnits(t)[u.part - 1];
    return withParts(t, tankParts(t).map((p) => (p.i !== u.part - 1 ? p : {
      ...p, on: tankActive(u), alert: u.alert || null,
      capL: u.capL === cur.capL ? p.capL : u.capL,
      D: u.noD || (!cur.noD && u.D === cur.D) ? p.D : u.D,
    })));
  }
  /**
   * Chia giao dịch của mã gồm 2 bồn cho từng bồn: trả về hàm x → [phiếu của từng bồn], mỗi phiếu có part = 1 | 2 (mã một
   * bồn → null). Phiếu mới đã ghi sẵn part. Phiếu cũ ghi chung cho cả mã: theo tên bồn ghi trong phiếu — input.parts (đo riêng từng
   * bồn; đo cả hai thì tách thành hai phiếu), use (lúc đó đang dùng bồn nào); không ghi bồn nào thì là của bồn basePart và
   * có shared = true. Không đổi gì trong cơ sở dữ liệu.
   */
  function txSplitter(t) {
    const parts = tankParts(t);
    if (!parts.length) return null;
    const base = basePart(t);
    const at = (name) => parts.findIndex((p) => p.name === name) + 1; // 0: không có bồn tên này
    return (x) => {
      if (x.part === 1 || x.part === 2) return [x];
      const measured = (x.input && Array.isArray(x.input.parts) ? x.input.parts : []).filter((p) => p && at(p.name));
      if (x.type === 'measure' && measured.length) {
        return measured.map((p) => {
          const one = { ...x, part: at(p.name), input: { mode: 'sheet', V: p.V, D: p.D, hCm: p.hCm, density: x.density } };
          if (measured.length === 1) return one;
          delete one.heightMm;
          return { ...one, measuredKg: num(p.kg), volumeL: num(p.kg) / (num(x.density) > 0 ? num(x.density) : 1) };
        });
      }
      const part = at(x.use);
      return [part ? { ...x, part } : { ...x, part: base, shared: true }];
    };
  }
  /** Chiều cao mức (mm) của bồn có nghĩa hay không: bồn của mã gồm 2 bồn chưa nhập đường kính thì chưa tính được. */
  const heightKnown = (t) => !(t && t.noD);

  /**
   * Ngưỡng cảnh báo của 1 bồn — bật bằng nút gạt "Đặt ngưỡng cảnh báo" ở phiếu Đo mức hoặc cấu hình bồn.
   * Khi bật: báo "Dưới ngưỡng" khi tồn ≤ kg đã đặt (đặt theo kg hoặc tấn, có thể bỏ trống) và
   * báo "Gần hết" khi bồn còn ≤ 5% thể tích. Chưa bật thì không cảnh báo mức thấp.
   */
  const NEAR_EMPTY_PCT = 5;
  function alertOf(t) {
    const a = t && t.alert;
    if (!a || a.on !== true) return null;
    const kg = num(a.kg, NaN);
    return { on: true, kg: kg > 0 ? kg : null, unit: a.unit === 't' ? 't' : 'kg', nearPct: NEAR_EMPTY_PCT };
  }

  /** Độ sâu phần đáy (mm) của bồn trụ đứng. */
  function vBottomDepth(g) {
    const D = num(g.D);
    switch (g.bottom) {
      case 'cone': return Math.max(0, num(g.coneH));
      case 'ellip21': return D / 4;
      case 'hemi': return D / 2;
      case 'dish': return Math.max(0, num(g.dishZ));
      default: return 0;
    }
  }

  /** Chuẩn hoá & kiểm tra bảng barem: [[h_mm, V_L], ...] → {hs, vs, errors}. */
  function normalizeTable(rows) {
    const errors = [];
    const pts = (Array.isArray(rows) ? rows : [])
      .map((r) => [num(r[0], NaN), num(r[1], NaN)])
      .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
    pts.sort((a, b) => a[0] - b[0]);
    if (pts.length < 2) errors.push('Barem cần ít nhất 2 dòng (chiều cao; thể tích).');
    for (let i = 0; i < pts.length; i++) {
      if (pts[i][0] < 0 || pts[i][1] < 0) { errors.push('Barem không được có giá trị âm.'); break; }
      if (i > 0 && pts[i][0] === pts[i - 1][0]) { errors.push(`Barem trùng chiều cao ${pts[i][0]} mm.`); break; }
      if (i > 0 && pts[i][1] < pts[i - 1][1]) { errors.push(`Thể tích phải tăng dần theo chiều cao (dòng ${pts[i][0]} mm).`); break; }
    }
    // Nếu dòng đầu không bắt đầu từ 0 mm, giả định V(0) = 0 và nội suy tuyến tính từ đó.
    if (pts.length && pts[0][0] > 0) pts.unshift([0, 0]);
    return { hs: pts.map((p) => p[0]), vs: pts.map((p) => p[1]), errors };
  }

  /** Nội suy tuyến tính y(x) trên mảng xs tăng dần (giới hạn ở hai đầu). */
  function interp(xs, ys, x) {
    const n = xs.length;
    if (!n) return 0;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid; else hi = mid;
    }
    const span = xs[hi] - xs[lo];
    if (span <= 0) return ys[lo];
    return ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / span;
  }

  /** Nội suy ngược: tìm x khi biết y (ys không giảm). Đoạn phẳng → lấy x nhỏ nhất. */
  function interpInverse(xs, ys, y) {
    const n = xs.length;
    if (!n) return 0;
    if (y <= ys[0]) return xs[0];
    if (y >= ys[n - 1]) {
      // chiều cao nhỏ nhất đạt thể tích tối đa
      let i = n - 1;
      while (i > 0 && ys[i - 1] >= ys[n - 1]) i--;
      return xs[i];
    }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ys[mid] < y) lo = mid; else hi = mid;
    }
    const span = ys[hi] - ys[lo];
    if (span <= 0) return xs[hi];
    return xs[lo] + ((xs[hi] - xs[lo]) * (y - ys[lo])) / span;
  }

  /** Tìm h sao cho f(h) = target bằng chia đôi (f đơn điệu tăng trên [0, hi]). */
  function bisect(f, target, hi) {
    if (target <= 0) return 0;
    if (target >= f(hi)) return hi;
    let a = 0, b = hi;
    for (let i = 0; i < 64; i++) {
      const m = (a + b) / 2;
      if (f(m) < target) a = m; else b = m;
    }
    return (a + b) / 2;
  }

  /**
   * Dựng mô hình hình học từ cấu hình bồn.
   * g = { shape, D, H, L, W, bottom, coneH, coneD, dishZ, heads, headZ, table }
   * Trả về { valid, errors, maxH, capacityL, volumeAt(hMm), heightAt(L), parts }.
   */
  function geometry(g) {
    const errors = [];
    const shape = g && g.shape;
    let maxH = 0;
    let volMm3 = () => 0;
    let parts = {};
    let table = null;

    if (shape === 'vcyl') {
      const D = num(g.D), H = num(g.H), R = D / 2;
      const bottom = BOTTOM_TYPES[g.bottom] ? g.bottom : 'flat';
      const hb = vBottomDepth({ ...g, bottom });
      const r0 = bottom === 'cone' ? clamp(num(g.coneD) / 2, 0, R) : 0;
      if (D <= 0) errors.push('Đường kính trong D phải > 0.');
      if (H < 0) errors.push('Chiều cao thân trụ H không được âm.');
      if (bottom === 'cone' && hb <= 0) errors.push('Chiều cao đáy côn phải > 0.');
      if (bottom === 'cone' && num(g.coneD) >= D && D > 0) errors.push('Đường kính cửa xả đáy côn phải nhỏ hơn D.');
      if (bottom === 'dish' && hb <= 0) errors.push('Độ sâu đáy elip phải > 0.');
      maxH = hb + Math.max(0, H);
      if (maxH <= 0 && !errors.length) errors.push('Tổng chiều cao bồn phải > 0.');
      volMm3 = (h) => {
        let v = 0;
        const hBot = Math.min(h, hb);
        if (hb > 0 && hBot > 0) {
          if (bottom === 'cone') {
            // Hình nón cụt: bán kính tăng tuyến tính từ r0 (cửa xả) tới R trên chiều cao hb
            const k = (R - r0) / hb;
            v += PI * (r0 * r0 * hBot + r0 * k * hBot * hBot + (k * k * hBot * hBot * hBot) / 3);
          } else {
            // Đáy elip/bán cầu (nửa ellipsoid bán trục R, R, z=hb)
            const z = hb;
            v += (PI * R * R * hBot * hBot * (3 * z - hBot)) / (3 * z * z);
          }
        }
        if (h > hb) v += PI * R * R * (h - hb);
        return v;
      };
      parts = { kind: 'vcyl', D, H, bottom, bottomH: hb, outletD: r0 * 2 };
    } else if (shape === 'hcyl') {
      const D = num(g.D), L = num(g.L), R = D / 2;
      const heads = HEAD_TYPES[g.heads] ? g.heads : 'flat';
      const z = Math.max(0, num(g.headZ));
      const C = HEAD_TYPES[heads].C(D, z);
      const hd = HEAD_TYPES[heads].depth(D, z);
      if (D <= 0) errors.push('Đường kính trong D phải > 0.');
      if (L < 0) errors.push('Chiều dài thân trụ L không được âm.');
      if (heads === 'custom' && z <= 0) errors.push('Độ sâu đầu bồn phải > 0.');
      if (L <= 0 && C <= 0 && !errors.length) errors.push('Chiều dài thân trụ L phải > 0.');
      maxH = D;
      volMm3 = (h) => L * segmentArea(R, h) + 2 * C * (PI / 6) * h * h * (3 * R - h);
      parts = { kind: 'hcyl', D, L, heads, headDepth: hd, C };
    } else if (shape === 'rect') {
      const L = num(g.L), W = num(g.W), H = num(g.H);
      if (L <= 0) errors.push('Chiều dài L phải > 0.');
      if (W <= 0) errors.push('Chiều rộng W phải > 0.');
      if (H <= 0) errors.push('Chiều cao H phải > 0.');
      maxH = Math.max(0, H);
      volMm3 = (h) => L * W * h;
      parts = { kind: 'rect', L, W, H };
    } else if (shape === 'table') {
      table = normalizeTable(g.table);
      errors.push(...table.errors);
      maxH = table.hs.length ? table.hs[table.hs.length - 1] : 0;
      parts = { kind: 'table', H: maxH };
    } else {
      errors.push('Chưa chọn hình dạng bồn.');
    }

    const valid = errors.length === 0 && maxH > 0;
    let volumeAt, heightAt;
    if (!valid) {
      volumeAt = () => 0;
      heightAt = () => 0;
    } else if (table) {
      volumeAt = (h) => interp(table.hs, table.vs, clamp(num(h), 0, maxH));
      heightAt = (v) => interpInverse(table.hs, table.vs, Math.max(0, num(v)));
    } else {
      volumeAt = (h) => volMm3(clamp(num(h), 0, maxH)) / MM3_PER_L;
      heightAt = (v) => bisect(volumeAt, Math.max(0, num(v)), maxH);
    }
    const capacityL = valid ? volumeAt(maxH) : 0;
    if (valid && capacityL <= 0) errors.push('Dung tích tính được bằng 0 — kiểm tra lại kích thước.');
    return { shape, valid: valid && capacityL > 0, errors, maxH, capacityL, volumeAt, heightAt, parts };
  }

  /* ------------------------------------------------------------------ *
   *  BẢNG ĐO BỒN (theo bảng Excel của xưởng)
   * ------------------------------------------------------------------ */
  /** Hằng số π của bảng Excel — giữ đúng 3,14 để kết quả khớp bảng tính của xưởng. */
  const SHEET_PI = 3.14;

  /**
   * Khối lượng trong bồn trụ đứng, đúng công thức Excel  =B3*B7-(3.14*B5*B5*(B6/100)*B7):
   *   V (B3) thể tích bồn, m³ · r (B5) bán kính = đường kính D ÷ 2, m
   *   hCm (B6) chiều cao phần đo được, cm — đo từ miệng bồn xuống bề mặt trong bồn (phần trống)
   *   density (B7) tỉ trọng, g/cm³ (= tấn/m³ = kg/L)
   * Kết quả tons = m³ × g/cm³ = tấn. Tính đúng thứ tự phép tính của ô Excel.
   */
  function sheetMass(V, D, hCm, density) {
    const r = D / 2;
    const tons = V * density - SHEET_PI * r * r * (hCm / 100) * density;
    const emptyM3 = SHEET_PI * r * r * (hCm / 100);
    return {
      r,
      tons,
      kg: tons * 1000,
      paintM3: V - emptyM3,
      /** Chiều cao phần trống lớn nhất (cm) — tới đáy bồn thì khối lượng bằng 0. */
      maxHcm: r > 0 ? (V / (SHEET_PI * r * r)) * 100 : 0,
    };
  }

  /**
   * Cấu hình bồn trụ đứng có đường kính Dmm (mm) và dung tích đúng capacityL (L): giữ kiểu đáy,
   * tính lại chiều cao thân trụ H. Trả về null nếu dung tích không đủ cho phần đáy.
   */
  function fitVcyl(g, Dmm, capacityL) {
    const base = { ...g, shape: 'vcyl', D: Dmm, H: 0 };
    const bottom = geometry(base);
    const bottomL = bottom.valid ? bottom.capacityL : 0;
    const area = PI * (Dmm / 2) * (Dmm / 2);
    if (!(area > 0) || !(capacityL > 0)) return null;
    const H = Math.round((((capacityL - bottomL) * MM3_PER_L) / area) * 100) / 100;
    if (!(H > 0)) return null;
    const out = { ...base, H };
    return geometry(out).valid ? out : null;
  }

  /**
   * Lập barem (bảng chiều cao → thể tích) từ mô hình hình học.
   * Mỗi dòng: { h (mm), v (L), perMm (L trên 1 mm tại mức đó), pct (% dung tích) }.
   */
  function barem(geo, stepMm) {
    if (!geo || !geo.valid) return [];
    const step = Math.max(1, num(stepMm, 10));
    const rows = [];
    const row = (h) => {
      const v = geo.volumeAt(h);
      const h2 = Math.min(h + 1, geo.maxH);
      const h1 = h2 - 1 >= 0 ? h2 - 1 : 0;
      const perMm = h2 > h1 ? geo.volumeAt(h2) - geo.volumeAt(h1) : 0;
      return { h, v, perMm, pct: geo.capacityL > 0 ? (v / geo.capacityL) * 100 : 0 };
    };
    for (let i = 0; i * step < geo.maxH - EPS && rows.length < 20000; i++) rows.push(row(i * step));
    rows.push(row(geo.maxH));
    return rows;
  }

  /* ------------------------------------------------------------------ *
   *  NGÀY GIỜ — luôn theo giờ Việt Nam (UTC+7, không đổi giờ theo mùa), dù máy đặt múi giờ nào;
   *  "ngày sản xuất" có thể bắt đầu lúc X giờ
   * ------------------------------------------------------------------ */
  const VN_OFFSET_MS = 7 * 3600e3;
  const pad = (n) => String(n).padStart(2, '0');
  const toMs = (ts) => (ts instanceof Date ? ts.getTime() : typeof ts === 'number' ? ts : Date.parse(ts));
  /** Ngày giờ Việt Nam của một thời điểm: { y, mo (1–12), d, h, mi, s, wd (0 = Chủ nhật) }. */
  function vnParts(ts) {
    const x = new Date(toMs(ts) + VN_OFFSET_MS);
    return { y: x.getUTCFullYear(), mo: x.getUTCMonth() + 1, d: x.getUTCDate(), h: x.getUTCHours(), mi: x.getUTCMinutes(), s: x.getUTCSeconds(), wd: x.getUTCDay() };
  }
  /** Thời điểm (ms) của ngày giờ Việt Nam y-mo-d h:mi:s (mo tính từ 1). */
  const vnMs = (y, mo, d, h = 0, mi = 0, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s) - VN_OFFSET_MS;
  /** Khoá ngày 'YYYY-MM-DD' (giờ Việt Nam) của một thời điểm (ms, chuỗi ISO hoặc Date). */
  const localKey = (ts) => { const p = vnParts(ts); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; };
  const keyParts = (k) => k.split('-').map(Number);
  const keyOfUTC = (x) => `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;

  /** Tạo hàm ts → khoá ngày 'YYYY-MM-DD' với giờ bắt đầu ngày sản xuất. */
  function makeKeyFn(startHour) {
    const off = clamp(num(startHour), 0, 23) * 3600e3;
    return (ts) => localKey(toMs(ts) - off);
  }
  /** Ngày k lúc 0 giờ (giờ Việt Nam) — dùng cho ô ngày trong Excel. */
  function keyToDate(k) {
    const [y, m, d] = keyParts(k);
    return new Date(vnMs(y, m, d));
  }
  /** Thứ của ngày k: 0 = Chủ nhật, 1 = thứ Hai … 6 = thứ Bảy. */
  function keyWeekday(k) {
    const [y, m, d] = keyParts(k);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }
  function addDays(k, n) {
    const [y, m, d] = keyParts(k);
    return keyOfUTC(new Date(Date.UTC(y, m - 1, d + n)));
  }
  /** Ngày k lùi / tiến n năm (như lịch: 29/02 sang năm không nhuận thành 01/03). */
  function addYears(k, n) {
    const [y, m, d] = keyParts(k);
    return keyOfUTC(new Date(Date.UTC(y + n, m - 1, d)));
  }
  /** Số ngày của tháng có ngày k. */
  function daysInMonth(k) {
    const [y, m] = keyParts(k);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function keyRange(a, b) {
    const out = [];
    let k = a;
    for (let guard = 0; k <= b && guard < 5000; guard++) { out.push(k); k = addDays(k, 1); }
    return out;
  }
  function daysBetweenKeys(a, b) {
    const [y1, m1, d1] = keyParts(a);
    const [y2, m2, d2] = keyParts(b);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
  }
  /** Thời điểm bắt đầu của ngày sản xuất k (ms), theo giờ Việt Nam. */
  function dayStartMs(k, startHour) {
    const [y, m, d] = keyParts(k);
    return vnMs(y, m, d, clamp(num(startHour), 0, 23));
  }

  /* ------------------------------------------------------------------ *
   *  SỔ KHO THEO SỰ KIỆN (event-sourced ledger)
   *  Loại giao dịch:
   *   refill  — Nạp vào bồn (+qtyKg)
   *   usage   — Xuất dùng cho sản xuất (−qtyKg)
   *   adjust  — Điều chỉnh ± (chuyển bồn, hủy hàng, trả NCC...)
   *   measure — Đo mức/kiểm kê: đặt tồn thực tế = measuredKg.
   *             Lần đo đầu tiên của bồn = tồn đầu kỳ (không tính chênh lệch).
   * ------------------------------------------------------------------ */
  const TX_TYPES = {
    refill: { label: 'Nạp', short: 'Nạp' },
    usage: { label: 'Xuất dùng', short: 'Xuất' },
    measure: { label: 'Đo mức', short: 'Đo' },
    adjust: { label: 'Điều chỉnh', short: 'ĐC' },
  };

  function txCompare(a, b) {
    const ta = toMs(a.ts), tb = toMs(b.ts);
    if (ta !== tb) return ta - tb;
    return num(a.createdAt) - num(b.createdAt) || String(a.id).localeCompare(String(b.id));
  }

  /** Phát lại giao dịch đã sắp xếp → số dư sau từng giao dịch. */
  function replay(txs) {
    let bal = 0;
    let started = false;
    const rows = new Array(txs.length);
    for (let i = 0; i < txs.length; i++) {
      const t = txs[i];
      const before = bal;
      let delta = 0, variance = 0, opening = false;
      switch (t.type) {
        case 'refill': delta = Math.abs(num(t.qtyKg)); break;
        case 'usage': delta = -Math.abs(num(t.qtyKg)); break;
        case 'adjust': delta = num(t.qtyKg); break;
        case 'measure': {
          const m = Math.max(0, num(t.measuredKg));
          if (!started) { opening = true; delta = m - bal; } else { variance = m - bal; delta = variance; }
          break;
        }
        default: break;
      }
      bal = before + delta;
      started = true;
      rows[i] = { tx: t, before, after: bal, delta, variance, opening };
    }
    return { rows, balance: bal };
  }

  /** Số dư tại thời điểm ms (sau mọi giao dịch có ts <= ms). */
  function balanceAt(rows, ms) {
    let lo = 0, hi = rows.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (toMs(rows[mid].tx.ts) <= ms) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans >= 0 ? rows[ans].after : 0;
  }

  /**
   * Sổ cân đối theo ngày cho 1 bồn, các ngày trong [fromKey, toKey].
   *  Tồn cuối = Tồn đầu + Tồn khởi tạo + Nạp − Xuất ± Điều chỉnh + Chênh lệch đo
   *  Tiêu thụ thực tế = Xuất ghi nhận − Chênh lệch đo  (= Đầu + Khởi tạo + Nạp ± ĐC − Cuối)
   *  Hao hụt/chưa ghi nhận = −Chênh lệch đo (dương = thực tế ít hơn sổ sách)
   */
  function dailyLedger(rows, fromKey, toKey, keyOf) {
    const days = keyRange(fromKey, toKey);
    const out = [];
    let i = 0;
    let bal = 0;
    while (i < rows.length && keyOf(rows[i].tx.ts) < fromKey) { bal = rows[i].after; i++; }
    for (const k of days) {
      const d = {
        key: k, open: bal, init: 0, refill: 0, usage: 0, adj: 0, measVar: 0, close: bal,
        refillCount: 0, usageCount: 0, measureCount: 0, consumption: 0, loss: 0,
      };
      while (i < rows.length && keyOf(rows[i].tx.ts) === k) {
        const r = rows[i];
        switch (r.tx.type) {
          case 'refill': d.refill += r.delta; d.refillCount++; break;
          case 'usage': d.usage += -r.delta; d.usageCount++; break;
          case 'adjust': d.adj += r.delta; break;
          case 'measure':
            if (r.opening) d.init += r.delta; else d.measVar += r.variance;
            d.measureCount++;
            break;
          default: break;
        }
        bal = r.after;
        i++;
      }
      d.close = bal;
      d.consumption = d.usage - d.measVar;
      d.loss = -d.measVar;
      out.push(d);
    }
    return out;
  }

  /**
   * Tổng hợp cả kỳ [fromKey, toKey] cho 1 bồn (không lập sổ từng ngày — dùng cho kỳ dài nhiều năm):
   * tồn đầu kỳ, khởi tạo (lần đo đầu), nạp, xuất, điều chỉnh, chênh lệch đo, tồn cuối kỳ, số lần.
   *  Tồn cuối = Tồn đầu + Khởi tạo + Nạp − Xuất ± Điều chỉnh + Chênh lệch đo
   */
  function periodSummary(rows, fromKey, toKey, keyOf) {
    const s = {
      open: 0, init: 0, refill: 0, usage: 0, adj: 0, measVar: 0, close: 0,
      refillCount: 0, usageCount: 0, measureCount: 0, adjustCount: 0, txCount: 0, consumption: 0,
    };
    let i = 0;
    let bal = 0;
    while (i < rows.length && keyOf(rows[i].tx.ts) < fromKey) { bal = rows[i].after; i++; }
    s.open = bal;
    while (i < rows.length && keyOf(rows[i].tx.ts) <= toKey) {
      const r = rows[i];
      switch (r.tx.type) {
        case 'refill': s.refill += r.delta; s.refillCount++; break;
        case 'usage': s.usage += -r.delta; s.usageCount++; break;
        case 'adjust': s.adj += r.delta; s.adjustCount++; break;
        case 'measure':
          if (r.opening) s.init += r.delta; else s.measVar += r.variance;
          s.measureCount++;
          break;
        default: break;
      }
      bal = r.after;
      s.txCount++;
      i++;
    }
    s.close = bal;
    s.consumption = s.usage - s.measVar;
    return s;
  }

  /** Cộng dồn nhiều sổ ngày (cùng dải ngày) thành một. */
  function sumLedgers(ledgers) {
    if (!ledgers.length) return [];
    const base = ledgers[0].map((d) => ({ ...d }));
    const fields = ['open', 'init', 'refill', 'usage', 'adj', 'measVar', 'close', 'refillCount', 'usageCount', 'measureCount', 'consumption', 'loss'];
    for (let j = 1; j < ledgers.length; j++) {
      const L = ledgers[j];
      for (let i = 0; i < base.length; i++) for (const f of fields) base[i][f] += L[i][f];
    }
    return base;
  }

  /**
   * Tiêu thụ trung bình/ngày (kg) trên N ngày ĐÃ KẾT THÚC gần nhất (không tính hôm nay).
   * Bỏ ngày đầu tiên có dữ liệu (thường không trọn ngày) nếu còn đủ ngày khác.
   * Trả về null khi chưa có ít nhất 1 ngày trọn vẹn.
   */
  function averageDaily(rows, keyOf, todayKey, windowDays) {
    if (!rows.length) return null;
    const firstKey = keyOf(rows[0].tx.ts);
    const endKey = addDays(todayKey, -1);
    let startKey = addDays(endKey, -(Math.max(1, num(windowDays, 14)) - 1));
    const afterFirst = addDays(firstKey, 1);
    if (startKey < afterFirst) startKey = afterFirst <= endKey ? afterFirst : firstKey;
    if (endKey < startKey) return null;
    const ledger = dailyLedger(rows, startKey, endKey, keyOf);
    const total = ledger.reduce((s, d) => s + d.consumption, 0);
    const recorded = ledger.reduce((s, d) => s + d.usage, 0);
    const peak = ledger.reduce((m, d) => Math.max(m, d.consumption), 0);
    return { adu: Math.max(0, total / ledger.length), days: ledger.length, total, recorded, peak, fromKey: startKey, toKey: endKey };
  }

  /**
   * Ước tính các lô còn trong bồn theo FIFO (quy ước kế toán — thực tế chất lỏng trộn lẫn).
   */
  function fifoLots(rows) {
    const q = [];
    const take = (kg) => {
      while (kg > EPS && q.length) {
        const f = q[0];
        const t = Math.min(f.kg, kg);
        f.kg -= t; kg -= t;
        if (f.kg <= 1e-6) q.shift();
      }
    };
    for (const r of rows) {
      const t = r.tx;
      if (t.type === 'refill') {
        q.push({ lot: t.lot || '', supplier: t.supplier || '', ts: t.ts, kg: r.delta, origin: 'refill' });
      } else if (r.opening) {
        if (r.delta > 0) q.push({ lot: '', supplier: '', ts: t.ts, kg: r.delta, origin: 'opening' });
      } else if (r.delta < 0) {
        take(-r.delta);
      } else if (r.delta > 0) {
        if (q.length) q[q.length - 1].kg += r.delta;
        else q.push({ lot: '', supplier: '', ts: t.ts, kg: r.delta, origin: 'adjust' });
      }
    }
    return q.filter((x) => x.kg > 1e-6);
  }

  /* ------------------------------------------------------------------ *
   *  CHỈ SỐ TỔNG HỢP CHO 1 BỒN
   * ------------------------------------------------------------------ */
  const STATUS = {
    ok: { label: 'Bình thường', tone: 'good', icon: 'check', rank: 0 },
    low: { label: 'Dưới ngưỡng', tone: 'serious', icon: 'alert', rank: 3 },
    critical: { label: 'Gần hết', tone: 'critical', icon: 'octagon', rank: 4 },
    empty: { label: 'Hết', tone: 'critical', icon: 'xcircle', rank: 5 },
    over: { label: 'Vượt mức nạp', tone: 'critical', icon: 'alert', rank: 4 },
    nodata: { label: 'Chưa có dữ liệu', tone: 'neutral', icon: 'info', rank: 1 },
    off: { label: 'Không dùng', tone: 'off', icon: 'cross', rank: -1 }, // bồn đã tắt (tankActive)
  };
  /** Trạng thái cần chú ý (đếm trên thanh bên, lọc ở Bồn chứa). */
  const ATTENTION = ['low', 'critical', 'empty', 'over'];

  /**
   * opts: { density, keyOf, now }
   * tank: { maxFillPct, deadVolumeL, alert } — cảnh báo mức thấp theo ngưỡng đã bật (alertOf).
   */
  function tankMetrics(tank, geo, rows, balanceKg, opts) {
    const density = num(opts.density, 1) > 0 ? num(opts.density, 1) : 1;
    const now = num(opts.now, Date.now());
    const capL = geo && geo.valid ? geo.capacityL : 0;
    const volL = balanceKg / density;
    const pct = capL > 0 ? (volL / capL) * 100 : 0;
    const heightMm = !heightKnown(tank) ? null : geo && geo.valid ? geo.heightAt(clamp(volL, 0, capL)) : 0;
    const maxFillPct = clamp(num(tank.maxFillPct, 95), 1, 100);
    const maxFillL = (capL * maxFillPct) / 100;
    const ullageL = Math.max(0, maxFillL - volL);
    const deadL = Math.max(0, num(tank.deadVolumeL));
    const deadKg = deadL * density;
    const usableKg = Math.max(0, balanceKg - deadKg);
    const todayKey = opts.keyOf(now);
    const today = rows.length ? dailyLedger(rows, todayKey, todayKey, opts.keyOf)[0] : null;
    let lastRefill = null, lastMeasure = null;
    for (let i = rows.length - 1; i >= 0 && (!lastRefill || !lastMeasure); i--) {
      const t = rows[i].tx;
      if (!lastRefill && t.type === 'refill') lastRefill = rows[i];
      if (!lastMeasure && t.type === 'measure') lastMeasure = rows[i];
    }
    const hasData = rows.length > 0;
    const active = tankActive(tank);
    const alert = alertOf(tank);
    let status = 'ok';
    if (!active) status = 'off';
    else if (!hasData) status = 'nodata';
    else if (capL > 0 && pct > maxFillPct + 0.05) status = 'over';
    else if (usableKg <= 1e-6) status = 'empty';
    else if (alert && capL > 0 && pct <= alert.nearPct) status = 'critical';
    else if (alert && alert.kg != null && balanceKg <= alert.kg) status = 'low';
    return {
      hasData, active, status, alert, balanceKg, density, volL, pct, heightMm, capL, capKg: capL * density,
      maxFillPct, maxFillL, maxFillKg: maxFillL * density, ullageL, ullageKg: ullageL * density,
      deadL, deadKg, usableKg,
      suggestKg: Math.max(0, maxFillL * density - balanceKg),
      todayConsumption: today ? today.consumption : 0, todayUsage: today ? today.usage : 0, todayRefill: today ? today.refill : 0,
      lastRefill, lastMeasure,
    };
  }

  /* ------------------------------------------------------------------ *
   *  TIỆN ÍCH SỐ
   * ------------------------------------------------------------------ */
  /** Chuyển chuỗi số kiểu VN/US ("1.234,5" | "1,234.5" | "1234,5") → number. */
  function parseNumber(s) {
    if (typeof s === 'number') return s;
    let t = String(s == null ? '' : s).trim().replace(/\s| /g, '');
    if (!t) return NaN;
    const hasDot = t.includes('.'), hasComma = t.includes(',');
    if (hasDot && hasComma) {
      if (t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.');
      else t = t.replace(/,/g, '');
    } else if (hasComma) {
      t = t.replace(',', '.');
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : NaN;
  }

  /** Đọc barem dán từ Excel/văn bản: mỗi dòng "chiều cao [tab|;] thể tích". */
  function parseTableText(text) {
    const rows = [];
    const bad = [];
    String(text || '').split(/\r?\n/).forEach((line, i) => {
      const s = line.trim();
      if (!s || /^[#/]/.test(s)) return;
      if (/[a-zA-ZÀ-ỹ]/.test(s)) return; // dòng tiêu đề / ghi chú
      // Dán từ Excel → cách nhau bằng tab; hoặc dùng dấu ';' hay '|'; nếu không thì khoảng trắng.
      const parts = (/[\t;|]/.test(s) ? s.split(/[\t;|]/) : s.split(/\s+/)).map((p) => p.trim()).filter(Boolean);
      if (parts.length < 2) { bad.push(i + 1); return; }
      const h = parseNumber(parts[0]);
      const v = parseNumber(parts[1]);
      if (!Number.isFinite(h) || !Number.isFinite(v)) { bad.push(i + 1); return; }
      rows.push([h, v]);
    });
    return { rows, bad };
  }

  /** Bước chia trục "đẹp" (1, 2, 2.5, 5 × 10^n). */
  function niceTicks(min, max, count = 5) {
    if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1; }
    if (max - min < EPS) { max = min + (Math.abs(min) || 1); }
    const raw = (max - min) / Math.max(1, count);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    const lo = Math.floor(min / step + EPS) * step;
    const hi = Math.ceil(max / step - EPS) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.abs(v) < step / 1e6 ? 0 : +v.toPrecision(12));
    return { lo, hi, step, ticks };
  }

  return {
    PI, MM3_PER_L, num, clamp,
    SHAPES, HEAD_TYPES, BOTTOM_TYPES, TX_TYPES, STATUS, ATTENTION, TANK_MODELS, MAX_TANK_MODELS, tankModels, tankModelText,
    TANK_GROUPS, PASTI_LABELS, tankGroup, inGroup, tankLabel, tankRef, TANK_KINDS, defaultKind, tankKind, tankActive, NEAR_EMPTY_PCT, alertOf,
    tankParts, withParts, unitId, parseUnitId, tankUnits, resizeTank, withUnit, txSplitter, heightKnown,
    segmentArea, vBottomDepth, normalizeTable, interp, interpInverse, bisect, geometry, barem,
    SHEET_PI, sheetMass, fitVcyl,
    pad, VN_OFFSET_MS, vnParts, vnMs, localKey, toMs, makeKeyFn, keyToDate, keyWeekday, addDays, addYears, daysInMonth, keyRange, daysBetweenKeys, dayStartMs,
    txCompare, replay, balanceAt, dailyLedger, periodSummary, sumLedgers, averageDaily, fifoLots, tankMetrics,
    parseNumber, parseTableText, niceTicks,
  };
});
