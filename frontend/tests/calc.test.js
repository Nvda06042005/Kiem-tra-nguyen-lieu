// Kiểm thử module tính toán: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/calc.js');

const PI = Math.PI;
const near = (a, b, tol = 1e-6, msg = '') =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg} expected ${b}, got ${a}`);

test('loại bồn: chỉ giữ mã hợp lệ, tối đa 2 bồn; tên hiển thị', () => {
  assert.deepEqual(C.tankModels({ models: ['6m3', '20m3'] }), ['6m3', '20m3']);
  assert.deepEqual(C.tankModels({ models: ['tote', 'abc', '2m3', 'phuy'] }), ['tote', '2m3']);
  assert.deepEqual(C.tankModels({ models: ['toString', '__proto__', 7] }), []);
  assert.deepEqual(C.tankModels({ models: 'tote' }), []);
  assert.deepEqual(C.tankModels({}), []);
  assert.deepEqual(C.tankModels(null), []);
  assert.equal(C.tankModelText({ models: ['6m3', '20m3'] }), 'Bồn 6 m³ + Bồn 20 m³');
  assert.equal(C.tankModelText({ models: ['phuy'] }), 'Phuy');
  assert.equal(C.tankModelText({}), '');
});

test('diện tích viên phân: rỗng, nửa, đầy', () => {
  near(C.segmentArea(1000, 0), 0);
  near(C.segmentArea(1000, 1000), (PI * 1000 * 1000) / 2);
  near(C.segmentArea(1000, 2000), PI * 1000 * 1000);
});

test('trụ nằm ngang đầu phẳng D2000 × L4000', () => {
  const g = C.geometry({ shape: 'hcyl', D: 2000, L: 4000, heads: 'flat' });
  assert.ok(g.valid);
  near(g.capacityL, (PI * 1000 ** 2 * 4000) / 1e6); // 12 566,37 L
  near(g.volumeAt(1000), g.capacityL / 2);
  // h = R/2 = 500: A = R²·acos(0.5) − 500·√(2·1000·500 − 500²)
  const A = 1000 ** 2 * Math.acos(0.5) - 500 * Math.sqrt(2 * 1000 * 500 - 500 ** 2);
  near(g.volumeAt(500), (A * 4000) / 1e6);
});

test('trụ nằm ngang đầu elip 2:1 và bán cầu', () => {
  const e = C.geometry({ shape: 'hcyl', D: 2000, L: 4000, heads: 'ellip21' });
  const head = (PI * 2000 ** 3) / 24 / 1e6; // 1 đầu elip 2:1 = πD³/24
  near(e.capacityL, (PI * 1000 ** 2 * 4000) / 1e6 + 2 * head); // ≈ 14 660,77 L
  near(e.volumeAt(1000), e.capacityL / 2);

  const h = C.geometry({ shape: 'hcyl', D: 1800, L: 3500, heads: 'hemi' });
  near(h.capacityL, (PI * 900 ** 2 * 3500 + (4 / 3) * PI * 900 ** 3) / 1e6);

  // Đầu elip tự nhập độ sâu z = D/4 phải trùng elip 2:1
  const c = C.geometry({ shape: 'hcyl', D: 2000, L: 4000, heads: 'custom', headZ: 500 });
  near(c.capacityL, e.capacityL);

  // Chỏm cầu ASME F&D: 1 đầu ≈ 0,0809·D³
  const t = C.geometry({ shape: 'hcyl', D: 1000, L: 0.0001, heads: 'tori' });
  near(t.capacityL / 2, (0.0809 * 1000 ** 3) / 1e6, 2e-3);
});

test('tính đối xứng bồn nằm ngang: V(h) + V(D−h) = dung tích', () => {
  for (const heads of ['flat', 'ellip21', 'hemi', 'tori']) {
    const g = C.geometry({ shape: 'hcyl', D: 1500, L: 3000, heads });
    for (const h of [0, 37, 250, 600, 749, 1111, 1500]) near(g.volumeAt(h) + g.volumeAt(1500 - h), g.capacityL, 1e-9, heads);
  }
});

test('trụ đứng đáy phẳng D1000 × H1300', () => {
  const g = C.geometry({ shape: 'vcyl', D: 1000, H: 1300, bottom: 'flat' });
  near(g.capacityL, (PI * 500 ** 2 * 1300) / 1e6); // 1 021,02 L
  near(g.volumeAt(650), g.capacityL / 2);
  assert.equal(g.maxH, 1300);
});

test('trụ đứng đáy côn D1500, thân 2000, côn 800 → ≈ 4 005,53 L', () => {
  const g = C.geometry({ shape: 'vcyl', D: 1500, H: 2000, bottom: 'cone', coneH: 800 });
  near(g.capacityL, 4005.530633, 1e-8);
  assert.equal(g.maxH, 2800);
  // Nửa chiều cao côn → 1/8 thể tích côn
  const cone = (PI * 750 ** 2 * 800) / 3 / 1e6;
  near(g.volumeAt(400), cone / 8);
  near(g.volumeAt(800), cone);
});

test('đáy côn cụt có cửa xả (nón cụt)', () => {
  const g = C.geometry({ shape: 'vcyl', D: 1000, H: 1000, bottom: 'cone', coneH: 300, coneD: 200 });
  const frustum = ((PI * 300) / 3) * (500 ** 2 + 500 * 100 + 100 ** 2) / 1e6; // 97,389 L
  near(g.volumeAt(300), frustum);
  near(g.capacityL, frustum + (PI * 500 ** 2 * 1000) / 1e6);
});

test('trụ đứng đáy elip 2:1 và bán cầu', () => {
  const e = C.geometry({ shape: 'vcyl', D: 1200, H: 1500, bottom: 'ellip21' });
  near(e.capacityL, (PI * 1200 ** 3) / 24 / 1e6 + (PI * 600 ** 2 * 1500) / 1e6); // 1 922,65 L
  near(e.volumeAt(150), (PI * 600 ** 2 * 150 ** 2 * (3 * 300 - 150)) / (3 * 300 ** 2) / 1e6); // 70,686 L

  const h = C.geometry({ shape: 'vcyl', D: 1000, H: 1000, bottom: 'hemi' });
  near(h.capacityL, ((2 / 3) * PI * 500 ** 3 + PI * 500 ** 2 * 1000) / 1e6); // 1 047,20 L
  near(h.volumeAt(250), (PI * 250 ** 2 * (3 * 500 - 250)) / 3 / 1e6); // chỏm cầu 81,81 L
});

test('hộp chữ nhật / IBC', () => {
  const g = C.geometry({ shape: 'rect', L: 1200, W: 1000, H: 1000 });
  near(g.capacityL, 1200);
  near(g.volumeAt(500), 600);
  near(g.heightAt(300), 250);
});

test('barem: nội suy tuyến tính và nội suy ngược', () => {
  const g = C.geometry({ shape: 'table', table: [[0, 0], [100, 50], [200, 150]] });
  assert.ok(g.valid);
  near(g.capacityL, 150);
  near(g.volumeAt(150), 100);
  near(g.heightAt(100), 150);
  near(g.heightAt(500), 200);
  // Dòng đầu không ở 0 mm → tự thêm (0, 0)
  const g2 = C.geometry({ shape: 'table', table: [[50, 10], [100, 30]] });
  near(g2.volumeAt(25), 5);
  // Barem lỗi: thể tích giảm
  const bad = C.geometry({ shape: 'table', table: [[0, 0], [100, 50], [200, 40]] });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length > 0);
});

test('nội suy ngược khớp với thể tích (mọi hình dạng)', () => {
  const shapes = [
    { shape: 'vcyl', D: 1600, H: 2000, bottom: 'cone', coneH: 500 },
    { shape: 'vcyl', D: 1200, H: 1500, bottom: 'ellip21' },
    { shape: 'vcyl', D: 1000, H: 1000, bottom: 'hemi' },
    { shape: 'hcyl', D: 2000, L: 4000, heads: 'ellip21' },
    { shape: 'hcyl', D: 1200, L: 2500, heads: 'flat' },
    { shape: 'rect', L: 1200, W: 1000, H: 1150 },
  ];
  for (const s of shapes) {
    const g = C.geometry(s);
    for (const f of [0.01, 0.1, 0.33, 0.5, 0.77, 0.99]) {
      const h = g.maxH * f;
      near(g.heightAt(g.volumeAt(h)), h, 1e-7, s.shape);
    }
  }
});

test('kích thước sai → không hợp lệ, có thông báo', () => {
  const g = C.geometry({ shape: 'vcyl', D: 0, H: 1000, bottom: 'flat' });
  assert.equal(g.valid, false);
  assert.ok(g.errors[0].includes('D'));
  assert.equal(g.volumeAt(100), 0);
});

test('lập barem', () => {
  const g = C.geometry({ shape: 'vcyl', D: 1000, H: 1300, bottom: 'flat' });
  const rows = C.barem(g, 100);
  assert.equal(rows[0].h, 0);
  assert.equal(rows[rows.length - 1].h, 1300);
  near(rows[rows.length - 1].v, g.capacityL);
  near(rows[3].perMm, (PI * 500 ** 2) / 1e6); // 0,785 L/mm
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].v >= rows[i - 1].v);
});

// ---- Sổ kho ----
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString(); // tháng 12/2026, giờ địa phương
let seq = 0;
const tx = (type, ts, extra) => ({ id: 'x' + ++seq, createdAt: seq, type, ts, ...extra });

test('phát lại sổ kho: tồn đầu, xuất, nạp, chênh lệch đo', () => {
  const list = [
    tx('measure', at(1, 7), { measuredKg: 1000 }),
    tx('usage', at(1, 10), { qtyKg: 100 }),
    tx('refill', at(1, 14), { qtyKg: 500 }),
    tx('measure', at(2, 7), { measuredKg: 1390 }),
    tx('adjust', at(2, 9), { qtyKg: -40 }),
  ].sort(C.txCompare);
  const { rows, balance } = C.replay(list);
  assert.equal(rows[0].opening, true);
  assert.equal(rows[0].variance, 0);
  near(rows[3].variance, -10);
  near(balance, 1350);
  near(C.balanceAt(rows, Date.parse(at(1, 12))), 900);
  near(C.balanceAt(rows, Date.parse(at(1, 6))), 0);
});

test('sổ cân đối theo ngày: tiêu thụ thực tế = đầu + nạp − cuối', () => {
  const keyOf = C.makeKeyFn(0);
  const list = [
    tx('measure', at(1, 7), { measuredKg: 1000 }),
    tx('usage', at(1, 10), { qtyKg: 100 }),
    tx('usage', at(2, 10), { qtyKg: 120 }),
    tx('refill', at(2, 13), { qtyKg: 500 }),
    tx('measure', at(3, 7), { measuredKg: 1270 }), // sổ: 1280 → hao hụt 10
    tx('usage', at(3, 15), { qtyKg: 90 }),
  ].sort(C.txCompare);
  const { rows } = C.replay(list);
  const L = C.dailyLedger(rows, '2026-11-30', '2026-12-04', keyOf);
  assert.equal(L.length, 5);
  near(L[0].close, 0);
  near(L[1].init, 1000);
  near(L[1].consumption, 100);
  near(L[2].open, 900);
  near(L[2].refill, 500);
  near(L[2].consumption, 120);
  near(L[3].loss, 10);
  near(L[3].consumption, 100); // 90 xuất + 10 chưa ghi nhận
  near(L[4].consumption, 0);
  for (const d of L) near(d.open + d.init + d.refill + d.adj - d.close, d.consumption, 1e-9, d.key);
  const S = C.sumLedgers([L, L]);
  near(S[3].consumption, 200);
});

test('tiêu thụ trung bình/ngày & giờ bắt đầu ngày sản xuất', () => {
  const keyOf = C.makeKeyFn(0);
  const list = [tx('measure', at(1, 6), { measuredKg: 2000 })];
  for (let d = 1; d <= 10; d++) list.push(tx('usage', at(d, 10), { qtyKg: 50 }));
  list.sort(C.txCompare);
  const { rows } = C.replay(list);
  const avg = C.averageDaily(rows, keyOf, '2026-12-11', 7);
  near(avg.adu, 50);
  assert.equal(avg.days, 7);
  // Lịch sử ngắn hơn cửa sổ → chia đúng số ngày có dữ liệu (bỏ ngày đầu không trọn)
  const avg2 = C.averageDaily(rows, keyOf, '2026-12-05', 30);
  assert.equal(avg2.fromKey, '2026-12-02');
  near(avg2.adu, 50);
  // Chưa đủ 1 ngày trọn
  assert.equal(C.averageDaily(rows, keyOf, '2026-12-01', 7), null);

  const k6 = C.makeKeyFn(6);
  assert.equal(k6(at(5, 5, 59)), '2026-12-04');
  assert.equal(k6(at(5, 6, 0)), '2026-12-05');
});

test('FIFO lô còn trong bồn', () => {
  const list = [
    tx('refill', at(1, 8), { qtyKg: 100, lot: 'A' }),
    tx('refill', at(2, 8), { qtyKg: 100, lot: 'B' }),
    tx('usage', at(3, 8), { qtyKg: 150 }),
  ].sort(C.txCompare);
  const lots = C.fifoLots(C.replay(list).rows);
  assert.equal(lots.length, 1);
  assert.equal(lots[0].lot, 'B');
  near(lots[0].kg, 50);
});

test('bảng đo bồn: đúng công thức Excel =B3*B7-(3.14*B5*B5*(B6/100)*B7) của xưởng', () => {
  // Ảnh bảng Excel: V 6,65 m³ · đường kính 1,90 m · bán kính 0,95 m · h 0,50 cm · tỉ trọng 1,30 g/cm³ → 8,63
  const s = C.sheetMass(6.65, 1.9, 0.5, 1.3);
  assert.equal(C.SHEET_PI, 3.14);
  assert.equal(s.r, 0.95);
  assert.equal(s.tons, 6.65 * 1.3 - 3.14 * 0.95 * 0.95 * (0.5 / 100) * 1.3);
  assert.equal(s.tons.toFixed(2), '8.63');
  near(s.kg, 8626.579975, 1e-9);
  near(s.paintM3, 6.65 - 3.14 * 0.95 * 0.95 * 0.005, 1e-12);
  // h = 0: đầy bồn → V × tỉ trọng; h tới đáy → 0; sâu hơn đáy → âm (form báo lỗi)
  near(C.sheetMass(6.65, 1.9, 0, 1.3).tons, 8.645, 1e-12);
  near(C.sheetMass(6.65, 1.9, s.maxHcm, 1.3).tons, 0, 1e-9);
  assert.ok(C.sheetMass(6.65, 1.9, s.maxHcm + 1, 1.3).tons < 0);
});

test('đổi thể tích/đường kính bồn từ bảng đo: giữ kiểu đáy, tính lại chiều cao thân cho đúng dung tích', () => {
  const flat = C.fitVcyl({ shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', code: '101' }, 1900, 6650);
  assert.equal(flat.D, 1900);
  assert.equal(flat.code, '101');
  near(C.geometry(flat).capacityL, 6650, 1e-5);
  const cone = C.fitVcyl({ shape: 'vcyl', D: 1200, H: 1500, bottom: 'cone', coneH: 300, coneD: 0 }, 1900, 6650);
  assert.equal(cone.bottom, 'cone');
  near(C.geometry(cone).capacityL, 6650, 1e-5);
  assert.ok(cone.H < flat.H, 'đáy côn chứa một phần thể tích → thân trụ thấp hơn');
  assert.equal(C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, 1900, 0), null);
  assert.equal(C.fitVcyl({ shape: 'vcyl', bottom: 'hemi' }, 1900, 100), null, 'nhỏ hơn cả đáy bán cầu');
});

test('trạng thái bồn theo ngưỡng', () => {
  const geo = C.geometry({ shape: 'rect', L: 1000, W: 1000, H: 1000 }); // 1000 L
  const keyOf = C.makeKeyFn(0);
  const now = Date.parse(at(10, 12));
  const tank = { maxFillPct: 95, lowPct: 20, critPct: 10, deadVolumeL: 0 };
  const opts = { density: 1, leadTimeDays: 3, safetyDays: 2, windowDays: 7, keyOf, now };
  const mk = (kg) => {
    const { rows, balance } = C.replay([tx('measure', at(1, 7), { measuredKg: kg })]);
    return C.tankMetrics(tank, geo, rows, balance, opts);
  };
  assert.equal(mk(500).status, 'ok');
  assert.equal(mk(150).status, 'low');
  assert.equal(mk(50).status, 'critical');
  assert.equal(mk(0).status, 'empty');
  assert.equal(mk(980).status, 'over');
  const m = mk(500);
  near(m.ullageL, 450);
  near(m.heightMm, 500);
  near(m.pct, 50);
  assert.equal(C.tankMetrics(tank, geo, [], 0, opts).status, 'nodata');

  // Dự báo: tiêu thụ 100 kg/ngày, tồn 450 → điểm cần nạp = 100 × (3+2) = 500 → reorder
  const list = [tx('measure', at(1, 7), { measuredKg: 1350 })];
  for (let d = 1; d <= 9; d++) list.push(tx('usage', at(d, 10), { qtyKg: 100 }));
  list.sort(C.txCompare);
  const r = C.replay(list);
  const mm = C.tankMetrics(tank, geo, r.rows, r.balance, opts);
  near(mm.adu, 100);
  near(mm.daysLeft, 4.5);
  near(mm.ropKg, 500);
  assert.equal(mm.status, 'reorder');
});

test('đọc số kiểu Việt Nam / quốc tế & barem dán từ Excel', () => {
  assert.equal(C.parseNumber('1.234,5'), 1234.5);
  assert.equal(C.parseNumber('1,234.5'), 1234.5);
  assert.equal(C.parseNumber('1234,5'), 1234.5);
  assert.equal(C.parseNumber(' 12 '), 12);
  assert.ok(Number.isNaN(C.parseNumber('')));
  const t = C.parseTableText('Chiều cao (mm)\tThể tích (L)\n0\t0\n100\t52,5\n200;110,25\n300 170\nabc');
  assert.deepEqual(t.rows, [[0, 0], [100, 52.5], [200, 110.25], [300, 170]]);
});

test('chia trục đẹp', () => {
  const t = C.niceTicks(0, 937, 5);
  assert.deepEqual(t.ticks, [0, 200, 400, 600, 800, 1000]);
  const n = C.niceTicks(-120, 380, 5);
  assert.equal(n.ticks[0], -200);
});
