/*
 * KovaNano — Danh sách bồn mặc định & dữ liệu mẫu (demo) để chạy thử.
 * Dữ liệu mẫu được đánh dấu demo: true và có thể xóa trong mục Cài đặt.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./calc.js'));
  else root.KNDemo = factory(root.KNCalc);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (C) {
  'use strict';

  // 26 bồn 101–126; bồn 112, 124, 126 mang mã FM (giữ như hệ thống cũ)
  const CODES = [];
  for (let i = 101; i <= 126; i++) CODES.push(i === 112 || i === 124 || i === 126 ? 'FM' + i : String(i));

  const BASE = {
    name: '', materialId: '', location: '', note: '',
    shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', coneH: 300, coneD: 0, dishZ: 0,
    L: 2000, W: 1000, heads: 'flat', headZ: 0, table: [],
    maxFillPct: 95, lowPct: 20, critPct: 10, deadVolumeL: 0, refHeightMm: 0,
  };

  /** 26 bồn trống với kích thước mặc định — cần cấu hình lại theo bồn thật. */
  function blank(now) {
    return {
      materials: [],
      tanks: CODES.map((code) => ({ ...BASE, id: 't' + code, code, name: 'Bồn ' + code, createdAt: now, updatedAt: now })),
      tx: [],
    };
  }

  const MATERIALS = [
    { id: 'mNL01', code: 'NL01', name: 'Nhựa nhũ tương acrylic', density: 1.05, leadTimeDays: 3, safetyDays: 2, supplier: 'NCC Nhựa A' },
    { id: 'mNL02', code: 'NL02', name: 'Nước khử khoáng', density: 1.0, leadTimeDays: 1, safetyDays: 1, supplier: 'Xưởng xử lý nước (nội bộ)' },
    { id: 'mNL03', code: 'NL03', name: 'Dung môi Texanol', density: 0.95, leadTimeDays: 4, safetyDays: 2, supplier: 'NCC Dung môi B' },
    { id: 'mNL04', code: 'NL04', name: 'Propylene glycol', density: 1.036, leadTimeDays: 4, safetyDays: 2, supplier: 'NCC Hóa chất C' },
    { id: 'mNL05', code: 'NL05', name: 'Phụ gia phân tán', density: 1.1, leadTimeDays: 5, safetyDays: 2, supplier: 'NCC Phụ gia D' },
    { id: 'mNL06', code: 'NL06', name: 'Phụ gia phá bọt', density: 0.9, leadTimeDays: 5, safetyDays: 2, supplier: 'NCC Phụ gia D' },
    { id: 'mNL07', code: 'NL07', name: 'Nano silica sol', density: 1.2, leadTimeDays: 3, safetyDays: 2, supplier: 'NCC Vật liệu nano E' },
    { id: 'mNL08', code: 'NL08', name: 'Phụ gia làm đặc', density: 1.05, leadTimeDays: 5, safetyDays: 2, supplier: 'NCC Phụ gia D' },
  ];

  // rate = tiêu thụ trung bình/ngày theo tỷ lệ dung tích; daily = đo mức mỗi sáng (còn lại đo thứ Hai)
  const T = {
    101: { shape: 'hcyl', D: 2000, L: 4000, heads: 'ellip21', m: 'NL01', rate: 0.045, daily: true, loc: 'Khu A – bồn ngoài trời', dead: 60 },
    102: { shape: 'hcyl', D: 2000, L: 4000, heads: 'ellip21', m: 'NL01', rate: 0.04, daily: true, loc: 'Khu A – bồn ngoài trời', dead: 60 },
    103: { shape: 'hcyl', D: 2000, L: 4000, heads: 'ellip21', m: 'NL02', rate: 0.085, daily: true, loc: 'Khu A – bồn ngoài trời', dead: 60 },
    104: { shape: 'hcyl', D: 1800, L: 3500, heads: 'hemi', m: 'NL02', rate: 0.075, daily: true, loc: 'Khu A – bồn ngoài trời', dead: 50 },
    105: { shape: 'vcyl', D: 1600, H: 2000, bottom: 'cone', coneH: 500, coneD: 80, m: 'NL01', rate: 0.06, daily: true, loc: 'Khu B – nhà xưởng' },
    106: { shape: 'vcyl', D: 1600, H: 2000, bottom: 'cone', coneH: 500, coneD: 80, m: 'NL01', rate: 0.055, daily: true, loc: 'Khu B – nhà xưởng' },
    107: { shape: 'vcyl', D: 1600, H: 2000, bottom: 'cone', coneH: 500, coneD: 80, m: 'NL04', rate: 0.035, daily: true, loc: 'Khu B – nhà xưởng' },
    108: { shape: 'vcyl', D: 1400, H: 1800, bottom: 'flat', m: 'NL03', rate: 0.05, loc: 'Khu B – nhà xưởng', anomaly: 6, dead: 15 },
    109: { shape: 'vcyl', D: 1400, H: 1800, bottom: 'flat', m: 'NL03', rate: 0.06, loc: 'Khu B – nhà xưởng', scenario: { days: 7, endPct: 0.27 }, dead: 15 },
    110: { shape: 'vcyl', D: 1200, H: 1600, bottom: 'ellip21', m: 'NL05', rate: 0.03, loc: 'Khu C – phụ gia' },
    111: { shape: 'vcyl', D: 1200, H: 1600, bottom: 'ellip21', m: 'NL05', rate: 0.028, loc: 'Khu C – phụ gia' },
    FM112: { shape: 'vcyl', D: 1200, H: 1500, bottom: 'cone', coneH: 400, coneD: 100, m: 'NL07', rate: 0.07, loc: 'Khu FM – vật liệu nano', scenario: { days: 11, endPct: 0.075 } },
    113: { shape: 'vcyl', D: 1000, H: 1400, bottom: 'flat', m: 'NL06', rate: 0.012, loc: 'Khu C – phụ gia' },
    114: { shape: 'vcyl', D: 1000, H: 1400, bottom: 'flat', m: 'NL06', rate: 0.015, loc: 'Khu C – phụ gia' },
    115: { shape: 'vcyl', D: 1000, H: 1400, bottom: 'flat', m: 'NL08', rate: 0.025, loc: 'Khu C – phụ gia' },
    116: { shape: 'vcyl', D: 1000, H: 1400, bottom: 'flat', m: 'NL08', rate: 0.022, loc: 'Khu C – phụ gia' },
    117: { shape: 'vcyl', D: 1200, H: 1600, bottom: 'flat', m: 'NL04', rate: 0.045, loc: 'Khu B – nhà xưởng', scenario: { days: 10, endPct: 0.16 } },
    118: { shape: 'vcyl', D: 1200, H: 1600, bottom: 'flat', m: 'NL05', rate: 0.03, loc: 'Khu C – phụ gia' },
    119: { shape: 'rect', L: 1200, W: 1000, H: 1000, m: 'NL06', rate: 0.02, loc: 'Kho IBC' },
    120: { shape: 'rect', L: 1200, W: 1000, H: 1000, m: '', nodata: true, loc: 'Kho IBC', note: 'IBC dự phòng – chưa đưa vào sử dụng' },
    121: { shape: 'rect', L: 1200, W: 1000, H: 1150, m: 'NL08', rate: 0.03, loc: 'Kho IBC' },
    122: { shape: 'hcyl', D: 1200, L: 2500, heads: 'flat', m: 'NL03', rate: 0.04, daily: true, loc: 'Khu A – bồn ngoài trời' },
    123: { shape: 'hcyl', D: 1200, L: 2500, heads: 'flat', m: 'NL04', rate: 0.035, daily: true, loc: 'Khu A – bồn ngoài trời' },
    FM124: { shape: 'vcyl', D: 1000, H: 1200, bottom: 'cone', coneH: 400, m: 'NL07', rate: 0.05, loc: 'Khu FM – vật liệu nano' },
    125: { shape: 'table', baseGeo: { shape: 'hcyl', D: 1500, L: 3000, heads: 'ellip21' }, m: 'NL02', rate: 0.07, daily: true, loc: 'Khu A – bồn ngoài trời', note: 'Barem theo biên bản hiệu chuẩn (mẫu)' },
    FM126: { shape: 'vcyl', D: 1000, H: 1000, bottom: 'hemi', m: 'NL07', rate: 0.04, loc: 'Khu FM – vật liệu nano' },
  };

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (ms) => { const d = new Date(ms); return `${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; };
  const GEO_KEYS = ['shape', 'D', 'H', 'L', 'W', 'bottom', 'coneH', 'coneD', 'heads', 'headZ', 'dishZ'];
  const H = 3600e3;

  /** Sinh dữ liệu mẫu 35 ngày tính tới thời điểm `now`. */
  function generate(now) {
    const rnd = mulberry32(20261214);
    const DAYS = 35;
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const dayMs = (d) => { const x = new Date(today); x.setDate(x.getDate() - (DAYS - 1 - d)); return x.getTime(); };

    const materials = MATERIALS.map(({ supplier, ...m }) => ({ ...m, note: '', createdAt: now, updatedAt: now }));
    const supplierOf = Object.fromEntries(MATERIALS.map((m) => [m.id, m.supplier]));
    const tanks = [];
    const tx = [];
    let seq = 0;
    let docSeq = 100;
    const products = ['SP-A', 'SP-B', 'SP-C', 'SP-D', 'SP-E', 'SP-F'];

    CODES.forEach((code, ci) => {
      const cfg = T[code];
      const t = {
        ...BASE, id: 't' + code, code, name: 'Bồn ' + code,
        location: cfg.loc || '', note: cfg.note || '', materialId: cfg.m ? 'm' + cfg.m : '',
        deadVolumeL: cfg.dead || 0, createdAt: now, updatedAt: now,
      };
      if (cfg.shape === 'table') {
        t.shape = 'table';
        t.table = C.barem(C.geometry(cfg.baseGeo), 100).map((r) => [Math.round(r.h), round(r.v, 1)]);
      } else {
        GEO_KEYS.forEach((k) => { if (cfg[k] != null) t[k] = cfg[k]; });
      }
      tanks.push(t);
      if (cfg.nodata) return;

      const geo = C.geometry(t);
      const mat = materials.find((m) => m.id === t.materialId);
      const rho = mat.density;
      const capKg = geo.capacityL * rho;
      const deadKg = (t.deadVolumeL || 0) * rho;
      const base = { tankId: t.id, materialId: mat.id, materialName: mat.name, density: rho, demo: true };
      const push = (o) => {
        if (o.ts >= now) return false;
        seq++;
        tx.push({ ...base, ...o, id: 'd' + seq.toString(36) + '-' + code, createdAt: seq, ts: new Date(o.ts).toISOString() });
        return true;
      };
      let bal = capKg * (0.55 + rnd() * 0.3);

      const measure = (ts, factor) => {
        const vol = Math.min(geo.capacityL, (bal * factor) / rho);
        const h = Math.round(geo.heightAt(vol)); // đọc thước/đo mức làm tròn tới mm
        const v = geo.volumeAt(h);
        const kg = round(v * rho, 2);
        if (push({ type: 'measure', ts, measuredKg: kg, heightMm: h, volumeL: round(v, 2), input: { mode: 'height', value: h }, operator: 'Tổ vận hành ca 1' })) bal = kg;
      };
      const refill = (ts, toPct) => {
        const q = Math.floor((toPct * capKg - bal) / 10) * 10;
        if (q <= 0) return;
        const ok = push({
          type: 'refill', ts, qtyKg: q, qtyL: round(q / rho, 2), unit: 'kg',
          lot: `L${ymd(ts)}-${code}`, supplier: supplierOf[mat.id], docNo: `PN-${ymd(ts).slice(0, 4)}-${++docSeq}`,
          operator: 'Kho nguyên liệu',
        });
        if (ok) bal += q;
      };

      // Kịch bản: nạp đầy cách đây N ngày rồi tiêu thụ dần tới mức endPct vào cuối hôm qua
      // (để minh họa các cảnh báo). Mỗi ngày tính lại lượng cần dùng nên luôn hội tụ về đích.
      const sc = cfg.scenario;
      const scStart = sc ? DAYS - sc.days : Infinity;
      const workDaysLeft = (d) => {
        let n = 0;
        for (let j = d; j < DAYS - 1; j++) if (new Date(dayMs(j)).getDay() !== 0) n++;
        return n;
      };

      // Ngày có lần đo phát hiện hao hụt bất thường (lùi về ngày làm việc nếu trùng Chủ nhật)
      let anomalyDay = -1;
      if (cfg.anomaly) {
        anomalyDay = DAYS - cfg.anomaly;
        while (anomalyDay > 1 && new Date(dayMs(anomalyDay)).getDay() === 0) anomalyDay--;
      }

      measure(dayMs(0) + 6.5 * H, 1); // tồn đầu kỳ
      const trigger = 0.25 + rnd() * 0.06;
      for (let d = 0; d < DAYS; d++) {
        const t0 = dayMs(d);
        const dow = new Date(t0).getDay();
        const working = dow !== 0; // nghỉ Chủ nhật
        const inScenario = d >= scStart;
        if (d > 0 && working && (cfg.daily || dow === 1 || d === anomalyDay)) {
          let factor = 1 - 0.0015 + (rnd() - 0.5) * 0.004;
          if (d === anomalyDay) factor = 0.975; // hao hụt bất thường (rò rỉ?)
          measure(t0 + 7 * H + rnd() * 0.3 * H, factor);
        }
        if (!working) continue;
        if (d === scStart) refill(t0 + 8 * H + rnd() * 0.5 * H, 0.85);
        else if (!inScenario && bal < trigger * capKg) refill(t0 + 8 * H + rnd() * 0.6 * H, 0.86 + rnd() * 0.06);

        let dayUse;
        let floorKg = deadKg + 0.5;
        if (inScenario && d < DAYS - 1) {
          const left = workDaysLeft(d);
          dayUse = left > 0 ? ((bal - sc.endPct * capKg) / left) * (0.92 + rnd() * 0.16) : 0;
          floorKg = Math.max(floorKg, sc.endPct * capKg * 0.97);
        } else if (inScenario) {
          dayUse = 0.5 * cfg.rate * capKg; // hôm nay: tiêu thụ nhẹ
          floorKg = Math.max(floorKg, sc.endPct * capKg * 0.6);
        } else {
          dayUse = cfg.rate * capKg * (0.85 + rnd() * 0.3);
        }
        const n = 1 + Math.floor(rnd() * 3);
        for (let k = 0; k < n; k++) {
          const ts = t0 + (9 + k * (8 / n) + rnd() * (6 / n)) * H;
          let q = round((dayUse / n) * (0.85 + rnd() * 0.3), 1);
          const avail = bal - floorKg;
          if (q > avail) q = round(Math.max(0, avail), 1);
          if (q <= 0) break;
          const hh = new Date(ts).getHours();
          const ok = push({
            type: 'usage', ts, qtyKg: q, qtyL: round(q / rho, 2), unit: 'kg',
            batchNo: `ME${ymd(ts)}-${pad(1 + ((k + ci) % 6))}`, product: products[(k + ci + d) % products.length],
            operator: hh < 14 ? 'Tổ pha chế ca 1' : 'Tổ pha chế ca 2',
          });
          if (ok) bal -= q;
        }
      }
    });
    return { materials, tanks, tx };
  }

  return { CODES, BASE, blank, generate, mulberry32 };
});
