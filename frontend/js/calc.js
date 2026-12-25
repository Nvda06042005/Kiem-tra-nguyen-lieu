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
    table: { label: 'Theo bảng hiệu chuẩn', hint: 'Nhập bảng chiều cao → thể tích từ biên bản kiểm định/hiệu chuẩn bồn.' },
  };

  /**
   * Loại bồn của xưởng — tên đúng như mã lưu trong cơ sở dữ liệu (extra.models): hình bồn hiện trên màn hình giám sát
   * (img: ảnh trong assets/tanks), thể tích m3 (m³), chiều cao bồn h (mm, từ miệng bồn tới đáy) và đường kính d (mm) — chọn hình ở
   * form bồn thì tự điền thể tích, chiều cao, đường kính (sửa được). Số của xưởng ngày 21/12/2026: bồn "2m3" thật là 2,1 m³, "7m3" là
   * 7,2 m³; 35m3, 75m3, tote, phuy chưa có chiều cao. Đường kính chỉ có khi xưởng đã cho số: bồn 2m3 là 1,274 m (22/12/2026); loại
   * khác chưa có (không tự tính, không điền số tạm).
   * Cỡ không có trong danh sách thì mã là số m³ tự nhập, VD "10m3", "2.5m3" (xem modelInfo).
   * Thể tích vẫn tính theo hình dạng và kích thước bồn đã lưu.
   */
  const TANK_MODELS = {
    '2m3': { label: '2m3', m3: 2.1, h: 1850, d: 1274, img: 'bon-2m3.webp' },
    '6m3': { label: '6m3', m3: 6, h: 2100, img: 'bon-6m3.webp' },
    '7m3': { label: '7m3', m3: 7.2, h: 2500, img: 'bon-7m3.webp' },
    '14m3': { label: '14m3', m3: 14, h: 4940, img: 'bon-14m3.webp' },
    '20m3': { label: '20m3', m3: 20, h: 4400, img: 'bon-20m3.webp' },
    '35m3': { label: '35m3', m3: 35, img: 'bon-35m3.webp' },
    '50m3': { label: '50m3', m3: 50, h: 5800, img: 'bon-50m3.webp' },
    '75m3': { label: '75m3', m3: 75, img: 'bon-75m3.webp' },
    tote: { label: 'Tote', m3: 1, img: 'tote.webp' },
    phuy: { label: 'Phuy', m3: 0.2, img: 'phuy.webp' },
    // Bao jumbo (hàng để nguyên trong bao lớn, yêu cầu 25/12/2026): không có thể tích chuẩn — xưởng tự nhập thể tích (m³) khi thêm
    // bồn, chọn hình Jumbo không tự điền số. Đo mức bằng đếm bao (bagMass). pic: hình vẽ cỡ như 1 m³ (tote), chỉ để hiển thị.
    jumbo: { label: 'Jumbo', m3: 0, pic: 1, img: 'jumbo.webp' },
  };
  const SIZE_KEY = /^(\d{1,4}(?:\.\d{1,2})?)m3$/;

  /** Loại bồn theo mã: loại có sẵn, hoặc cỡ tự nhập ("10m3" → { label: '10m3', m3: 10, custom: true }); mã lạ → null. */
  function modelInfo(key) {
    if (typeof key !== 'string') return null;
    if (Object.prototype.hasOwnProperty.call(TANK_MODELS, key)) return TANK_MODELS[key];
    const m = SIZE_KEY.exec(key);
    return m && +m[1] > 0 ? { label: `${m[1].replace('.', ',')}m3`, m3: +m[1], custom: true } : null;
  }

  /**
   * Mã loại bồn theo thể tích V (m³), làm tròn 1 số lẻ (dưới 1 m³: 2 số lẻ): 10 → "10m3", 9,87 → "9.9m3"; đúng thể tích của một
   * bồn có sẵn thì là loại đó (2,1 → "2m3", 7,2 → "7m3"); V sai → "".
   */
  function sizeModel(V) {
    const k = V < 1 ? 100 : 10;
    const v = Math.round(num(V) * k) / k;
    const own = Object.keys(TANK_MODELS).find((m) => SIZE_KEY.test(m) && TANK_MODELS[m].m3 === v);
    const key = own || `${v}m3`;
    return modelInfo(key) ? key : '';
  }

  /**
   * Loại bồn sau khi sửa thể tích của bồn loại key thành V (m³):
   *   V là số tròn khác cỡ đang có (7m3 → 10) là đổi sang cỡ đó ("10m3"; trùng cỡ có sẵn thì thành loại có sẵn);
   *   V là số lẻ lệch không quá 15% (6m3 → 6,65) là thể tích đo thật của chính bồn đó nên giữ loại; lệch hơn thì theo V.
   * Tote, phuy và jumbo giữ loại dù sửa thể tích.
   */
  function modelForVolume(key, V) {
    const cur = modelInfo(key);
    if (!(V > 0)) return cur ? key : '';
    if (!cur) return sizeModel(V);
    if (key === 'tote' || key === 'phuy' || key === 'jumbo' || V === cur.m3) return key;
    const whole = Math.abs(V - Math.round(V)) < 1e-9;
    return !whole && Math.abs(V - cur.m3) <= cur.m3 * 0.15 ? key : sizeModel(V);
  }

  /**
   * Cỡ hình bồn theo thể tích: bồn to vẽ to, bồn nhỏ vẽ nhỏ — [m³, chiều cao hình so với hình bồn 75 m³]. Không theo đúng tỷ lệ
   * thật (hình bồn 2 m³ sẽ chỉ cao bằng 1/4 hình bồn 75 m³, không đọc được mức) mà chia bậc sao cho nhìn là phân biệt được.
   */
  const PICTURE_STEPS = [[0.2, 0.37], [1, 0.43], [2.1, 0.48], [6, 0.61], [7.2, 0.68], [14, 0.83], [20, 0.875], [35, 0.92], [50, 0.96], [75, 1]];
  /** Chiều cao hình của bồn m3 (m³) so với hình to nhất (0,37 … 1); cỡ giữa hai bậc (VD 10 m³) thì nội suy theo logarit thể tích. */
  function pictureRatio(m3) {
    const v = num(m3), last = PICTURE_STEPS.length - 1;
    const i = PICTURE_STEPS.findIndex(([x]) => v <= x);
    if (i === 0) return PICTURE_STEPS[0][1];
    if (i < 0) return PICTURE_STEPS[last][1];
    const [a, ra] = PICTURE_STEPS[i - 1], [b, rb] = PICTURE_STEPS[i];
    return ra + ((rb - ra) * Math.log(v / a)) / Math.log(b / a);
  }

  /** Các loại bồn hợp lệ ghi trong cấu hình (bỏ giá trị lạ). Một bồn có một loại; mã gồm nhiều bồn: xem tankUnits. */
  function tankModels(t) {
    return (t && Array.isArray(t.models) ? t.models : []).filter((k) => modelInfo(k));
  }

  /** Tên loại bồn để hiển thị, VD "10m3", "6m3 + 20m3"; chưa chọn thì chuỗi rỗng. */
  function tankModelText(t) {
    return tankModels(t).map((k) => modelInfo(k).label).join(' + ');
  }

  /**
   * Nhóm bồn trên Màn hình giám sát (theo danh sách của xưởng):
   *   chất rắn: bồn 214, 215, 501, 502, 600 · pasti: 205 (P3), 206 (PC), 207 (P6), 208 (P5), 218 (PD2), 219 (PA)
   *   chất lỏng: mọi bồn trừ nhóm chất rắn (nên gồm cả các bồn pasti).
   * Bồn mới hoặc bồn muốn đổi nhóm: chọn "Nhóm giám sát" trong cấu hình bồn (lưu ở trường group, cột extra).
   */
  const TANK_GROUPS = {
    liquid: { label: 'Kiểm soát chất lỏng', short: 'Chất lỏng' },
    solid: { label: 'Kiểm soát chất rắn', short: 'Chất rắn' },
    pasti: { label: 'Kiểm soát pasti', short: 'Pasti' },
  };
  const GROUP_OF_CODE = {
    214: 'solid', 215: 'solid', 501: 'solid', 502: 'solid', 600: 'solid',
    205: 'pasti', 206: 'pasti', 207: 'pasti', 208: 'pasti', 218: 'pasti', 219: 'pasti',
  };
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
   * Tên riêng hiện cạnh mã bồn: tên gọi của bồn pasti (VD bồn 208 là "P5"), tên từng bồn của mã gồm nhiều bồn (VD "6m3");
   * không có thì chuỗi rỗng.
   */
  function tankLabel(t) {
    return [PASTI_LABELS[codeKey(t)], t && t.partName].filter(Boolean).join(' · ');
  }
  /** Tên bồn viết trong câu: "101"; bồn của mã gồm nhiều bồn: "117 (6m3)". */
  const tankRef = (t) => (t && t.partName ? `${t.code} (${t.partName})` : String((t && t.code) || ''));

  /**
   * Loại của bồn (ô "Loại"): Lỏng, Bột, Tote, Phuy, Jumbo — để biết bồn chứa gì / là bồn gì và lọc trên Màn hình giám sát.
   * Chưa chọn thì tự theo hình bồn và nhóm: hình tote → Tote, hình phuy → Phuy, hình jumbo → Jumbo, nhóm chất rắn → Bột,
   * còn lại → Lỏng. Chọn khác mặc định thì lưu ở trường kind (cột extra).
   */
  const TANK_KINDS = {
    liquid: { label: 'Lỏng' },
    powder: { label: 'Bột' },
    tote: { label: 'Tote' },
    drum: { label: 'Phuy' },
    jumbo: { label: 'Jumbo' },
  };
  function defaultKind(t) {
    const ms = tankModels(t);
    if (ms.includes('tote')) return 'tote';
    if (ms.includes('phuy')) return 'drum';
    if (ms.includes('jumbo')) return 'jumbo';
    return tankGroup(t) === 'solid' ? 'powder' : 'liquid';
  }
  /** Loại của 1 bồn: 'liquid' | 'powder' | 'tote' | 'drum' | 'jumbo'. */
  function tankKind(t) {
    return t && Object.prototype.hasOwnProperty.call(TANK_KINDS, t.kind) ? t.kind : defaultKind(t);
  }
  /** Bồn đo mức bằng đếm bao jumbo (không dùng bảng đo): hình bồn Jumbo, hoặc ô Loại chọn Jumbo. */
  const bagTank = (t) => !!t && (tankModels(t).includes('jumbo') || tankKind(t) === 'jumbo');

  /**
   * Bồn đang dùng hay không (nút gạt xanh ✓ / đỏ ✕) — cho mọi mã bồn, kể cả tote và phuy. Chỉ lưu khi tắt:
   * active = false (cột extra); không có trường này là đang dùng. Bồn không dùng có trạng thái "Không dùng", không báo
   * cảnh báo và không tính là bồn cần chú ý; tồn kho, lịch sử giữ nguyên.
   */
  function tankActive(t) {
    return !(t && t.active === false);
  }

  /* ------------------------------------------------------------------ *
   *  MỘT MÃ GỒM NHIỀU BỒN (VD 117: 6m3 và 20m3 · 101: 2m3, 10m3 và Tote)
   *  Mỗi bồn là một bồn riêng: sổ kho (đo mức, nạp, xuất, điều chỉnh), hình, loại, thể tích, đường kính, ngưỡng cảnh báo, nút
   *  bật / tắt. Trong cơ sở dữ liệu cả mã vẫn là một dòng bồn; cột extra có models (hình của từng bồn, '' = chưa chọn) và parts
   *  (phần riêng của từng bồn), cùng thứ tự: [{ n, no, kind, off: true, capL (L), D (mm), H (mm, chiều cao bồn), alert, geo }, …].
   *    n   số của bồn trong mã, không đổi khi thêm / xóa bồn khác — giao dịch ghi part = n (cột extra) là của bồn nào
   *    no  số thứ tự trong tên khi có nhiều bồn cùng tên ("Tote số 2") · geo: hình dạng đầy đủ của bồn không phải trụ đáy phẳng
   *  Mã chỉ có một bồn thì lưu như bồn thường, không có parts.
   * ------------------------------------------------------------------ */
  const GEO_FIELDS = ['shape', 'D', 'H', 'L', 'W', 'bottom', 'coneH', 'coneD', 'dishZ', 'heads', 'headZ', 'table'];
  const isFlat = (t) => t.shape === 'vcyl' && (!t.bottom || t.bottom === 'flat');
  const kindOf = (k) => (Object.prototype.hasOwnProperty.call(TANK_KINDS, k) ? k : '');
  const pos = (v) => (num(v) > 0 ? num(v) : null);
  const intPos = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
  /**
   * Thể tích (L) của bồn theo kích thước đã lưu. Chiều cao thân bồn lưu tới 0,01 mm nên dung tích tính lại lệch một chút so với
   * số đã nhập: trong khoảng lệch đó có số tròn 0,1 L thì lấy số tròn (10000,01 → 10000), không thì giữ đúng (1696,46).
   */
  function litres(geo) {
    if (!geo.valid) return null;
    const V = geo.capacityL, tidy = Math.round(V * 10) / 10;
    return Math.abs(tidy - V) <= (0.006 * V) / geo.calcH ? tidy : Math.round(V * 1e3) / 1e3;
  }

  /**
   * Chiều cao bồn (mm) của bồn trụ đứng, từ miệng bồn tới đáy: số đã khai báo (refHeightMm, cột ref_height_mm; bồn của mã gồm
   * nhiều bồn: parts[].H), chưa khai báo thì theo loại bồn. Chưa biết, hoặc bồn hình dạng khác → 0.
   */
  function tankHeight(t) {
    if (!t || t.shape !== 'vcyl') return 0;
    const info = modelInfo(tankModels(t)[0]);
    return pos(t.refHeightMm) || (info && info.h) || 0;
  }

  /** Tên theo cỡ của một bồn: tên loại ("10m3", "Tote"); chưa chọn loại thì theo thể tích ("1,7m3"). */
  function sizeName(key, capL) {
    const info = modelInfo(key) || modelInfo(sizeModel(num(capL) / 1000));
    return info ? info.label : 'Bồn';
  }

  /**
   * Phần riêng của từng bồn → [{ n, no, name, key (loại, '' = chưa chọn), kind, on, capL (L), D (mm), H (mm), alert, geo }]; mã chỉ
   * có một bồn → []. capL / D / H = null khi chưa nhập lần nào. Mã 2 bồn chưa có parts (117, 125 trước khi tách riêng từng bồn):
   * kích thước chung đang lưu là của một bồn (sizeOwner), ngưỡng cảnh báo và loại chung dùng cho mọi bồn.
   */
  function tankParts(t) {
    const own = !!t && Array.isArray(t.parts) && t.parts.length > 1;
    const ms = t && Array.isArray(t.models) ? t.models : [];
    const keys = own ? t.parts.map((p, i) => (modelInfo(ms[i]) ? ms[i] : '')) : tankModels(t);
    if (keys.length < 2) return [];
    const saved = keys.map((k, i) => (own && t.parts[i] && typeof t.parts[i] === 'object' ? t.parts[i] : {}));
    const allOff = saved.every((p) => p.off === true); // mã đang bật mà bồn nào cũng ghi là tắt (dữ liệu lệch) → coi như dùng hết
    const parts = keys.map((key, i) => {
      const p = saved[i];
      const geo = p.geo && typeof p.geo === 'object' ? p.geo : null;
      return {
        n: intPos(p.n) || i + 1, no: intPos(p.no), key, kind: kindOf(p.kind) || kindOf(t.kind),
        on: tankActive(t) && (allOff || p.off !== true),
        capL: geo ? litres(geometry(geo)) : pos(p.capL), D: geo ? null : pos(p.D), H: pos(p.H), alert: p.alert || t.alert || null, geo,
      };
    });
    const k = own ? -1 : sizeOwner(t);
    if (k >= 0) Object.assign(parts[k], { capL: litres(geometry(t)), D: t.noD ? null : pos(t.D), H: pos(t.refHeightMm) });
    return nameParts(parts);
  }
  /**
   * Đặt tên cho từng bồn trong mã: tên theo cỡ; nhiều bồn cùng tên thì thêm "số 1", "số 2"… — số đã đặt giữ nguyên khi bồn
   * khác bị xóa, bồn mới lấy số tiếp theo. Sửa thẳng vào các phần tử của parts.
   */
  function nameParts(parts) {
    const groups = new Map();
    for (const p of parts) {
      const name = sizeName(p.key, p.capL);
      groups.set(name, [...(groups.get(name) || []), p]);
    }
    for (const [name, same] of groups) {
      if (same.length === 1) { Object.assign(same[0], { name, no: 0 }); continue; }
      const used = new Set();
      for (const p of same) { if (used.has(p.no)) p.no = 0; else if (p.no) used.add(p.no); }
      for (const p of same) {
        if (!p.no) { p.no = Math.max(0, ...used) + 1; used.add(p.no); }
        p.name = `${name} số ${p.no}`;
      }
    }
    return parts;
  }
  /**
   * Kích thước chung đang lưu của mã 2 bồn (chưa có parts) là của bồn nào (thứ tự 0, 1…): bồn có thể tích danh định gần nhất,
   * lệch tới 20% (VD 6,65 m³ là bồn 6m3); gần với tổng các bồn hoặc không gần bồn nào → −1.
   */
  function sizeOwner(t) {
    const geo = t.shape === 'vcyl' ? geometry(t) : null;
    if (!geo || !geo.valid) return -1;
    const m3 = tankModels(t).map((k) => modelInfo(k).m3);
    const off = [...m3, m3.reduce((a, v) => a + v, 0)].map((v) => Math.abs(geo.capacityL / 1000 - v) / v);
    const k = off.indexOf(Math.min(...off));
    return k < m3.length && off[k] <= 0.2 ? k : -1;
  }
  /**
   * Giao dịch không ghi là của bồn nào thì tính cho bồn này (số n): bồn đã chốt trong cấu hình (basePart, cột extra) — bồn có
   * sẵn trước khi mã được thêm bồn; mã 2 bồn chưa chốt thì là bồn mang kích thước chung của mã, không rõ thì bồn đầu tiên.
   */
  function basePart(t, parts = tankParts(t)) {
    const has = (n) => parts.some((p) => p.n === n);
    const owner = Array.isArray(t.parts) ? 0 : sizeOwner(t) + 1;
    return has(t.basePart) ? t.basePart : has(owner) ? owner : parts[0].n;
  }
  /**
   * Phiếu cũ của mã 117, 125 (ghi khi cả mã còn chung một sổ) cho biết bồn nào bằng TÊN bồn: { tên bồn → số bồn }, chốt lại
   * trong cấu hình (oldNames, cột extra) ở lần lưu đầu tiên để sau này đổi cỡ bồn (6m3 → 10m3) phiếu cũ vẫn về đúng bồn.
   * Mã không có phiếu kiểu này → null.
   */
  function slipNames(t, parts) {
    if (t.oldNames && typeof t.oldNames === 'object') return t.oldNames;
    if (!parts.length || (Array.isArray(t.parts) && t.parts.some((p) => p && p.n))) return null;
    return Object.fromEntries(parts.map((p) => [p.name, p.n]));
  }
  /** Cấu hình của mã t với các bồn parts (từ 2 bồn trở lên; dạng của tankParts). Mọi bồn đều tắt thì mã có active = false. */
  function withParts(t, parts) {
    const names = slipNames(t, tankParts(t));
    const list = nameParts(parts.map((p) => ({ ...p })));
    const out = { ...t, models: list.map((p) => p.key), basePart: basePart(t, list) };
    out.parts = list.map((p) => ({
      n: p.n, ...(p.no ? { no: p.no } : {}), ...(p.kind ? { kind: p.kind } : {}), ...(p.on ? {} : { off: true }),
      ...(p.geo ? { geo: p.geo } : { ...(p.capL > 0 ? { capL: p.capL } : {}), ...(p.D > 0 ? { D: p.D } : {}) }),
      ...(p.H > 0 ? { H: p.H } : {}), ...(p.alert ? { alert: p.alert } : {}),
    }));
    if (names) out.oldNames = names;
    ['alert', 'kind', 'noD', 'partNo', 'active'].forEach((k) => { delete out[k]; }); // đã nằm ở từng bồn
    if (out.refHeightMm) out.refHeightMm = 0;
    if (!parts.some((p) => p.on)) out.active = false;
    return out;
  }
  /** id của từng bồn trong mã gồm nhiều bồn, VD "t117~2" = bồn số 2 của mã t117. */
  const unitId = (codeId, part) => `${codeId}~${part}`;
  /** id bồn → [id của mã, số của bồn]; id của mã → [id, 0]. */
  function parseUnitId(id) {
    const m = /^(.+)~(\d+)$/.exec(String(id == null ? '' : id));
    return m ? [m[1], +m[2]] : [id, 0];
  }
  /**
   * Các bồn của một mã. Mã một bồn → [chính nó]. Mã gồm nhiều bồn → mỗi bồn một đối tượng có đủ trường như một bồn bình thường
   * (dùng được ở mọi chỗ cần một bồn), thêm: codeId (id của mã), part (số n của bồn), partName ("6m3"), capL (thể tích, L — chưa
   * nhập thì theo loại bồn).
   */
  function tankUnits(t) {
    const parts = tankParts(t);
    if (!parts.length) return [t];
    return parts.map((p) => {
      const u = { ...t, id: unitId(t.id, p.n), codeId: t.id, part: p.n, partName: p.name, refHeightMm: p.H || 0 };
      ['parts', 'basePart', 'oldNames', 'active'].forEach((k) => { delete u[k]; });
      for (const [k, v] of [['models', p.key && [p.key]], ['kind', p.kind], ['alert', p.alert]]) { if (v) u[k] = v; else delete u[k]; }
      if (!p.on) u.active = false;
      const capL = p.capL || (p.key ? modelInfo(p.key).m3 * 1000 : 0);
      if (p.geo) return { ...u, ...p.geo, capL };
      return resizeTank(u, p.D, capL) || resizeTank(u, 0, capL) || { ...u, D: 0, H: 0, capL: 0, noD: true };
    });
  }
  /**
   * Bồn trụ đứng t với đường kính Dmm (mm) và thể tích capL (L) mới; null nếu thể tích không đủ cho kiểu đáy bồn. Dmm = 0: chưa
   * có đường kính → noD = true, D chỉ là số tạm để có dung tích, không hiển thị ở đâu. Đường kính do xưởng tự nhập: không tự tính
   * hay gợi ý từ thể tích và chiều cao.
   */
  function resizeTank(t, Dmm, capL) {
    const known = num(Dmm) > 0;
    const D = known ? num(Dmm) : Math.round(1000 * Math.cbrt(num(capL) / 1000));
    const fit = fitVcyl(t, D, capL) || (t.part || !known ? fitVcyl({ ...t, bottom: 'flat' }, D, capL) : null);
    if (!fit) return null;
    const out = { ...fit, ...(t.part ? { capL } : {}) };
    if (known) delete out.noD;
    else out.noD = true;
    return out;
  }
  /** Phần riêng (dạng của tankParts) của bồn u, số n trong mã. */
  function asPart(u, n) {
    const flat = isFlat(u);
    return {
      n, no: 0, key: tankModels(u)[0] || '', kind: kindOf(u.kind), on: tankActive(u), alert: u.alert || null,
      capL: (flat && u.capL) || litres(geometry(u)), D: u.noD ? null : pos(u.D), H: pos(u.refHeightMm),
      geo: flat ? null : Object.fromEntries(GEO_FIELDS.filter((k) => u[k] !== undefined).map((k) => [k, u[k]])),
    };
  }
  /**
   * Ghép một bồn đã sửa (u: phần tử của tankUnits) vào cấu hình của mã — thể tích, chiều cao bồn chỉ ghi khi thật sự đổi (không đổi
   * thì vẫn theo loại bồn). Mã bồn, nhóm giám sát, quy cách nạp: chung cho cả mã.
   */
  function withUnit(t, u) {
    const cur = tankUnits(t).find((x) => x.part === u.part);
    const head = { ...t, code: u.code, group: u.group, pack: packNorm(u.pack) || undefined };
    if (!head.pack) delete head.pack;
    return withParts(head, tankParts(t).map((p) => {
      if (p.n !== u.part) return p;
      const q = asPart(u, p.n);
      const same = q.key === p.key;
      return { ...q, no: same ? p.no : 0, capL: same && u.capL === cur.capL ? p.capL : q.capL, H: same && tankHeight(u) === tankHeight(cur) ? p.H : q.H };
    }));
  }
  /** Cấu hình của mã t sau khi thêm bồn u (một bồn đủ trường như bồn thường), số n. Mã đang có một bồn: bồn đó giữ nguyên số liệu. */
  function addUnit(t, u, n) {
    const parts = tankParts(t);
    if (parts.length) return withParts(t, [...parts, asPart(u, n)]);
    const first = asPart(t, intPos(t.partNo) || 1);
    return withParts({ ...t, shape: 'vcyl', bottom: 'flat', basePart: first.n }, [first, asPart(u, n)]);
  }
  /** Cấu hình của mã t sau khi bỏ bồn số n. Còn một bồn thì mã lại lưu như bồn thường, partNo = số của bồn còn lại. */
  function removeUnit(t, n) {
    const rest = tankParts(t).filter((p) => p.n !== n);
    if (rest.length > 1) return withParts(t, rest);
    const u = tankUnits(t).find((x) => x.part === rest[0].n);
    const out = { ...u, id: t.id, partNo: u.part };
    ['codeId', 'part', 'partName', 'capL'].forEach((k) => { delete out[k]; });
    return out;
  }
  /**
   * Chia giao dịch của mã gồm nhiều bồn cho từng bồn: trả về hàm x → [phiếu của từng bồn], mỗi phiếu có part = số của bồn.
   * Phiếu mới đã ghi sẵn part (bồn không còn trong mã → [], không tính cho bồn khác). Phiếu không ghi part: của bồn basePart.
   * Phiếu cũ của mã 117, 125 ghi chung cho cả mã (slipNames): theo tên bồn trong phiếu — input.parts (đo riêng từng bồn; đo cả
   * hai thì tách thành hai phiếu), use (lúc đó đang dùng bồn nào); không có tên bồn thì của bồn basePart và có shared = true.
   * Mã một bồn → null (mã từng có nhiều bồn: chỉ bỏ phiếu của bồn đã xóa). Không đổi gì trong cơ sở dữ liệu.
   */
  function txSplitter(t) {
    const parts = tankParts(t);
    if (!parts.length) {
      const own = t && intPos(t.partNo);
      return own ? (x) => (!x.part || x.part === own ? [x] : []) : null;
    }
    const base = basePart(t, parts);
    const names = slipNames(t, parts);
    const here = new Set(parts.map((p) => p.n));
    const at = (name) => (names && typeof name === 'string' && Object.prototype.hasOwnProperty.call(names, name) ? names[name] : 0);
    return (x) => {
      if (x.part) return here.has(x.part) ? [x] : [];
      const measured = (x.input && Array.isArray(x.input.parts) ? x.input.parts : []).filter((p) => p && at(p.name));
      if (x.type === 'measure' && measured.length) {
        return measured.map((p) => {
          const one = { ...x, part: at(p.name), input: { mode: 'sheet', V: p.V, D: p.D, hCm: p.hCm, density: x.density } };
          if (measured.length === 1) return one;
          delete one.heightMm;
          return { ...one, measuredKg: num(p.kg), volumeL: num(p.kg) / (num(x.density) > 0 ? num(x.density) : 1) };
        }).filter((y) => here.has(y.part));
      }
      const part = at(x.use);
      if (part) return here.has(part) ? [{ ...x, part }] : [];
      return [names ? { ...x, part: base, shared: true } : { ...x, part: base }];
    };
  }
  /**
   * Xóa bồn số n khỏi mã t: trả về hàm x → giao dịch còn giữ lại — chính x nếu không liên quan, null nếu là của bồn bị xóa; phiếu
   * cũ đo cả hai bồn thì còn lại phần của bồn kia.
   */
  function slipKeeper(t, n) {
    const split = txSplitter(t);
    return (x) => {
      const all = split(x);
      const rest = all.filter((y) => y.part !== n);
      return all.length && rest.length === all.length ? x : rest[0] || null;
    };
  }
  /** Tính được chiều cao mức (mm) của bồn hay không: phải biết đường kính hoặc chiều cao bồn. */
  const heightKnown = (t) => !(t && t.noD) || tankHeight(t) > 0;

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

  /* ------------------------------------------------------------------ *
   *  QUY CÁCH NẠP — VD bồn 101: 1 phuy = 200 kg; hàng về bằng tote: 1 tote = 1.000 kg; hàng về bằng bao jumbo (25/12/2026):
   *  1 bao jumbo = số kg xưởng nhập. Không tính theo pallet (xưởng bỏ).
   *  Khai báo theo mã bồn (dùng chung cho mọi bồn của mã), lưu ở cột extra: pack = { type, kg }
   *    type  'phuy' | 'tote' | 'jumbo' — hàng về bằng phuy, tote hay bao jumbo
   *    kg    khối lượng mỗi phuy / tote / bao jumbo (kg)
   *  Phiếu Nạp của bồn đã khai báo có ô "Số phuy" (tote) cạnh ô số lượng: chọn số phuy thì số kg tự điền = số phuy × kg, gõ kg thì
   *  số phuy tự hiện (packCount). Phiếu ghi như mọi phiếu (qtyKg là số kg thật, unit = 'kg' | 't' | 'L') và thêm số phuy đã chọn ở
   *  input = { mode: 'pack', n, type, kg } — chép quy cách lúc nạp nên đổi quy cách sau này không đổi phiếu cũ.
   * ------------------------------------------------------------------ */
  // label: tên ở nút chọn · word: tên trong câu ("Số phuy", "3 bao jumbo") · kg: số hay gặp điền sẵn khi chọn (bao jumbo: không có,
  // xưởng tự nhập)
  const PACK_TYPES = {
    phuy: { label: 'Phuy', word: 'phuy', kg: 200 },
    tote: { label: 'Tote', word: 'tote', kg: 1000 },
    jumbo: { label: 'Bao jumbo', word: 'bao jumbo', kg: 0 },
  };
  /** Tên loại quy cách viết trong câu: 'phuy', 'tote', 'bao jumbo'. */
  const packWord = (type) => (Object.prototype.hasOwnProperty.call(PACK_TYPES, type) ? PACK_TYPES[type].word : String(type || ''));
  const PACK_MAX_KG = 100000; // một phuy / tote / bao jumbo nặng tối đa (kg)
  const kg3 = (v) => Math.round(v * 1000) / 1000;
  /** Quy cách đã lưu hoặc vừa nhập → { type, kg } chuẩn; không có / sai → null. */
  function packNorm(p) {
    if (!p || typeof p !== 'object' || !Object.prototype.hasOwnProperty.call(PACK_TYPES, p.type)) return null;
    const kg = num(p.kg, NaN);
    return kg > 0 && kg <= PACK_MAX_KG ? { type: p.type, kg: kg3(kg) } : null;
  }
  /** Quy cách nạp của bồn t (bồn của mã gồm nhiều bồn: quy cách của mã) → { type, kg } hoặc null. */
  const packOf = (t) => packNorm(t && t.pack);
  /** kg đúng bằng một số nguyên phuy / tote của quy cách p → số đó; không → 0. (phuy 200 kg: 800 kg → 4; 780 kg → 0) */
  function packWhole(p, kg) {
    const n = p ? Math.round(kg / p.kg) : 0;
    return n > 0 && Math.abs(kg - n * p.kg) <= p.kg * 1e-4 ? n : 0;
  }
  /** kg có thể là cân thực tế của n phuy / tote: lệch không quá nửa cái, nhiều cái thì không quá 5% tổng. (780 kg ↔ 4 phuy 200 kg) */
  const packNear = (p, kg, n) => !!p && n > 0 && Math.abs(kg - n * p.kg) <= Math.max(p.kg / 2, n * p.kg * 0.05);
  /**
   * Số phuy / tote hiện cạnh số kg đang nhập ở phiếu Nạp: đúng số nguyên lần thì là số đó; cân thực tế lệch chút ít thì giữ số
   * người dùng đã chọn (picked); còn lại 0 = chưa rõ, để trống cho người dùng chọn.
   */
  const packCount = (p, kg, picked) => packWhole(p, kg) || (packNear(p, kg, picked) ? picked : 0);
  /**
   * Số phuy / tote đã ghi ở phiếu nạp → { type, kg, items, totalKg (số phuy × kg), even: số kg của phiếu đúng bằng totalKg };
   * phiếu không ghi → null. Phiếu cũ: unit = 'phuy' | 'tote' (n là số đã nhập) đọc như phiếu mới; unit = 'pallet' (n là số pallet,
   * input.per số phuy / tote một pallet) đổi ra số phuy / tote.
   */
  function txPack(x) {
    const i = x && x.input;
    const p = i && i.mode === 'pack' ? packNorm(i) : null;
    const items = num(i && i.n, NaN) * (x && x.unit === 'pallet' ? num(i && i.per, NaN) : 1);
    if (!p || !(items > 0)) return null;
    const totalKg = kg3(items * p.kg);
    return { ...p, items: kg3(items), totalKg, even: Math.abs(num(x.qtyKg, NaN) - totalKg) <= p.kg * 1e-4 };
  }
  /** Khối lượng kg vừa bao nhiêu phuy / tote nguyên của bồn t → { type, kg, items } hoặc null. */
  function packFit(t, kg) {
    const p = packOf(t);
    return p && kg >= 0 ? { ...p, items: Math.floor(kg / p.kg + 1e-9) } : null;
  }

  /* ------------------------------------------------------------------ *
   *  ĐO MỨC BẰNG ĐẾM BAO JUMBO (yêu cầu 25/12/2026) — hàng để nguyên trong bao jumbo (bồn loại Jumbo, bagTank):
   *    khối lượng (kg) = số bao nguyên × kg mỗi bao + số kg còn trong bao đang dùng dở
   *  kg mỗi bao: quy cách nạp "bao jumbo" của bồn, chưa khai báo thì xưởng nhập ở phiếu (lưu luôn vào quy cách nạp nếu muốn).
   *  Phiếu ghi như mọi phiếu đo (measuredKg; thể tích = kg ÷ tỉ trọng của bồn) và input = { mode: 'bags', n, kg, rest }.
   * ------------------------------------------------------------------ */
  /** n bao nguyên × kg mỗi bao + rest kg bao dở → kg (3 số lẻ); số sai (n không phải số nguyên ≥ 0, có bao mà thiếu kg) → NaN. */
  function bagMass(n, kg, rest) {
    const N = num(n, NaN), K = num(kg, NaN), R = rest === '' || rest == null ? 0 : num(rest, NaN);
    if (!(N >= 0) || !Number.isInteger(N) || !(R >= 0) || (N > 0 && !(K > 0))) return NaN;
    return kg3(N * (N > 0 ? K : 0) + R);
  }
  /** Phiếu đo bằng đếm bao → { n, kg, rest, totalKg }; phiếu khác → null. */
  function txBags(x) {
    const i = x && x.type === 'measure' ? x.input : null;
    if (!i || i.mode !== 'bags') return null;
    const n = num(i.n, NaN), kg = num(i.kg, 0), rest = num(i.rest, 0);
    return n >= 0 ? { n, kg, rest, totalKg: kg3(n * kg + rest) } : null;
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

  /** Chuẩn hoá & kiểm tra bảng hiệu chuẩn bồn: [[h_mm, V_L], ...] → {hs, vs, errors}. */
  function normalizeTable(rows) {
    const errors = [];
    const pts = (Array.isArray(rows) ? rows : [])
      .map((r) => [num(r[0], NaN), num(r[1], NaN)])
      .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
    pts.sort((a, b) => a[0] - b[0]);
    if (pts.length < 2) errors.push('Bảng hiệu chuẩn cần ít nhất 2 dòng (chiều cao; thể tích).');
    for (let i = 0; i < pts.length; i++) {
      if (pts[i][0] < 0 || pts[i][1] < 0) { errors.push('Bảng hiệu chuẩn không được có giá trị âm.'); break; }
      if (i > 0 && pts[i][0] === pts[i - 1][0]) { errors.push(`Bảng hiệu chuẩn trùng chiều cao ${pts[i][0]} mm.`); break; }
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
   * g = { shape, D, H, L, W, bottom, coneH, coneD, dishZ, heads, headZ, table }, kèm refHeightMm / models của bồn trụ đứng
   * Bồn trụ đứng (đáy phẳng) đã biết chiều cao thật (tankHeight): dung tích (capacityL, để tính %) vẫn theo kích thước đã lưu; mức
   * tính từ đáy lên như bảng Đo mức (phần còn lại = chiều cao bồn − h, sheetMass): có đường kính thì mỗi mm chứa 3,14 × r² — trụ thẳng
   * cao đúng chiều cao bồn, nên bồn cao 185 cm vừa đo trống 100 cm thì mức đúng 85 cm và thể tích 3,14 × r² × 0,85 m. Trụ đó có thể
   * chứa nhiều hơn dung tích một chút (bồn 2,1 m³ đường kính 1,274 m cao 1,85 m: 2,357 m³): fullL là thể tích khi đầy tới miệng bồn.
   * Chưa có đường kính (noD): mức chia đều theo dung tích, bồn đầy nửa dung tích là nửa chiều cao. Chưa biết chiều cao thật: theo
   * chiều cao tính ngược từ thể tích và đường kính (calcH).
   * Trả về { valid, errors, maxH, calcH, capacityL, fullL, volumeAt(hMm), heightAt(L), parts }.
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
    const calcH = maxH;
    const realH = valid && (g.noD || isFlat(g)) ? tankHeight(g) : 0;
    let volumeAt, heightAt;
    if (!valid) {
      volumeAt = () => 0;
      heightAt = () => 0;
    } else if (table) {
      volumeAt = (h) => interp(table.hs, table.vs, clamp(num(h), 0, maxH));
      heightAt = (v) => interpInverse(table.hs, table.vs, Math.max(0, num(v)));
    } else {
      volumeAt = (h) => volMm3(clamp(num(h), 0, calcH)) / MM3_PER_L;
      heightAt = (v) => bisect(volumeAt, Math.max(0, num(v)), calcH);
    }
    const capacityL = valid ? volumeAt(calcH) : 0;
    let fullL = capacityL; // thể tích khi đầy tới miệng bồn
    if (realH && capacityL > 0) {
      // Mức tính từ đáy lên như bảng Đo mức: thể tích = số lít mỗi mm × mức (có đường kính: 3,14 × r²; chưa có: dung tích ÷ chiều cao)
      const perMm = g.noD ? capacityL / realH : (SHEET_PI * (num(g.D) / 2) * (num(g.D) / 2)) / MM3_PER_L; // lít trên mỗi mm chiều cao
      fullL = perMm * realH;
      volumeAt = (h) => clamp(perMm * num(h), 0, fullL);
      heightAt = (v) => clamp(num(v) / perMm, 0, realH);
      parts = { ...parts, H: (parts.H * realH) / calcH, bottomH: (parts.bottomH * realH) / calcH }; // để vẽ hình bồn
      maxH = realH;
    }
    if (valid && capacityL <= 0) errors.push('Dung tích tính được bằng 0 — kiểm tra lại kích thước.');
    return { shape, valid: valid && capacityL > 0, errors, maxH, calcH, capacityL, fullL: valid && capacityL > 0 ? fullL : 0, volumeAt, heightAt, parts };
  }

  /* ------------------------------------------------------------------ *
   *  BẢNG ĐO BỒN (bảng Đo mức của xưởng)
   * ------------------------------------------------------------------ */
  /** Hằng số π của bảng đo — giữ đúng 3,14 như bảng tính của xưởng. */
  const SHEET_PI = 3.14;

  /**
   * Khối lượng trong bồn trụ đứng theo bảng Đo mức — cách tính xưởng chốt ngày 22/12/2026 ("từ trên cao đo xuống đụng mặt chất lỏng
   * là 180 cm mà bồn cao tổng là 2,1 m thì phần còn trống là 180 cm, còn lại bao nhiêu"):
   *   phần còn lại (cm) = chiều cao bồn × 100 − h
   *   khối lượng (tấn)  = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng
   *   V   thể tích bồn, m³ — không dùng để tính khối lượng, chỉ để ra % thể tích bồn (pct)
   *   D   đường kính, m (r = D ÷ 2)
   *   hCm chiều cao phần đo được, cm — đo từ miệng bồn xuống mặt chất lỏng (phần trống); không giới hạn
   *   density tỉ trọng, g/cm³ (= tấn/m³ = kg/L) · H chiều cao bồn, m (từ miệng bồn tới đáy)
   * m³ × g/cm³ = tấn. h tới hoặc sâu hơn đáy bồn (h ≥ chiều cao bồn) → 0, không bao giờ ra số âm. Chưa có chiều cao bồn hoặc đường
   * kính thì không tính được (ok = false). Thay cho công thức cũ V × tỉ trọng − 3,14 × r × r × (h ÷ 100) × tỉ trọng (kèm phần đáy côn):
   * hai cách chỉ ra cùng số khi V đúng bằng 3,14 × r × r × chiều cao bồn.
   * Trả về { ok, r, area (m²), leftCm (phần còn lại, cm), paintM3 (thể tích còn, m³), tons, kg, pct (% của V), empty (h ≥ chiều cao bồn) }.
   */
  function sheetMass(V, D, hCm, density, H) {
    const r = D / 2;
    const deep = H * 100; // chiều cao bồn, cm
    const ok = r > 0 && deep > 0 && hCm >= 0;
    const empty = ok && hCm >= deep - 1e-9; // đo tới / quá đáy bồn
    const leftCm = ok && !empty ? deep - hCm : 0;
    const paintM3 = SHEET_PI * r * r * (leftCm / 100);
    const tons = SHEET_PI * r * r * (leftCm / 100) * density;
    return { ok, r, area: SHEET_PI * r * r, leftCm, paintM3, tons, kg: tons * 1000, pct: V > 0 ? (paintM3 / V) * 100 : 0, empty };
  }

  /**
   * Đường kính D (m) và chiều cao bồn H (m) mà bảng Đo mức dùng cho bồn u (bồn thường, hoặc phần tử của tankUnits), làm tròn như
   * các ô của bảng (D 4 chữ số lẻ, H 3 chữ số lẻ); chưa có số nào thì số đó = 0.
   */
  function sheetDims(u) {
    const D = u && u.shape === 'vcyl' && !u.noD && num(u.D) > 0 ? Math.round((num(u.D) / 1000) * 1e4) / 1e4 : 0;
    const h = tankHeight(u);
    return { D, H: h > 0 ? Math.round((h / 1000) * 1e3) / 1e3 : 0 };
  }
  /**
   * Phiếu Đo mức bằng bảng x (input.mode = sheet) tính lại với đường kính, chiều cao bồn dims = { D (m), H (m) } — số đo hCm, tỉ
   * trọng, thể tích V của phiếu giữ nguyên; khối lượng, thể tích còn, mức làm tròn như lúc lưu phiếu. Trả về phiếu mới (cùng id, ghi
   * D, H đã dùng vào input); phiếu đã đúng số, hoặc không đủ số để tính → null.
   */
  function sheetRedo(x, dims) {
    const inp = x && x.input;
    if (!inp || inp.mode !== 'sheet' || Array.isArray(inp.parts) || !(dims && dims.D > 0 && dims.H > 0)) return null;
    const hCm = num(inp.hCm, NaN);
    if (!(hCm >= 0)) return null;
    const den = num(x.density) > 0 ? num(x.density) : num(inp.density) > 0 ? num(inp.density) : 1;
    const s = sheetMass(num(inp.V), dims.D, hCm, den, dims.H);
    if (!s.ok) return null;
    const measuredKg = Math.round(s.tons * 1e6) / 1000;
    const volumeL = Math.round(s.paintM3 * 1e6) / 1000;
    const heightMm = Math.round(s.leftCm * 1e4) / 1000;
    const same = num(inp.D) === dims.D && num(inp.H) === dims.H && measuredKg === num(x.measuredKg, NaN)
      && volumeL === num(x.volumeL, NaN) && heightMm === num(x.heightMm, NaN);
    return same ? null : { ...x, measuredKg, volumeL, heightMm, input: { ...inp, D: dims.D, H: dims.H } };
  }
  /**
   * Sửa đường kính / chiều cao bồn (mã before → after, cùng id) thì các phiếu Đo mức bằng bảng đã ghi của bồn đó tính lại theo số
   * mới — xưởng chốt ngày 23/12/2026: phiếu đo luôn tính theo số đang lưu ở bồn. Chỉ bồn có đường kính hoặc chiều cao đổi khác trước
   * và đủ cả hai số; bồn khác của mã, phiếu nạp / xuất / điều chỉnh, phiếu đo kiểu khác giữ nguyên. txList: mọi phiếu (dạng lưu, mỗi
   * phiếu của mã gồm nhiều bồn ghi part). Trả về [phiếu đã tính lại] (đối tượng mới, cùng id); không phiếu nào đổi → [].
   */
  function sheetRecalc(before, after, txList) {
    if (!before || !after || before.id !== after.id) return [];
    const keyOf = (u) => u.part || 0;
    const was = new Map(tankUnits(before).map((u) => [keyOf(u), sheetDims(u)]));
    const units = tankUnits(after);
    const changed = new Map();
    for (const u of units) {
      const now = sheetDims(u);
      const old = was.get(keyOf(u));
      if (now.D > 0 && now.H > 0 && !(old && old.D === now.D && old.H === now.H)) changed.set(keyOf(u), now);
    }
    if (!changed.size) return [];
    const split = txSplitter(after);
    const out = [];
    for (const x of txList || []) {
      if (!x || x.tankId !== after.id || x.type !== 'measure' || !x.input || x.input.mode !== 'sheet') continue;
      const [y] = split ? split(x) : [x];
      const dims = y ? changed.get(units.length > 1 ? y.part : 0) : null;
      const fixed = dims ? sheetRedo(x, dims) : null;
      if (fixed) out.push(fixed);
    }
    return out;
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
    // Đo bằng bảng có thể ra nhiều hơn dung tích một chút (trụ thẳng cao đúng chiều cao bồn: fullL) — mức vẫn đúng chiều cao bồn − h
    const heightMm = !heightKnown(tank) ? null : geo && geo.valid ? geo.heightAt(clamp(volL, 0, Math.max(capL, num(geo.fullL)))) : 0;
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

  /** Đọc bảng hiệu chuẩn dán từ Excel/văn bản: mỗi dòng "chiều cao [tab|;] thể tích". */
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
    SHAPES, HEAD_TYPES, BOTTOM_TYPES, TX_TYPES, STATUS, ATTENTION, TANK_MODELS, modelInfo, sizeModel, modelForVolume, pictureRatio, tankModels, tankModelText,
    TANK_GROUPS, PASTI_LABELS, tankGroup, inGroup, tankLabel, tankRef, TANK_KINDS, defaultKind, tankKind, bagTank, tankActive, NEAR_EMPTY_PCT, alertOf,
    PACK_TYPES, packWord, packNorm, packOf, packWhole, packNear, packCount, txPack, packFit, bagMass, txBags,
    sizeName, tankParts, withParts, unitId, parseUnitId, tankUnits, resizeTank, withUnit, addUnit, removeUnit, txSplitter, slipKeeper,
    tankHeight, heightKnown,
    segmentArea, vBottomDepth, normalizeTable, interp, interpInverse, bisect, geometry,
    SHEET_PI, sheetMass, sheetDims, sheetRedo, sheetRecalc, fitVcyl,
    pad, VN_OFFSET_MS, vnParts, vnMs, localKey, toMs, makeKeyFn, keyToDate, keyWeekday, addDays, addYears, daysInMonth, keyRange, daysBetweenKeys, dayStartMs,
    txCompare, replay, balanceAt, dailyLedger, periodSummary, sumLedgers, averageDaily, fifoLots, tankMetrics,
    parseNumber, parseTableText, niceTicks,
  };
});
