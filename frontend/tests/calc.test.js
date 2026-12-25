// Kiểm thử module tính toán: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../js/calc.js');

const PI = Math.PI;
const near = (a, b, tol = 1e-6, msg = '') =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg} expected ${b}, got ${a}`);

test('loại bồn: chỉ giữ mã hợp lệ; tên hiển thị; cỡ tự nhập không có hình sẵn (VD 10m3)', () => {
  assert.deepEqual(C.tankModels({ models: ['6m3', '20m3'] }), ['6m3', '20m3']);
  assert.deepEqual(C.tankModels({ models: ['tote', 'abc', '2m3', 'phuy', '10m3'] }), ['tote', '2m3', 'phuy', '10m3']);
  assert.deepEqual(C.tankModels({ models: ['toString', '__proto__', 7, '0m3', '-5m3', '1e3m3', 'm3', '10m3x', '12345m3', '1.234m3'] }), []);
  assert.deepEqual(C.tankModels({ models: 'tote' }), []);
  assert.deepEqual(C.tankModels({}), []);
  assert.deepEqual(C.tankModels(null), []);
  assert.equal(C.tankModelText({ models: ['6m3', '20m3'] }), '6m3 + 20m3');
  // tên như mã trong cơ sở dữ liệu; thể tích và chiều cao bồn (số của xưởng) để tự điền ở form bồn
  assert.deepEqual(Object.keys(C.TANK_MODELS), ['2m3', '6m3', '7m3', '14m3', '20m3', '35m3', '50m3', '75m3', 'tote', 'phuy', 'jumbo']);
  assert.deepEqual(Object.values(C.TANK_MODELS).map((m) => m.m3), [2.1, 6, 7.2, 14, 20, 35, 50, 75, 1, 0.2, 0], 'Jumbo không có thể tích chuẩn');
  assert.deepEqual(Object.values(C.TANK_MODELS).map((m) => m.h || 0), [1850, 2100, 2500, 4940, 4400, 0, 5800, 0, 0, 0, 0]);
  for (const m of Object.values(C.TANK_MODELS)) assert.ok(fs.existsSync(path.join(__dirname, '../assets/tanks', m.img)), m.img);
  assert.equal(C.tankModelText({ models: ['tote'] }), 'Tote');
  assert.equal(C.tankModelText({ models: ['phuy'] }), 'Phuy');
  assert.equal(C.tankModelText({ models: ['jumbo'] }), 'Jumbo');
  assert.equal(C.tankModelText({}), '');
  assert.deepEqual(C.modelInfo('10m3'), { label: '10m3', m3: 10, custom: true });
  assert.equal(C.tankModelText({ models: ['2.5m3'] }), '2,5m3');
  assert.equal(C.modelInfo('6m3'), C.TANK_MODELS['6m3']);
  assert.deepEqual([null, undefined, '', 'hasOwnProperty'].map(C.modelInfo), [null, null, null, null]);
  assert.deepEqual([10, 9.87, 7, 2.5, 0.25, 0, -3, NaN, 123456].map(C.sizeModel), ['10m3', '9.9m3', '7m3', '2.5m3', '0.25m3', '', '', '', '']);
  assert.deepEqual([2.1, 2, 7.2, 1, 0.2].map(C.sizeModel), ['2m3', '2m3', '7m3', '1m3', '0.2m3'], 'bồn 2,1 m³ là loại 2m3, 7,2 m³ là loại 7m3; tote, phuy không tự nhận theo thể tích');
});

test('sửa thể tích bồn: số tròn khác cỡ là đổi cỡ (7m3 → 10m3); số lẻ gần đúng cỡ là số đo thật của chính bồn đó', () => {
  const cases = [
    ['7m3', 10, '10m3'], ['7m3', 14, '14m3'], ['7m3', 6, '6m3'], ['10m3', 12, '12m3'], ['10m3', 7, '7m3'], // trùng cỡ có sẵn thì về loại có sẵn
    ['6m3', 6.65, '6m3'], ['2m3', 2.1, '2m3'], ['2m3', 1.696, '1.7m3'], ['2m3', 2.5, '2.5m3'], ['10m3', 10.4, '10m3'], ['20m3', 18.3, '20m3'],
    ['50m3', 48.5, '50m3'], ['50m3', 75, '75m3'], ['20m3', 35, '35m3'], ['50m3', 40, '40m3'],
    ['6m3', 6, '6m3'], ['2.5m3', 2.5, '2.5m3'], ['2.5m3', 2.4, '2.5m3'], ['2.5m3', 3, '3m3'],
    ['tote', 1.2, 'tote'], ['tote', 2, 'tote'], ['phuy', 0.22, 'phuy'],
    ['2m3', 2, '2m3'], ['7m3', 7, '7m3'], ['7m3', 7.2, '7m3'], ['10m3', 7.2, '7m3'], ['', 2.1, '2m3'], ['', 7.2, '7m3'], ['2.1m3', 2.1, '2.1m3'],
    ['', 10, '10m3'], ['', 6, '6m3'], ['abc', 2.5, '2.5m3'], ['', 0, ''], ['', NaN, ''], ['7m3', NaN, '7m3'], ['7m3', 0, '7m3'],
  ];
  for (const [key, V, want] of cases) assert.equal(C.modelForVolume(key, V), want, `${key || '(chưa chọn)'} → ${V} m³`);
});

test('cỡ hình bồn theo thể tích: bồn to hơn vẽ to hơn thấy rõ, cỡ tự gõ nằm giữa hai cỡ có sẵn', () => {
  // Jumbo không có thể tích chuẩn: hình vẽ cỡ như tote (pic = 1 m³)
  assert.equal(C.TANK_MODELS.jumbo.pic, C.TANK_MODELS.tote.m3);
  const sizes = Object.values(C.TANK_MODELS).filter((m) => m.m3 > 0).map((m) => m.m3).sort((a, b) => a - b);
  for (let i = 1; i < sizes.length; i++) {
    assert.ok(C.pictureRatio(sizes[i]) >= C.pictureRatio(sizes[i - 1]) + 0.039, `${sizes[i]} m³ phải cao hơn ${sizes[i - 1]} m³`);
  }
  assert.ok(C.pictureRatio(7.2) / C.pictureRatio(6) > 1.1 && C.pictureRatio(6) / C.pictureRatio(2.1) > 1.25);
  for (const [a, v, b] of [[1, 1.696, 2.1], [7.2, 10, 14], [20, 25, 35], [50, 60, 75]]) {
    assert.ok(C.pictureRatio(a) < C.pictureRatio(v) && C.pictureRatio(v) < C.pictureRatio(b), `${v} m³`);
  }
  assert.deepEqual([75, 120, 9999].map(C.pictureRatio), [1, 1, 1]);
  for (const v of [0, -1, 0.05, NaN, null, undefined]) assert.equal(C.pictureRatio(v), C.pictureRatio(0.2));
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

test('bảng hiệu chuẩn: nội suy tuyến tính và nội suy ngược', () => {
  const g = C.geometry({ shape: 'table', table: [[0, 0], [100, 50], [200, 150]] });
  assert.ok(g.valid);
  near(g.capacityL, 150);
  near(g.volumeAt(150), 100);
  near(g.heightAt(100), 150);
  near(g.heightAt(500), 200);
  // Dòng đầu không ở 0 mm → tự thêm (0, 0)
  const g2 = C.geometry({ shape: 'table', table: [[50, 10], [100, 30]] });
  near(g2.volumeAt(25), 5);
  // Bảng lỗi: thể tích giảm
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

// ---- Sổ kho ----
const at = (d, h, m = 0) => new Date(C.vnMs(2026, 12, d, h, m)).toISOString(); // tháng 12/2026, giờ Việt Nam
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

test('bảng đo bồn: phần còn lại = chiều cao bồn − h; khối lượng = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng (xưởng chốt 22/12/2026)', () => {
  assert.equal(C.SHEET_PI, 3.14);
  // Ví dụ của xưởng: bồn cao 2,1 m, từ trên đo xuống tới mặt chất lỏng 180 cm → phần trống 180 cm, còn lại 30 cm
  const s = C.sheetMass(2.1, 1.274, 180, 1, 2.1);
  assert.equal(s.ok, true);
  assert.equal(s.r, 0.637);
  near(s.leftCm, 30, 1e-9);
  assert.equal(s.tons, 3.14 * 0.637 * 0.637 * (s.leftCm / 100) * 1);
  near(s.kg, 382.234, 0.0005);
  near(s.paintM3, 3.14 * 0.637 * 0.637 * 0.3, 1e-12);
  near(s.area, 3.14 * 0.637 * 0.637, 1e-15);
  near(s.pct, (s.paintM3 / 2.1) * 100, 1e-12);
  // Thể tích bồn không đổi khối lượng, chỉ đổi %
  assert.equal(C.sheetMass(5, 1.274, 180, 1, 2.1).tons, s.tons);
  near(C.sheetMass(5, 1.274, 180, 1, 2.1).pct, (s.paintM3 / 5) * 100, 1e-12);
  // Bồn 2,1 m³ (đường kính 1,274 m, cao 1,85 m): đo 100 cm → còn 85 cm; tỉ trọng nhân thẳng
  const at = (h, d = 1) => C.sheetMass(2.1, 1.274, h, d, 1.85);
  near(at(100).kg, 1082.997, 0.0005);
  near(at(100, 1.3).tons, at(100).tons * 1.3, 1e-12);
  near(at(160).kg, 318.529, 0.0005);
  near(at(180).kg, 63.706, 0.0005);
  near(at(0).paintM3, 3.14 * 0.637 * 0.637 * 1.85, 1e-12, 'đầy tới miệng bồn: 2,357 m³, hơn thể tích 2,1 m³');
  assert.ok(at(0).pct > 112);
  // Giảm đều theo h, về 0 ở đáy bồn; tới hoặc sâu hơn đáy bồn (số đo không giới hạn) là 0, không bao giờ âm
  let last = Infinity;
  for (let h = 0; h <= 400; h += 0.5) { const x = at(h); assert.ok(x.tons >= 0 && x.tons <= last + 1e-12, `h ${h}`); last = x.tons; }
  for (const h of [185, 185.0000001, 190, 500, 1e6]) assert.deepEqual([at(h).tons, at(h).kg, at(h).paintM3, at(h).leftCm, at(h).empty], [0, 0, 0, 0, true], `h ${h}`);
  assert.ok(at(184.99).tons > 0);
  near(at(184.99).leftCm, 0.01, 1e-9);
  // Chưa có chiều cao bồn hoặc đường kính, số đo âm: chưa tính được
  for (const x of [C.sheetMass(2.1, 1.274, 100, 1), C.sheetMass(2.1, 1.274, 100, 1, 0), C.sheetMass(2.1, 0, 100, 1, 1.85), C.sheetMass(2.1, 1.274, -1, 1, 1.85)]) {
    assert.deepEqual([x.ok, x.tons, x.leftCm], [false, 0, 0]);
  }
});

/** Bồn trụ đứng loại key, đường kính D (mm, 0 = chưa nhập); o: trường khác (VD refHeightMm). */
const kindTank = (key, D = 0, o = {}) => ({ ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, D, C.modelInfo(key).m3 * 1000), models: [key], ...o });

test('phiếu đo tính theo số đang lưu ở bồn: sửa đường kính / chiều cao thì phiếu Đo mức bằng bảng của bồn đó tính lại (xưởng chốt 23/12/2026)', () => {
  const t104 = { ...kindTank('2m3', 1274, { refHeightMm: 1850 }), id: 't104', code: '104' };
  assert.deepEqual(C.sheetDims(t104), { D: 1.274, H: 1.85 });
  assert.deepEqual(C.sheetDims({ ...t104, noD: true }), { D: 0, H: 1.85 }, 'chưa có đường kính');
  assert.deepEqual(C.sheetDims(kindTank('35m3')), { D: 0, H: 0 }, '35m3 chưa nhập gì');
  assert.deepEqual(C.sheetDims({ ...kindTank('2m3', 1274.44), refHeightMm: 1850.4 }), { D: 1.2744, H: 1.85 }, 'làm tròn như ô của bảng đo');
  assert.deepEqual(C.sheetDims({ shape: 'rect', L: 1000, W: 1000, H: 1000 }), { D: 0, H: 0 }, 'bồn hộp không dùng bảng đo');

  // Phiếu ghi lúc bồn 104 cao 1,85 m: đo 100 cm, tỉ trọng 1 → 1.082,997 kg
  const s = C.sheetMass(2.1, 1.274, 100, 1, 1.85);
  const slip = (id, o = {}) => ({
    id, tankId: 't104', type: 'measure', ts: '2026-12-22T01:00:00.000Z', density: 1,
    measuredKg: Math.round(s.tons * 1e6) / 1000, volumeL: Math.round(s.paintM3 * 1e6) / 1000, heightMm: Math.round(s.leftCm * 1e4) / 1000,
    input: { mode: 'sheet', V: 2.1, D: 1.274, H: 1.85, hCm: 100, density: 1 }, ...o,
  });
  const x1 = slip('x1');
  assert.equal(x1.measuredKg, 1082.997);
  assert.equal(C.sheetRedo(x1, { D: 1.274, H: 1.85 }), null, 'đã đúng số');
  const r = C.sheetRedo(x1, { D: 1.274, H: 1.9 });
  assert.deepEqual([r.id, r.tankId, r.ts, r.measuredKg, r.volumeL, r.heightMm, r.input],
    ['x1', 't104', x1.ts, 1146.703, 1146.703, 900, { mode: 'sheet', V: 2.1, D: 1.274, H: 1.9, hCm: 100, density: 1 }]);
  assert.equal(x1.measuredKg, 1082.997, 'phiếu cũ không bị sửa tại chỗ');
  // Tỉ trọng của phiếu nhân thẳng (phiếu thiếu tỉ trọng ở cột thì lấy trong input, không có thì 1); tới / quá đáy bồn → 0
  near(C.sheetRedo(slip('x3', { density: 1.2 }), { D: 1.3, H: 1.85 }).measuredKg, 3.14 * 0.65 * 0.65 * 0.85 * 1.2 * 1000, 1e-9);
  near(C.sheetRedo(slip('x4', { density: null, input: { ...x1.input, density: 0.8 } }), { D: 1.3, H: 1.85 }).measuredKg, 3.14 * 0.65 * 0.65 * 0.85 * 0.8 * 1000, 1e-9);
  const deep = C.sheetRedo(slip('x2', { input: { ...x1.input, hCm: 200 } }), { D: 1.274, H: 1.9 });
  assert.deepEqual([deep.measuredKg, deep.volumeL, deep.heightMm], [0, 0, 0]);
  // Chưa đủ số, phiếu kiểu khác, phiếu cũ đo cả hai bồn: không tính
  assert.equal(C.sheetRedo(x1, { D: 1.274, H: 0 }), null);
  assert.equal(C.sheetRedo(x1, { D: 0, H: 1.9 }), null);
  assert.equal(C.sheetRedo({ ...x1, input: { mode: 'kg', kg: 50 } }, { D: 1.274, H: 1.9 }), null);
  assert.equal(C.sheetRedo({ ...x1, input: { ...x1.input, parts: [] } }, { D: 1.274, H: 1.9 }), null);
  assert.equal(C.sheetRedo({ ...x1, input: { ...x1.input, hCm: undefined } }, { D: 1.274, H: 1.9 }), null);

  // sheetRecalc: chỉ khi đường kính / chiều cao của bồn đổi và đủ cả hai số; phiếu nạp, phiếu của bồn khác giữ nguyên
  const x2 = slip('x2', { input: { ...x1.input, hCm: 200 } });
  const list = [x1, x2, { id: 'r1', tankId: 't104', type: 'refill', qtyKg: 500 }, slip('o1', { tankId: 't105' })];
  assert.deepEqual(C.sheetRecalc(t104, { ...t104, alert: { on: true, kg: 90 } }, list), [], 'sửa mục khác: không tính lại');
  assert.deepEqual(C.sheetRecalc(t104, { ...t104, refHeightMm: 1900 }, list).map((x) => [x.id, x.measuredKg, x.input.H]), [['x1', 1146.703, 1.9], ['x2', 0, 1.9]]);
  assert.deepEqual(C.sheetRecalc(t104, { ...C.resizeTank(t104, 1300, 2100), refHeightMm: 1850 }, list).map((x) => [x.id, x.input.D]), [['x1', 1.3], ['x2', 1.3]]);
  assert.deepEqual(C.sheetRecalc(t104, { ...t104, noD: true }, list), [], 'xóa đường kính: chưa đủ số thì giữ nguyên');
  assert.deepEqual(C.sheetRecalc(null, t104, list), [], 'bồn mới');
  assert.deepEqual(C.sheetRecalc(t104, { ...t104, id: 't999', refHeightMm: 1900 }, list), [], 'khác mã');
  assert.equal(list[0].measuredKg, 1082.997, 'danh sách phiếu không bị sửa tại chỗ');

  // Mã gồm nhiều bồn: chỉ bồn đổi số (117 bồn số 2: Ø 2,4 → 2,5 m); phiếu ghi part, phiếu không ghi part là của bồn basePart
  const t117 = { ...kindTank('6m3'), id: 't117', code: '117', models: ['6m3', '20m3'], basePart: 1,
    parts: [{ n: 1, capL: 6000, D: 1900, H: 2100 }, { n: 2, capL: 20000, D: 2400, H: 4400 }] };
  const on117 = (id, part, o = {}) => slip(id, { tankId: 't117', ...(part ? { part } : {}), input: { mode: 'sheet', V: 20, D: 2.4, H: 4.4, hCm: 100, density: 1, ...o } });
  const list117 = [on117('p2', 2), on117('p1', 1, { V: 6, D: 1.9, H: 2.1 }), on117('p0', 0, { V: 6, D: 1.9, H: 2.1 })];
  const wider = { ...t117, parts: [t117.parts[0], { ...t117.parts[1], D: 2500 }] };
  assert.deepEqual(C.sheetRecalc(t117, wider, list117).map((x) => [x.id, x.part, x.measuredKg, x.input.D]), [['p2', 2, 16681.25, 2.5]]);
  const taller1 = { ...t117, parts: [{ ...t117.parts[0], H: 2200 }, t117.parts[1]] };
  assert.deepEqual(C.sheetRecalc(t117, taller1, list117).map((x) => [x.id, x.input.H]), [['p1', 2.2], ['p0', 2.2]], 'phiếu không ghi part: của bồn số 1');
});

test('chiều cao bồn: số đã khai báo, chưa có thì theo loại bồn; bảng đo giữ đúng công thức Excel, đo tới đáy bồn là 0 kg', () => {
  assert.deepEqual(['2m3', '6m3', '7m3', '14m3', '20m3', '50m3', '35m3', '75m3', 'tote', 'phuy', '10m3'].map((k) => C.tankHeight(kindTank(k))),
    [1850, 2100, 2500, 4940, 4400, 5800, 0, 0, 0, 0, 0]);
  assert.equal(C.tankHeight(kindTank('2m3', 0, { refHeightMm: 1900 })), 1900, 'số khai báo của riêng bồn');
  assert.equal(C.tankHeight(kindTank('10m3', 0, { refHeightMm: 2650 })), 2650);
  for (const t of [null, {}, { shape: 'hcyl', models: ['2m3'], refHeightMm: 900 }, { shape: 'vcyl' }, { shape: 'vcyl', refHeightMm: -5 }]) assert.equal(C.tankHeight(t), 0);

  // Đường kính người dùng nhập: khối lượng theo phần còn lại; bằng hoặc sâu hơn chiều cao bồn là bồn hết
  for (const [key, D] of [['2m3', 1200], ['6m3', 1900], ['7m3', 1900], ['14m3', 1900], ['20m3', 2400], ['50m3', 3300]]) {
    const m3 = C.modelInfo(key).m3, H = C.tankHeight(kindTank(key, D)) / 1000, r = D / 2000;
    for (const h of [0, 0.5, 100, H * 100 - 1]) near(C.sheetMass(m3, D / 1000, h, 1.3, H).tons, 3.14 * r * r * ((H * 100 - h) / 100) * 1.3, 1e-12, `${key} h ${h}`);
    for (const h of [H * 100, H * 100 + 0.4, H * 100 + 50]) {
      const end = C.sheetMass(m3, D / 1000, h, 1.3, H);
      assert.deepEqual([end.tons, end.kg, end.paintM3, end.empty], [0, 0, 0, true], `${key} h ${h}`);
    }
  }
  // Bồn 2,1 m³ cao 1,85 m đường kính 1,274 m (bồn 104 đo 180 cm): còn 5 cm
  near(C.sheetMass(2.1, 1.274, 180, 1, 1.85).kg, 3.14 * 0.637 * 0.637 * 0.05 * 1000, 1e-9);
});

test('bồn 2,1 m³ (đường kính 1,274 m, cao 1,85 m của xưởng): mức tính từ đáy như bảng đo — đo trống h thì mức đúng 185 − h', () => {
  assert.equal(C.TANK_MODELS['2m3'].d, 1274, 'đường kính xưởng cho loại 2m3 (22/12/2026)');
  assert.deepEqual(Object.values(C.TANK_MODELS).filter((x) => x.d).map((x) => x.label), ['2m3'], 'loại khác chưa có đường kính');
  const t = { ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 1274, 2100), models: ['2m3'], refHeightMm: 1850 };
  const g = C.geometry(t);
  const perMm = (3.14 * 637 * 637) / 1e6; // lít mỗi mm chiều cao
  assert.deepEqual([t.noD, g.maxH, g.parts.bottom, g.parts.bottomH], [undefined, 1850, 'flat', 0]);
  near(g.parts.H, 1850, 1e-9);
  near(g.capacityL, 2100, 1e-5, 'dung tích (để tính %) vẫn theo thể tích');
  near(g.fullL, perMm * 1850, 1e-9, 'đầy tới miệng bồn');
  assert.equal(Math.round(g.fullL), 2357);
  for (const h of [0, 0.5, 100, 150, 154.7, 160, 170, 180, 184.9]) {
    const v = C.sheetMass(2.1, 1.274, h, 1, 1.85).paintM3 * 1000;
    near(g.heightAt(v), 1850 - h * 10, 1e-6, `đo ${h} cm`);
    near(g.volumeAt(1850 - h * 10), v, 1e-6, `đo ${h} cm`);
  }
  near(g.heightAt(g.capacityL), g.capacityL / perMm, 1e-9, '2,1 m³ đầy tới 164,82 cm');
  assert.equal((g.heightAt(g.capacityL) / 10).toFixed(2), '164.82');
  assert.deepEqual([g.heightAt(0), g.heightAt(-3), g.heightAt(1e9), g.volumeAt(0), g.volumeAt(-3), g.volumeAt(5000)], [0, 0, 1850, 0, 0, g.fullL]);
  let lv = 0;
  for (let x = 0; x <= 1850; x += 5) { const v = g.volumeAt(x); assert.ok(v >= lv - 1e-9); lv = v; near(g.heightAt(v), x, 1e-6, `mức ${x}`); }
});

test('đường kính chưa nhập: không có số nào được tính ra hay điền thay; chỉ có khi người dùng nhập', () => {
  // Biết cả thể tích và chiều cao (bồn 2m3: 2,1 m³ cao 1,85 m) thì vẫn là chưa có đường kính
  for (const key of ['2m3', '6m3', '7m3', '14m3', '20m3', '50m3', 'tote']) assert.equal(kindTank(key).noD, true, key);
  assert.ok(!Object.keys(C).some((k) => /diameter/i.test(k)), 'không có hàm tính đường kính');
  // Mã gồm nhiều bồn: đường kính của từng bồn chỉ có khi đã nhập; số tạm của mã (noD) không thành đường kính của bồn nào
  const two = { id: 't117', code: '117', ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 0, 6650), models: ['6m3', '20m3'] };
  assert.deepEqual(C.tankParts(two).map((p) => [p.capL, p.D]), [[6650, null], [null, null]]);
  assert.deepEqual(C.tankUnits(two).map((u) => [u.capL, u.noD]), [[6650, true], [20000, true]]);
  // Thêm bồn vào mã 101 chưa có đường kính, rồi nhập đường kính cho bồn vừa thêm: bồn kia vẫn chưa có
  let t = C.addUnit({ id: 't101', code: '101', ...kindTank('2m3', 0, { refHeightMm: 1850 }) }, kindTank('tote'), 2);
  assert.deepEqual(t.parts.map((p) => 'D' in p), [false, false]);
  t = C.withUnit(t, C.resizeTank(C.tankUnits(t)[1], 1100, 1000));
  assert.deepEqual(C.tankUnits(t).map((u) => (u.noD ? null : u.D)), [null, 1100]);
});

test('chiều cao mức theo chiều cao bồn thật: vừa đo trống bao nhiêu thì mức đúng bằng phần còn lại; dung tích không đổi', () => {
  for (const [key, D] of [['2m3', 1200], ['2m3', 1274], ['7m3', 1900], ['50m3', 3300], ['2m3', 0], ['20m3', 0]]) { // 0: chưa nhập đường kính
    const t = kindTank(key, D), g = C.geometry(t), H = C.tankHeight(t), V = g.capacityL / 1000;
    assert.equal(g.maxH, H);
    near(g.capacityL, C.modelInfo(key).m3 * 1000, 1e-5, 'dung tích vẫn theo thể tích đã khai báo');
    near(g.calcH, C.geometry({ ...t, models: [] }).maxH, 1e-12);
    near(g.fullL, D ? (3.14 * (D / 2) ** 2 * H) / 1e6 : g.capacityL, 1e-6, 'đầy tới miệng bồn: trụ thẳng cao đúng chiều cao bồn');
    if (D) for (const h of [10, 60, 100]) near(g.heightAt(C.sheetMass(V, D / 1000, h, 1, H / 1000).paintM3 * 1000), H - h * 10, 1e-9, `${key} D ${D} đo ${h} cm`);
    else for (const f of [0.1, 0.5, 0.75]) near(g.heightAt(g.capacityL * f), H * f, 1e-9, `${key} chưa có đường kính: đầy ${f} thể tích là ${f} chiều cao`);
    assert.deepEqual([g.heightAt(0), g.heightAt(-5), g.heightAt(1e9), g.volumeAt(0), g.volumeAt(H * 2)], [0, 0, H, 0, g.fullL]);
    near(g.volumeAt(H), g.fullL, 1e-9);
    near(g.heightAt(g.fullL), H, 1e-9);
    let last = 0;
    for (let v = 0; v <= g.capacityL; v += g.capacityL / 40) { assert.ok(g.heightAt(v) >= last); last = g.heightAt(v); }
  }
  // Chưa biết cả đường kính lẫn chiều cao thì chưa có chiều cao mức; biết một trong hai là có
  assert.deepEqual([kindTank('2m3'), kindTank('2m3', 1200), kindTank('75m3'), kindTank('75m3', 3900), kindTank('75m3', 0, { refHeightMm: 7000 }), { shape: 'hcyl' }].map(C.heightKnown), [true, true, false, true, true, true]);
  near(C.geometry(kindTank('75m3', 0, { refHeightMm: 7000 })).heightAt(37500), 3500, 0.01);
  // Bồn đáy côn từ trước: vẫn theo hình học của nó
  const cone = { shape: 'vcyl', D: 1500, H: 2000, bottom: 'cone', coneH: 800, refHeightMm: 2900 };
  assert.equal(C.geometry(cone).maxH, 2800);
});

test('mã gồm nhiều bồn: mỗi bồn một chiều cao, chỉ lưu khi khác số theo loại bồn; thêm / xóa bồn giữ đúng chiều cao từng bồn', () => {
  const base = { id: 't101', code: '101', ...kindTank('2m3', 1200, { refHeightMm: 1850 }) };
  let t = C.addUnit(base, kindTank('10m3', 0, { refHeightMm: 2650 }), 2);
  assert.equal(t.refHeightMm, 0, 'chiều cao nằm ở từng bồn');
  assert.deepEqual(t.parts.map((p) => p.H), [1850, 2650]);
  assert.deepEqual(C.tankUnits(t).map(C.tankHeight), [1850, 2650]);
  t = C.withUnit(t, { ...C.tankUnits(t)[1], refHeightMm: 2700 });
  assert.deepEqual(C.tankUnits(t).map(C.tankHeight), [1850, 2700]);
  const left = C.removeUnit(t, 1);
  assert.deepEqual([left.refHeightMm, C.tankHeight(left), 'H' in left && left.H > 0], [2700, 2700, true]);
  // 117 chưa lưu riêng từng bồn: theo loại bồn, sửa mục khác thì không tự ghi thêm chiều cao
  const two = { id: 't117', code: '117', shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', models: ['6m3', '20m3'] };
  assert.deepEqual(C.tankUnits(two).map(C.tankHeight), [2100, 4400]);
  const off = C.withUnit(two, { ...C.tankUnits(two)[0], active: false });
  assert.deepEqual(off.parts, [{ n: 1, off: true }, { n: 2 }]);
  // Đổi loại bồn: chiều cao đi theo loại mới khi không khai báo riêng
  assert.deepEqual(C.tankUnits(C.withUnit(two, { ...C.resizeTank(C.tankUnits(two)[0], 0, 14000), models: ['14m3'] })).map(C.tankHeight), [4940, 4400]);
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

test('trạng thái bồn theo ngưỡng cảnh báo (nút gạt): dưới ngưỡng kg/tấn, gần hết khi còn 5%', () => {
  const geo = C.geometry({ shape: 'rect', L: 1000, W: 1000, H: 1000 }); // 1000 L
  const keyOf = C.makeKeyFn(0);
  const now = Date.parse(at(10, 12));
  const opts = { density: 1, keyOf, now };
  const mk = (kg, alert) => {
    const { rows, balance } = C.replay([tx('measure', at(1, 7), { measuredKg: kg })]);
    return C.tankMetrics({ maxFillPct: 95, lowPct: 20, critPct: 10, deadVolumeL: 0, alert }, geo, rows, balance, opts);
  };
  // Chưa bật cảnh báo: mức thấp không báo (ngưỡng % cũ không còn dùng); hết bồn / vượt mức nạp vẫn báo
  assert.equal(mk(500).status, 'ok');
  assert.equal(mk(150).status, 'ok');
  assert.equal(mk(30).status, 'ok');
  assert.equal(mk(0).status, 'empty');
  assert.equal(mk(980).status, 'over');
  assert.equal(mk(30, { on: false, kg: 200 }).status, 'ok', 'gạt tắt → không báo');
  // Bật: dưới ngưỡng kg (đặt theo tấn cũng lưu ra kg) và gần hết khi còn ≤ 5% thể tích
  const on = { on: true, kg: 200, unit: 't' };
  assert.equal(mk(500, on).status, 'ok');
  assert.equal(mk(200, on).status, 'low');
  assert.equal(mk(150, on).status, 'low');
  assert.equal(mk(50, on).status, 'critical');
  assert.equal(mk(50.5, on).status, 'low');
  assert.equal(mk(0, on).status, 'empty');
  assert.equal(mk(40, { on: true }).status, 'critical', 'không đặt kg: chỉ báo gần hết 5%');
  assert.equal(mk(150, { on: true }).status, 'ok');
  assert.deepEqual(mk(150, on).alert, { on: true, kg: 200, unit: 't', nearPct: 5 });
  assert.equal(mk(150).alert, null);
  assert.equal(C.STATUS.low.label, 'Dưới ngưỡng');
  assert.equal(C.STATUS.critical.label, 'Gần hết');
  assert.ok(!C.STATUS.reorder, 'không còn trạng thái "Cần nạp sớm" (theo nguyên liệu)');
  const m = mk(500);
  near(m.ullageL, 450);
  near(m.heightMm, 500);
  near(m.pct, 50);
  assert.ok(!('daysLeft' in m) && !('adu' in m) && !('ropKg' in m), 'không còn dự báo theo trung bình tiêu thụ');
  assert.equal(C.tankMetrics({ maxFillPct: 95 }, geo, [], 0, opts).status, 'nodata');
});

test('bồn không dùng (đã tắt): trạng thái "Không dùng" thay mọi trạng thái khác, không phải bồn cần chú ý, số tồn giữ nguyên', () => {
  // Mặc định là đang dùng; chỉ active = false mới là không dùng
  for (const t of [{}, { active: true }, { active: undefined }, { active: null }, { active: 0 }, null, undefined]) assert.equal(C.tankActive(t), true);
  assert.equal(C.tankActive({ active: false }), false);

  const geo = C.geometry({ shape: 'rect', L: 1000, W: 1000, H: 1000 }); // 1000 L
  const opts = { density: 1, keyOf: C.makeKeyFn(0), now: Date.parse(at(10, 12)) };
  const mk = (kg, active) => {
    const { rows, balance } = kg == null ? { rows: [], balance: 0 } : C.replay([tx('measure', at(1, 7), { measuredKg: kg })]);
    return C.tankMetrics({ maxFillPct: 95, alert: { on: true, kg: 200, unit: 'kg' }, ...(active === undefined ? {} : { active }) }, geo, rows, balance, opts);
  };
  for (const [kg, status] of [[500, 'ok'], [150, 'low'], [40, 'critical'], [0, 'empty'], [980, 'over'], [null, 'nodata']]) {
    const on = mk(kg), off = mk(kg, false);
    assert.equal(on.status, status, `đang dùng, ${kg} kg`);
    assert.equal(on.active, true);
    assert.equal(off.status, 'off', `không dùng, ${kg} kg`);
    assert.equal(off.active, false);
    // Tắt bồn không đổi số liệu: tồn, mức, dung tích như cũ; ngưỡng đã đặt vẫn giữ cho lần dùng lại
    for (const k of ['hasData', 'balanceKg', 'volL', 'pct', 'heightMm', 'capL', 'ullageKg']) assert.equal(off[k], on[k], `${k}, ${kg} kg`);
    assert.deepEqual(off.alert, on.alert);
  }
  assert.equal(C.STATUS.off.label, 'Không dùng');
  assert.ok(!C.ATTENTION.includes('off'), 'không đếm vào số bồn cần chú ý');
  assert.ok(Object.entries(C.STATUS).every(([k, s]) => k === 'off' || s.rank > C.STATUS.off.rank), 'xếp sau mọi trạng thái khác');
});

test('mã gồm 2 bồn: thành hai bồn riêng; thể tích theo loại bồn cho tới khi nhập; kích thước chung đang lưu là của bồn gần nhất', () => {
  const tank = (m3, models = ['6m3', '20m3'], D = 1900) => ({ ...C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000), id: 't117', code: '117', models });
  const brief = (t) => C.tankUnits(t).map((u) => [u.id, u.partName, u.capL, u.noD ? null : u.D]);
  // Mã một bồn (hoặc chưa chọn hình): chính nó
  for (const t of [{ id: 'a' }, { id: 'a', models: ['6m3'] }, { id: 'a', models: ['6m3', 'abc'] }]) {
    assert.equal(C.tankUnits(t)[0], t);
    assert.equal(C.tankUnits(t).length, 1);
    assert.deepEqual(C.tankParts(t), []);
    assert.equal(C.heightKnown(t), true);
    assert.equal(C.txSplitter(t), null);
  }
  // 6,65 m³ là bồn 6m3; 18 m³ là bồn 20m3; bồn còn lại theo loại bồn, chưa có đường kính
  assert.deepEqual(brief(tank(6.65)), [['t117~1', '6m3', 6650, 1900], ['t117~2', '20m3', 20000, null]]);
  assert.deepEqual(brief(tank(18)), [['t117~1', '6m3', 6000, null], ['t117~2', '20m3', 18000, 1900]]);
  // Tổng hai bồn (26 m³) hoặc kích thước mặc định (1,7 m³): không phải của riêng bồn nào
  for (const m3 of [26, 1.696, 12]) assert.deepEqual(brief(tank(m3)), [['t117~1', '6m3', 6000, null], ['t117~2', '20m3', 20000, null]], `${m3} m³`);

  const [one, two] = C.tankUnits({ ...tank(6.65), group: 'solid', maxFillPct: 90, kind: 'powder', basePart: 1 });
  assert.deepEqual([one.codeId, one.part, one.code, one.group, one.maxFillPct, one.models], ['t117', 1, '117', 'solid', 90, ['6m3']]);
  assert.ok(!('parts' in one) && !('basePart' in one) && !('alert' in one) && !('active' in one) && !('noD' in one));
  near(C.geometry(one).capacityL, 6650, 0.05);
  near(C.geometry(two).capacityL, 20000, 0.05);
  assert.deepEqual([one, two].map((u) => [C.heightKnown(u), C.tankHeight(u), !!u.noD]), [[true, 2100, false], [true, 4400, true]], 'chưa có đường kính vẫn tính được mức nhờ chiều cao của loại bồn');
  // Tên hiển thị; hai bồn cùng loại thì kèm số thứ tự
  assert.deepEqual([C.tankLabel(one), C.tankRef(one), C.tankRef({ code: '101' }), C.tankRef(null)], ['6m3', '117 (6m3)', '101', '']);
  assert.equal(C.tankLabel({ code: '208', partName: '2m3' }), 'P5 · 2m3');
  assert.deepEqual(C.tankUnits({ id: 't1', code: '1', shape: 'vcyl', models: ['tote', 'tote'] }).map((u) => u.partName), ['Tote số 1', 'Tote số 2']);
  assert.deepEqual(C.tankUnits({ id: 't1', code: '1', shape: 'vcyl', models: ['tote', 'phuy'] }).map(C.tankKind), ['tote', 'drum'], 'loại theo hình của từng bồn');
  // Kiểu đáy không hợp thể tích nhỏ → vẫn có dung tích đúng
  near(C.geometry(C.tankUnits({ id: 't1', code: '1', shape: 'vcyl', D: 1200, H: 1500, bottom: 'cone', coneH: 9000, models: ['tote', 'phuy'] })[1]).capacityL, 200, 0.05);
  // id của từng bồn
  assert.deepEqual([C.parseUnitId('t117~2'), C.parseUnitId('t117'), C.parseUnitId(''), C.parseUnitId('t117~13'), C.parseUnitId('t117~x')],
    [['t117', 2], ['t117', 0], ['', 0], ['t117', 13], ['t117~x', 0]]);
});

test('mã gồm 2 bồn: sửa một bồn không đụng bồn kia; chỉ lưu phần đã đổi; mức, % và cảnh báo tính riêng từng bồn', () => {
  const base = { id: 't117', code: '117', shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', models: ['6m3', '20m3'], maxFillPct: 95 };
  const units = (t) => C.tankUnits(t);
  const metrics = (u, kg) => {
    const { rows, balance } = C.replay([tx('measure', at(1, 7), { measuredKg: kg })]);
    return C.tankMetrics(u, C.geometry(u), rows, balance, { density: 1, keyOf: C.makeKeyFn(0), now: Date.parse(at(10, 12)) });
  };
  // Cùng 5.000 kg: bồn 6m3 gần đầy, bồn 20m3 mới được 1/4
  let [one, two] = units(base);
  near(metrics(one, 5000).pct, 83.333, 0.01);
  near(metrics(two, 5000).pct, 25, 0.01);
  near(metrics(two, 5000).ullageL, 14000, 0.1);
  near(metrics(two, 5000).heightMm, 1100, 0.01); // bồn cao 4,4 m chưa có đường kính: đầy 1/4 thể tích là 1/4 chiều cao

  // Nhập đường kính bồn 20m3: chỉ lưu đường kính, thể tích vẫn theo loại bồn; kích thước chung của mã giữ nguyên
  let t = C.withUnit(base, C.resizeTank(two, 2400, 20000));
  assert.deepEqual(t.parts, [{ n: 1 }, { n: 2, D: 2400 }]);
  assert.deepEqual([t.D, t.H, t.basePart], [1200, 1500, 1]);
  near(metrics(units(t)[1], 5000).heightMm, (5000 * 1e6) / (3.14 * 1200 * 1200), 1e-5); // mức tính từ đáy: 5.000 L ÷ (3,14 × 1,2²)
  // Nhập thể tích thật của bồn 6m3 → lưu thêm cho bồn 6m3, bồn 20m3 giữ nguyên
  t = C.withUnit(t, C.resizeTank(units(t)[0], 1900, 6650));
  assert.deepEqual(t.parts, [{ n: 1, capL: 6650, D: 1900 }, { n: 2, D: 2400 }]);

  // Ngưỡng cảnh báo riêng từng bồn
  const alert = { on: true, kg: 5500, unit: 'kg' };
  t = C.withUnit(t, { ...units(t)[0], alert });
  assert.deepEqual(t.parts, [{ n: 1, capL: 6650, D: 1900, alert }, { n: 2, D: 2400 }]);
  [one, two] = units(t);
  assert.deepEqual([metrics(one, 5000).status, metrics(two, 5000).status], ['low', 'ok']);
  // Ngưỡng đặt chung cho cả mã từ trước: hai bồn cùng có, sửa một bồn thì bồn kia giữ ngưỡng cũ
  const shared = { ...base, alert };
  assert.deepEqual(units(shared).map((u) => u.alert), [alert, alert]);
  const split = C.withUnit(shared, { ...units(shared)[1], alert: { ...alert, on: false } });
  assert.ok(!('alert' in split));
  assert.deepEqual(units(split).map((u) => u.alert.on), [true, false]);

  // Tắt từng bồn: bồn kia vẫn dùng; tắt cả hai thì mã không dùng; bật lại một bồn
  t = C.withUnit(t, { ...units(t)[0], active: false });
  assert.deepEqual([t.parts[0].off, 'off' in t.parts[1], 'active' in t], [true, false, false]);
  assert.deepEqual(units(t).map((u) => metrics(u, 5000).status), ['off', 'ok']);
  assert.deepEqual(units(t).map((u) => Math.round(u.capL)), [6650, 20000], 'tắt bồn không đổi dung tích');
  t = C.withUnit(t, { ...units(t)[1], active: false });
  assert.equal(t.active, false);
  assert.deepEqual(units(t).map(C.tankActive), [false, false]);
  const on = { ...units(t)[1] };
  delete on.active;
  t = C.withUnit(t, on);
  assert.ok(!('active' in t));
  assert.deepEqual(units(t).map(C.tankActive), [false, true]);

  // Dữ liệu lệch (mã đang dùng mà cả hai bồn ghi là tắt, hoặc parts hỏng) → coi như dùng cả hai, không lỗi
  assert.deepEqual(units({ ...base, parts: [{ off: true }, { off: true }] }).map(C.tankActive), [true, true]);
  assert.deepEqual(units({ ...base, parts: [null, 'x'] }).map((u) => [C.tankActive(u), u.capL, u.noD]), [[true, 6000, true], [true, 20000, true]]);
  assert.deepEqual(units({ ...base, active: false }).map(C.tankActive), [false, false], 'mã tắt từ trước khi tách thì cả hai bồn đều tắt');
});

test('mã gồm 2 bồn: giao dịch chia về đúng bồn, kể cả phiếu cũ ghi chung cho cả mã', () => {
  const base = { id: 't117', code: '117', shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', models: ['6m3', '20m3'] };
  const x = (type, o) => ({ id: 'x', tankId: 't117', type, ts: at(1, 7), ...o });
  const one = (t, y) => C.txSplitter(t)(y).map((v) => [v.part, v.shared === true]);
  const now = x('refill', { qtyKg: 5, part: 2 });
  assert.equal(C.txSplitter(base)(now)[0], now, 'phiếu mới giữ nguyên đối tượng');
  // Phiếu cũ: ghi "đang dùng bồn 20m3" → bồn 20m3; không ghi hoặc ghi cả hai bồn → bồn thứ nhất (kích thước chung không rõ của bồn nào)
  assert.deepEqual(one(base, x('usage', { qtyKg: 5, use: '20m3', capL: 20000 })), [[2, false]]);
  assert.deepEqual(one(base, x('usage', { qtyKg: 5 })), [[1, true]]);
  assert.deepEqual(one(base, x('usage', { qtyKg: 5, use: '6m3 + 20m3' })), [[1, true]]);
  // Kích thước chung là của bồn 20m3 (19 m³) → phiếu cũ là của bồn 20m3; đã chốt basePart thì theo basePart
  const big = { ...base, ...C.fitVcyl(base, 2400, 19000) };
  assert.deepEqual(one(big, x('measure', { measuredKg: 900 })), [[2, true]]);
  assert.deepEqual(one(C.withParts(big, C.tankParts(big)), x('measure', { measuredKg: 900 })), [[2, true]], 'lưu cấu hình không đổi bồn của phiếu cũ');
  assert.deepEqual(one({ ...big, basePart: 1 }, x('measure', { measuredKg: 900 })), [[1, true]]);
  // Đo cả hai bồn trong một phiếu → mỗi bồn một phiếu với số đo của bồn đó
  const both = x('measure', { density: 1.3, measuredKg: 9000, volumeL: 6923, input: { mode: 'sheet', density: 1.3, parts: [
    { name: '20m3', V: 20, D: 2.4, hCm: 300, kg: 6500 }, { name: '6m3', V: 6, D: 1.9, hCm: 50, kg: 2500 }] } });
  const got = C.txSplitter(base)(both);
  assert.deepEqual(got.map((v) => [v.id, v.part, v.measuredKg, v.input]), [
    ['x', 2, 6500, { mode: 'sheet', V: 20, D: 2.4, hCm: 300, density: 1.3 }],
    ['x', 1, 2500, { mode: 'sheet', V: 6, D: 1.9, hCm: 50, density: 1.3 }]]);
  near(got[0].volumeL, 5000, 1e-9);
  // Đo một bồn → giữ khối lượng, chiều cao của phiếu
  const solo = x('measure', { density: 1, measuredKg: 700, heightMm: 250, input: { mode: 'sheet', parts: [{ name: '20m3', V: 20, D: 2.4, hCm: 1, kg: 700 }] } });
  assert.deepEqual(C.txSplitter(base)(solo).map((v) => [v.part, v.measuredKg, v.heightMm]), [[2, 700, 250]]);
});

/** Bồn trụ đứng V (m³), đường kính D (mm, 0 = chưa biết) — như form bồn tạo ra. */
const made = (V, D = 0, o = {}) => ({ ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, D, V * 1000), models: [C.sizeModel(V)], ...o });
const unitsBrief = (t) => C.tankUnits(t).map((u) => [u.id, u.partName, Math.round(C.geometry(u).capacityL), u.noD ? null : u.D]);

test('thêm bồn vào một mã: bồn cũ giữ nguyên số liệu, bồn mới là bồn riêng; sửa 2m3 thành 10m3 không đụng bồn khác', () => {
  const alert = { on: true, kg: 50, unit: 'kg' };
  const base = { id: 't101', code: '101', group: 'solid', maxFillPct: 95, ...made(2.1, 1200, { models: ['2m3'], kind: 'powder', alert }) };
  let t = C.addUnit(base, made(10), 2);
  assert.deepEqual(unitsBrief(t), [['t101~1', '2m3', 2100, 1200], ['t101~2', '10m3', 10000, null]]);
  let [one, two] = C.tankUnits(t);
  assert.deepEqual([one.kind, one.alert, one.group, one.maxFillPct], ['powder', alert, 'solid', 95]);
  assert.deepEqual([two.kind, two.alert, two.group, C.heightKnown(two)], [undefined, undefined, 'solid', false]);
  assert.ok(!('kind' in t) && !('alert' in t) && !('noD' in t), 'phần riêng nằm ở từng bồn');
  // Phiếu đã ghi khi mã còn một bồn là của bồn cũ, không gọi là phiếu chung; phiếu của bồn không có trong mã thì bỏ qua
  const x = (o) => ({ id: 'x', tankId: 't101', type: 'usage', ts: at(1, 7), qtyKg: 5, ...o });
  const of = (tank, y) => C.txSplitter(tank)(y).map((v) => [v.part, v.shared === true]);
  assert.deepEqual([of(t, x({})), of(t, x({ part: 2 })), of(t, x({ part: 9 })), of(t, x({ use: '10m3' }))], [[[1, false]], [[2, false]], [], [[1, false]]]);

  // 10m3 → 12m3, nhập đường kính: bồn kia không đổi
  t = C.withUnit(t, { ...C.resizeTank(two, 2400, 12000), models: ['12m3'] });
  assert.deepEqual(unitsBrief(t), [['t101~1', '2m3', 2100, 1200], ['t101~2', '12m3', 12000, 2400]]);
  // Thêm tote, phuy: loại tự theo hình của từng bồn
  t = C.addUnit(C.addUnit(t, made(1, 0, { models: ['tote'] }), 3), made(0.2, 0, { models: ['phuy'], active: false }), 4);
  assert.deepEqual(C.tankUnits(t).map((u) => [u.partName, C.tankKind(u), C.tankActive(u)]), [['2m3', 'powder', true], ['12m3', 'powder', true], ['Tote', 'tote', true], ['Phuy', 'drum', false]]);
  // Đổi mã, nhóm ở form của một bồn là đổi cho cả mã
  [one] = C.tankUnits(t);
  t = C.withUnit(t, { ...one, code: '101A', group: undefined });
  assert.deepEqual(C.tankUnits(t).map((u) => [u.code, C.tankGroup(u)]), Array(4).fill(['101A', 'liquid']));
});

test('nhiều bồn cùng tên trong một mã: đánh số, xóa một bồn thì số của bồn khác giữ nguyên', () => {
  const names = (t) => C.tankUnits(t).map((u) => u.partName);
  let t = C.addUnit({ id: 't9', code: '9', ...made(1, 0, { models: ['tote'] }) }, made(1, 0, { models: ['tote'] }), 2);
  t = C.addUnit(t, made(1, 0, { models: ['tote'] }), 3);
  assert.deepEqual(names(t), ['Tote số 1', 'Tote số 2', 'Tote số 3']);
  t = C.removeUnit(t, 2);
  assert.deepEqual(names(t), ['Tote số 1', 'Tote số 3']);
  t = C.addUnit(t, made(1, 0, { models: ['tote'] }), 4);
  assert.deepEqual(names(t), ['Tote số 1', 'Tote số 3', 'Tote số 4']);
  // Bồn số 3 đổi thành 10m3: hai tote còn lại giữ số, bồn đổi cỡ bỏ số
  const u = C.tankUnits(t)[1];
  t = C.withUnit(t, { ...C.resizeTank(u, 0, 10000), models: ['10m3'] });
  assert.deepEqual(names(t), ['Tote số 1', '10m3', 'Tote số 4']);
  // Còn một tote thì không cần số
  assert.deepEqual(names(C.removeUnit(t, 1)), ['10m3', 'Tote']);
  // Chưa chọn loại: tên theo thể tích
  const old = C.addUnit({ id: 't8', code: '8', shape: 'vcyl', bottom: 'flat', D: 1200, H: 1500 }, made(2.5), 2);
  assert.deepEqual(names(old), ['1,7m3', '2,5m3']);
  assert.deepEqual(C.tankModels(C.tankUnits(old)[0]), [], 'không tự gán loại cho bồn cũ');
});

test('xóa bồn: còn một bồn thì mã trở lại như bồn thường, không nhận nhầm phiếu của bồn đã xóa', () => {
  const alert = { on: true, kg: 700, unit: 'kg' };
  const base = { id: 't101', code: '101', ...made(2, 1200) };
  const two = C.addUnit(base, made(10, 2400, { alert, kind: 'powder' }), 2);
  const left = C.removeUnit(two, 1);
  for (const k of ['parts', 'basePart', 'oldNames', 'codeId', 'part', 'partName', 'capL', 'noD', 'active']) assert.ok(!(k in left), k);
  assert.deepEqual([left.id, left.partNo, left.models, left.kind, left.alert, left.D], ['t101', 2, ['10m3'], 'powder', alert, 2400]);
  near(C.geometry(left).capacityL, 10000, 1e-5);
  const x = (part) => ({ id: 'x', type: 'usage', ts: at(1, 7), qtyKg: 5, ...(part ? { part } : {}) });
  const keep = C.txSplitter(left);
  assert.deepEqual([keep(x(2)).length, keep(x(1)).length], [1, 0]);
  // Thêm bồn lần nữa: phiếu của bồn còn lại vẫn là của nó
  const again = C.addUnit(left, made(6), 3);
  assert.deepEqual(unitsBrief(again), [['t101~2', '10m3', 10000, 2400], ['t101~3', '6m3', 6000, null]]);
  assert.deepEqual([2, 3, 1, 0].map((p) => C.txSplitter(again)(x(p)).map((v) => v.part)), [[2], [3], [], [2]]);

  // Các phiếu còn giữ khi xóa một bồn
  const k1 = C.slipKeeper(two, 1), k2 = C.slipKeeper(two, 2);
  const [a, b] = [x(1), x(2)];
  assert.deepEqual([k1(a), k1(b) === b, k2(a) === a, k2(b)], [null, true, true, null]);
  assert.deepEqual([k1(x(0)), k2(x(0))], [null, x(0)], 'phiếu ghi khi mã còn một bồn là của bồn đầu');
});

test('thêm rồi xóa bồn khác: bồn cũ giữ đúng từng số, thể tích gõ tròn thì lưu tròn', () => {
  const tank = (D, H) => ({ id: 't1', code: '1', shape: 'vcyl', bottom: 'flat', D, H, models: ['2m3'] });
  const typed = (V, D) => ({ ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, D, V * 1000), models: ['tote'] });
  for (const [D, H] of [[1200, 1500], [1900, 2345.5], [1801.5, 987.13], [2400, 4420.97]]) {
    const base = tank(D, H);
    const two = C.addUnit(base, typed(10, 0), 2);
    assert.ok(Math.abs(C.tankUnits(two)[0].capL - C.geometry(base).capacityL) < 0.02, `${D} × ${H}`);
    const back = C.removeUnit(two, 2);
    assert.deepEqual([back.D, back.H], [D, H]);
  }
  for (const V of [0.2, 1, 2.5, 6.65, 10, 12.5, 14, 20, 33.3]) {
    for (const D of [0, 600, 1900, 2400]) assert.equal(C.addUnit(tank(1200, 1500), typed(V, D), 2).parts[1].capL, V * 1000, `${V} m³, D ${D}`);
  }
});

test('bồn cũ không phải trụ đứng đáy phẳng: thêm rồi xóa bồn khác vẫn giữ đúng hình dạng, kích thước', () => {
  for (const geo of [
    { shape: 'hcyl', D: 2000, L: 4000, heads: 'ellip21' },
    { shape: 'vcyl', D: 1500, H: 2000, bottom: 'cone', coneH: 800 },
    { shape: 'rect', L: 1200, W: 1000, H: 1000 },
    { shape: 'table', table: [[0, 0], [100, 50], [200, 150]] },
  ]) {
    const base = { id: 't1', code: '1', ...geo };
    const cap = C.geometry(base).capacityL;
    const t = C.addUnit(base, made(10, 2400), 2);
    const [one, two] = C.tankUnits(t);
    assert.equal(one.shape, geo.shape);
    near(C.geometry(one).capacityL, cap, 1e-9, geo.shape);
    near(C.geometry(one).volumeAt(77), C.geometry(base).volumeAt(77), 1e-9, geo.shape);
    near(C.geometry(two).capacityL, 10000, 1e-5);
    // Bật / tắt, sửa bồn kia: bồn này không đổi
    const t2 = C.withUnit(C.withUnit(t, { ...two, active: false }), { ...one, alert: { on: true, kg: 1, unit: 'kg' } });
    near(C.geometry(C.tankUnits(t2)[0]).capacityL, cap, 1e-9, geo.shape);
    const back = C.removeUnit(t2, 2);
    for (const [k, v] of Object.entries(geo)) assert.deepEqual(back[k], v, `${geo.shape}.${k}`);
    near(C.geometry(back).capacityL, cap, 1e-9, geo.shape);
  }
});

test('mã 117 (hai bồn từ trước): đổi cỡ, thêm hoặc xóa một bồn thì phiếu cũ ghi theo tên bồn vẫn về đúng bồn', () => {
  const base = { id: 't117', code: '117', shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', models: ['6m3', '20m3'] };
  const x = (o) => ({ id: 'x', tankId: 't117', type: 'usage', ts: at(1, 7), qtyKg: 5, ...o });
  const of = (t, y) => C.txSplitter(t)(y).map((v) => [v.part, v.shared === true]);
  const old20 = x({ use: '20m3' }), old = x({}), both = x({ type: 'measure', density: 1, measuredKg: 900, input: { mode: 'sheet', parts: [{ name: '6m3', kg: 400 }, { name: '20m3', kg: 500 }] } });
  const same = (t, label) => {
    assert.deepEqual([of(t, old20), of(t, old), of(t, both)], [[[2, false]], [[1, true]], [[1, false], [2, false]]], label);
  };
  same(base, 'chưa sửa gì');
  // Đổi 20m3 → 10m3, rồi 6m3 → 20m3 (trùng tên cũ của bồn kia)
  let t = C.withUnit(base, { ...C.resizeTank(C.tankUnits(base)[1], 0, 10000), models: ['10m3'] });
  assert.deepEqual(t.oldNames, { '6m3': 1, '20m3': 2 });
  same(t, '20m3 → 10m3');
  t = C.withUnit(t, { ...C.resizeTank(C.tankUnits(t)[0], 0, 20000), models: ['20m3'] });
  assert.deepEqual(unitsBrief(t), [['t117~1', '20m3', 20000, null], ['t117~2', '10m3', 10000, null]]);
  same(t, '6m3 → 20m3');
  // Thêm bồn thứ ba: phiếu cũ không đổi bồn
  t = C.addUnit(t, made(7), 3);
  same(t, 'thêm 7m3');
  // Xóa bồn số 1: phiếu đo cả hai bồn chỉ còn phần của bồn số 2, phiếu của bồn số 1 mất theo
  const keep = C.slipKeeper(t, 1);
  assert.equal(keep(old20), old20);
  assert.equal(keep(old), null);
  assert.deepEqual([keep(both).part, keep(both).measuredKg], [2, 500]);
  const t2 = C.removeUnit(t, 1);
  assert.deepEqual([of(t2, old20), of(t2, keep(both))], [[[2, false]], [[2, false]]]);
});

test('chưa có đường kính lẫn chiều cao: vẫn có dung tích, chưa có chiều cao mức; nhập đường kính thì có', () => {
  const t = C.resizeTank({ id: 't1', code: '1', shape: 'vcyl', bottom: 'flat' }, 0, 10000);
  assert.equal(t.noD, true);
  assert.ok(!('capL' in t), 'bồn một mã không cần lưu thể tích riêng');
  near(C.geometry(t).capacityL, 10000, 1e-5);
  const m = C.tankMetrics({ ...t, maxFillPct: 95 }, C.geometry(t), C.replay([tx('measure', at(1, 7), { measuredKg: 5000 })]).rows, 5000, { density: 1, keyOf: C.makeKeyFn(0), now: Date.parse(at(10, 12)) });
  near(m.pct, 50, 1e-5);
  assert.equal(m.heightMm, null);
  const known = C.resizeTank(t, 2400, 10000);
  assert.ok(!('noD' in known));
  near(C.geometry(known).maxH, 10000 * 1e6 / (PI * 1200 * 1200), 1e-5); // chiều cao làm tròn tới 0,01 mm
  assert.equal(C.resizeTank(t, 0, 0), null);
});

test('nhóm Màn hình giám sát: chất rắn 214, 215, 501, 502, 600; pasti 205–208, 218, 219; còn lại là chất lỏng', () => {
  const t = (code, group) => ({ code, group });
  for (const code of ['214', '215', '501', '502', '600']) {
    assert.equal(C.tankGroup(t(code)), 'solid', code);
    assert.equal(C.tankKind(t(code)), 'powder', code);
  }
  assert.equal(C.tankGroup(t('208')), 'pasti');
  assert.equal(C.tankGroup(t('101')), 'liquid');
  assert.equal(C.tankGroup(t('FM112')), 'liquid');
  assert.ok(C.inGroup(t('101'), 'liquid') && C.inGroup(t('208'), 'liquid') && !C.inGroup(t('214'), 'liquid'));
  assert.ok(C.inGroup(t('214'), 'solid') && !C.inGroup(t('101'), 'solid'));
  assert.ok(C.inGroup(t('219'), 'pasti') && !C.inGroup(t('101'), 'pasti'));
  assert.equal(C.tankGroup(t('301', 'solid')), 'solid', 'chọn nhóm trong cấu hình bồn');
  assert.equal(C.tankGroup(t('214', 'liquid')), 'liquid');
  assert.equal(C.tankGroup(t('101', 'la')), 'liquid', 'giá trị lạ → theo mã bồn');
  const labels = ['208', '207', '206', '205', '218', '219'].map((c) => C.tankLabel(t(c))).join(',');
  assert.equal(labels, 'P5,P6,PC,P3,PD2,PA');
  assert.equal(C.tankLabel(t('101')), '');
});

test('bao jumbo (yêu cầu 25/12/2026): loại Jumbo, quy cách nạp bao jumbo, đo mức bằng đếm bao', () => {
  // Loại Jumbo: không có thể tích, chiều cao, đường kính điền sẵn — xưởng tự nhập; hình vẽ cỡ như tote
  const J = C.TANK_MODELS.jumbo;
  assert.deepEqual([J.label, J.m3, J.h || 0, J.d || 0, J.pic, J.img], ['Jumbo', 0, 0, 0, 1, 'jumbo.webp']);
  assert.deepEqual([12, 2.1, 0].map((v) => C.modelForVolume('jumbo', v)), ['jumbo', 'jumbo', 'jumbo'], 'sửa thể tích vẫn là Jumbo');
  assert.equal(C.sizeName('jumbo', 12000), 'Jumbo');
  assert.ok(C.bagTank({ code: '701', models: ['jumbo'] }));
  assert.ok(C.bagTank({ code: '702', models: ['2m3'], kind: 'jumbo' }), 'ô Loại chọn Jumbo');
  assert.ok(!C.bagTank({ code: '101', models: ['2m3'] }));
  assert.ok(!C.bagTank({ code: '214' }), 'bồn bột không tự thành Jumbo');
  assert.ok(!C.bagTank(null));
  // Quy cách nạp bao jumbo: không có số kg điền sẵn — xưởng tự nhập; kg phải lớn hơn 0
  assert.deepEqual(Object.keys(C.PACK_TYPES), ['phuy', 'tote', 'jumbo']);
  assert.equal(C.PACK_TYPES.jumbo.kg, 0);
  assert.deepEqual(C.packNorm({ type: 'jumbo', kg: '1000' }), { type: 'jumbo', kg: 1000 });
  assert.deepEqual([{ type: 'jumbo' }, { type: 'jumbo', kg: 0 }, { type: 'jumbo', kg: 200000 }].map(C.packNorm), [null, null, null]);
  assert.deepEqual(['phuy', 'tote', 'jumbo', 'pallet', '', undefined].map(C.packWord), ['phuy', 'tote', 'bao jumbo', 'pallet', '', '']);
  // Đếm bao: số bao nguyên × kg mỗi bao + kg bao dở
  assert.equal(C.bagMass(3, 1000, 250), 3250);
  assert.equal(C.bagMass(3, '1000', ''), 3000, 'không có bao dở');
  assert.equal(C.bagMass(0, NaN, 250), 250, 'không còn bao nguyên: không cần kg mỗi bao');
  assert.equal(C.bagMass(0, '', 0), 0);
  assert.equal(C.bagMass(2, 512.5, 0.25), 1025.25);
  for (const bad of [[-1, 1000, 0], [2.5, 1000, 0], [3, 0, 0], [3, NaN, 0], [3, 1000, -1], ['', 1000, 0], [null, 1000, 0]]) {
    assert.ok(Number.isNaN(C.bagMass(...bad)), JSON.stringify(bad));
  }
  assert.deepEqual(C.txBags({ type: 'measure', input: { mode: 'bags', n: 3, kg: 1000, rest: 250 } }), { n: 3, kg: 1000, rest: 250, totalKg: 3250 });
  assert.deepEqual(C.txBags({ type: 'measure', input: { mode: 'bags', n: 0, kg: 0, rest: 40 } }), { n: 0, kg: 0, rest: 40, totalKg: 40 });
  assert.equal(C.txBags({ type: 'measure', input: { mode: 'sheet', hCm: 100 } }), null);
  assert.equal(C.txBags({ type: 'refill', input: { mode: 'bags', n: 3, kg: 1000 } }), null);
  assert.equal(C.txBags({ type: 'measure' }), null);
  // Phiếu đếm bao không bị tính lại khi sửa đường kính / chiều cao bồn (chỉ phiếu bảng đo)
  assert.equal(C.sheetRedo({ type: 'measure', measuredKg: 3250, input: { mode: 'bags', n: 3, kg: 1000, rest: 250 } }, { D: 1.274, H: 1.85 }), null);
  // Nạp theo bao jumbo: như phuy, tote
  const t = { code: '701', models: ['jumbo'], pack: { type: 'jumbo', kg: 1000 } };
  assert.deepEqual(C.packFit(t, 3500), { type: 'jumbo', kg: 1000, items: 3 });
  assert.deepEqual(C.txPack({ type: 'refill', qtyKg: 2000, input: { mode: 'pack', n: 2, type: 'jumbo', kg: 1000 } }),
    { type: 'jumbo', kg: 1000, items: 2, totalKg: 2000, even: true });
  assert.equal(C.packCount(C.packOf(t), 3000, 0), 3);
});

test('loại bồn (lỏng / bột / tote / phuy / jumbo): tự theo hình bồn và nhóm, chọn tay thì giữ', () => {
  assert.deepEqual(Object.keys(C.TANK_KINDS), ['liquid', 'powder', 'tote', 'drum', 'jumbo']);
  assert.deepEqual(Object.values(C.TANK_KINDS).map((k) => k.label), ['Lỏng', 'Bột', 'Tote', 'Phuy', 'Jumbo']);
  assert.equal(C.tankKind({ code: '701', models: ['jumbo'] }), 'jumbo');
  assert.equal(C.tankKind({ code: '214', models: ['jumbo'] }), 'jumbo', 'hình Jumbo đứng trước nhóm chất rắn');
  assert.equal(C.tankKind({ code: '101' }), 'liquid');
  assert.equal(C.tankKind({ code: '208' }), 'liquid', 'pasti vẫn là chất lỏng');
  assert.equal(C.tankKind({ code: '214' }), 'powder');
  assert.equal(C.tankKind({ code: '215' }), 'powder');
  assert.equal(C.tankKind({ code: '301', group: 'solid' }), 'powder');
  assert.equal(C.tankKind({ code: '113', models: ['tote'] }), 'tote');
  assert.equal(C.tankKind({ code: '117', models: ['6m3', 'phuy'] }), 'drum');
  assert.equal(C.tankKind({ code: '214', models: ['tote'] }), 'tote', 'hình bồn đứng trước nhóm');
  assert.equal(C.tankKind({ code: '101', kind: 'drum' }), 'drum', 'chọn tay thì giữ');
  assert.equal(C.tankKind({ code: '214', kind: 'liquid' }), 'liquid');
  assert.equal(C.tankKind({ code: '101', kind: 'toString' }), 'liquid', 'giá trị lạ → tự theo bồn');
  assert.equal(C.tankKind({ code: '101', kind: 'abc' }), 'liquid');
  assert.equal(C.tankKind(null), 'liquid');
  assert.equal(C.defaultKind({ code: '101', kind: 'drum' }), 'liquid', 'mặc định không xét lựa chọn tay');
});

test('ngày giờ luôn theo giờ Việt Nam (UTC+7), không theo múi giờ của máy', () => {
  // 17:00 UTC ngày 18/12 = 00:00 ngày 19/12 giờ Việt Nam
  assert.equal(C.localKey('2026-12-18T16:59:59Z'), '2026-12-18');
  assert.equal(C.localKey('2026-12-18T17:00:00Z'), '2026-12-19');
  assert.equal(C.localKey(new Date('2026-12-18T17:00:00Z')), '2026-12-19', 'nhận cả Date');
  assert.equal(C.localKey(Date.parse('2026-12-31T17:30:00Z')), '2027-01-01', 'sang năm mới');
  assert.deepEqual(C.vnParts('2026-12-19T01:02:03Z'), { y: 2026, mo: 12, d: 19, h: 8, mi: 2, s: 3, wd: 6 });
  assert.equal(new Date(C.vnMs(2026, 12, 19, 8, 2, 3)).toISOString(), '2026-12-19T01:02:03.000Z');
  assert.equal(new Date(C.vnMs(2026, 1, 1)).toISOString(), '2025-12-31T17:00:00.000Z');
  assert.equal(C.keyToDate('2026-12-19').toISOString(), '2026-12-18T17:00:00.000Z', '0 giờ Việt Nam');
  assert.equal(new Date(C.dayStartMs('2026-12-19', 6)).toISOString(), '2026-12-18T23:00:00.000Z', 'ngày sản xuất bắt đầu 6 giờ');
  const k6 = C.makeKeyFn(6);
  assert.equal(k6('2026-12-18T22:59:59Z'), '2026-12-18', '05:59 giờ Việt Nam vẫn thuộc ngày hôm trước');
  assert.equal(k6('2026-12-18T23:00:00Z'), '2026-12-19');
  assert.equal(C.keyWeekday('2026-12-19'), 6, 'thứ Bảy');
  assert.equal(C.keyWeekday('2026-12-21'), 1, 'thứ Hai');
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(C.addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(C.addYears('2026-12-19', -3), '2023-12-19');
  assert.equal(C.addYears('2024-02-29', 1), '2025-03-01', '29/02 sang năm không nhuận');
  assert.equal(C.daysInMonth('2024-02-10'), 29);
  assert.equal(C.daysInMonth('2026-02-10'), 28);
  assert.equal(C.daysInMonth('2026-12-19'), 31);
  assert.equal(C.daysBetweenKeys('2026-01-01', '2026-12-31'), 364);
  assert.deepEqual(C.keyRange('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
});

test('tổng hợp cả kỳ cho 1 bồn (kỳ dài nhiều năm) khớp sổ từng ngày', () => {
  const keyOf = C.makeKeyFn(0);
  const list = [
    tx('measure', at(1, 7), { measuredKg: 1000 }),
    tx('refill', at(2, 8), { qtyKg: 500 }),
    tx('usage', at(3, 9), { qtyKg: 120 }),
    tx('adjust', at(4, 9), { qtyKg: -20 }),
    tx('measure', at(5, 9), { measuredKg: 1350 }),
    tx('usage', at(8, 9), { qtyKg: 50 }),
  ].sort(C.txCompare);
  const { rows } = C.replay(list);
  const s = C.periodSummary(rows, '2026-12-02', '2026-12-06', keyOf);
  near(s.open, 1000);
  near(s.refill, 500);
  near(s.usage, 120);
  near(s.adj, -20);
  near(s.measVar, -10);
  near(s.close, 1350);
  assert.equal(s.refillCount, 1);
  assert.equal(s.usageCount, 1);
  assert.equal(s.measureCount, 1);
  assert.equal(s.adjustCount, 1);
  assert.equal(s.txCount, 4);
  near(s.consumption, 130);
  const L = C.dailyLedger(rows, '2026-12-02', '2026-12-06', keyOf);
  near(L.reduce((a, d) => a + d.consumption, 0), s.consumption);
  near(L[L.length - 1].close, s.close);
  const all = C.periodSummary(rows, '2026-12-01', '2026-12-31', keyOf);
  near(all.open, 0);
  near(all.init, 1000);
  near(all.close, 1300);
  near(all.open + all.init + all.refill - all.usage + all.adj + all.measVar, all.close);
});

test('đọc số kiểu Việt Nam / quốc tế & bảng hiệu chuẩn dán từ Excel', () => {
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

test('quy cách nạp: 1 phuy = 200 kg; tote; số phuy / tote ra kg; giá trị sai thì bỏ', () => {
  // Bồn 101 theo xưởng: mỗi phuy 200 kg
  const t101 = { code: '101', pack: { type: 'phuy', kg: 200 } };
  assert.deepEqual(C.packOf(t101), { type: 'phuy', kg: 200 });
  const tote = { pack: { type: 'tote', kg: '1000' } };
  assert.deepEqual(C.packOf(tote), { type: 'tote', kg: 1000 });
  // Quy cách lưu từ lúc còn tính theo pallet (per) hoặc thừa trường: chỉ giữ loại và kg
  assert.deepEqual(C.packNorm({ type: 'phuy', kg: 200, per: 4 }), { type: 'phuy', kg: 200 });
  assert.deepEqual(C.packNorm({ type: 'tote', kg: 1250.12345, extra: 1 }), { type: 'tote', kg: 1250.123 });
  // Sai / chưa khai báo → null
  for (const pack of [undefined, null, 'phuy', {}, { type: 'bao', kg: 25 }, { type: 'phuy' }, { type: 'phuy', kg: 0 }, { type: 'phuy', kg: -5 }, { type: 'tote', kg: 100001 }]) {
    assert.equal(C.packOf({ pack }), null, JSON.stringify(pack));
  }
  // Phiếu nạp nhập theo kg, tấn, lít kèm số phuy đã chọn: 3 phuy = 600 kg; quy cách chép trong phiếu (đổi quy cách sau không đổi phiếu)
  const slip = (unit, n, qtyKg, p = { type: 'phuy', kg: 200 }) => ({ type: 'refill', qtyKg, unit, input: { mode: 'pack', n, ...p } });
  assert.deepEqual(C.txPack(slip('kg', 3, 600)), { type: 'phuy', kg: 200, items: 3, totalKg: 600, even: true });
  assert.deepEqual(C.txPack(slip('t', 2, 2000, { type: 'tote', kg: 1000 })), { type: 'tote', kg: 1000, items: 2, totalKg: 2000, even: true });
  assert.equal(C.txPack(slip('L', 3, 600.0004)).even, true); // lít đổi ra kg lệch vài phần nghìn gam
  // Cân thực tế 780 kg của 4 phuy: vẫn là 4 phuy, số kg của phiếu khác 4 × 200
  assert.deepEqual(C.txPack(slip('kg', 4, 780)), { type: 'phuy', kg: 200, items: 4, totalKg: 800, even: false });
  // Phiếu ghi trước đây theo đơn vị phuy, và theo pallet (2 pallet × 4 phuy = 8 phuy = 1.600 kg), vẫn đọc được ra số phuy
  const old = { type: 'phuy', kg: 200, per: 4 };
  assert.deepEqual(C.txPack(slip('phuy', 3, 600)), { type: 'phuy', kg: 200, items: 3, totalKg: 600, even: true });
  assert.deepEqual(C.txPack(slip('pallet', 2, 1600, old)), { type: 'phuy', kg: 200, items: 8, totalKg: 1600, even: true });
  assert.equal(C.txPack(slip('pallet', 1.5, 1200, old)).items, 6);
  assert.equal(C.txPack(slip('phuy', 3, 600, old)).items, 3);
  for (const x of [null, { type: 'refill', unit: 'kg', qtyKg: 5 }, { type: 'refill', unit: 'kg', qtyKg: 5, input: null }, slip('phuy', 0, 0), slip('kg', 'x', 5), slip('pallet', 2, 400),
    slip('kg', 2, 50, { type: 'bao', kg: 25 }), { ...slip('phuy', 2, 400), input: { mode: 'sheet', n: 2 } }]) {
    assert.equal(C.txPack(x), null, JSON.stringify(x));
  }
  // Phần trống vừa bao nhiêu phuy nguyên: 1.300 kg → 6 phuy
  assert.deepEqual(C.packFit(t101, 1300), { type: 'phuy', kg: 200, items: 6 });
  assert.equal(C.packFit(t101, 1600).items, 8);
  assert.equal(C.packFit(t101, 150).items, 0);
  assert.equal(C.packFit(tote, 2500).items, 2);
  assert.equal(C.packFit({ code: '102' }, 1000), null);
});

test('phiếu Nạp: số phuy hiện cạnh số kg đang nhập — đúng số phuy chẵn, cân thực tế lệch chút ít, chưa rõ thì để trống', () => {
  const p = { type: 'phuy', kg: 200 };
  // Đúng số nguyên lần → tự hiện, dù trước đó chọn số khác
  assert.equal(C.packCount(p, 800, 0), 4);
  assert.equal(C.packCount(p, 1000, 4), 5);
  assert.equal(C.packCount(p, 800.0000001, 0), 4); // sai số khi đổi từ tấn, lít
  assert.equal(C.packCount({ type: 'phuy', kg: 180.5 }, 541.5, 0), 3);
  // Cân thực tế: giữ số phuy đã chọn khi lệch không quá nửa phuy…
  assert.equal(C.packCount(p, 780, 4), 4);
  assert.equal(C.packCount(p, 815.5, 4), 4);
  assert.equal(C.packCount(p, 700, 4), 4);
  assert.equal(C.packCount(p, 980, 4), 0); // gần 5 phuy hơn
  // … hoặc không quá 5% khi nhiều phuy: 20 phuy cân được 3.880 kg
  assert.equal(C.packCount(p, 3880, 20), 20);
  assert.equal(C.packCount(p, 3650, 20), 0);
  // Chưa chọn số phuy và không phải số chẵn → chưa rõ
  assert.equal(C.packCount(p, 780, 0), 0);
  assert.equal(C.packCount(p, 30, 0), 0);
  // Nửa phuy: gõ 2,5 phuy = 500 kg
  assert.equal(C.packCount(p, 500, 2.5), 2.5);
  // Ô kg trống, bồn chưa khai báo quy cách
  assert.equal(C.packCount(p, NaN, 4), 0);
  assert.equal(C.packCount(p, 0, 0), 0);
  assert.equal(C.packCount(null, 800, 4), 0);
  // Chọn số phuy sau khi đã gõ kg: 780 kg là cân thực tế của 4 phuy, không phải của 3 hay 5 phuy
  assert.deepEqual([3, 4, 5].map((n) => C.packNear(p, 780, n)), [false, true, false]);
  assert.deepEqual([C.packWhole(p, 800), C.packWhole(p, 780), C.packWhole(p, 200), C.packWhole(p, 0)], [4, 0, 1, 0]);
});

test('quy cách nạp là của cả mã: sửa một bồn của mã gồm nhiều bồn thì mọi bồn cùng quy cách', () => {
  const t117 = { id: 't117', code: '117', shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', models: ['6m3', '20m3'], pack: { type: 'phuy', kg: 200 } };
  const [a, b] = C.tankUnits(t117);
  assert.deepEqual([C.packOf(a), C.packOf(b)].map((p) => p.kg), [200, 200]);
  const next = C.withUnit(t117, { ...b, pack: { type: 'tote', kg: 1000 } });
  assert.deepEqual(next.pack, { type: 'tote', kg: 1000 });
  assert.ok(next.parts.every((p) => !('pack' in p)), 'không lưu riêng ở từng bồn');
  assert.deepEqual(C.tankUnits(next).map((u) => C.packOf(u).type), ['tote', 'tote']);
  const none = C.withUnit(next, { ...C.tankUnits(next)[0], pack: undefined });
  assert.ok(!('pack' in none));
});

test('mọi loại bồn: % và số ký trên trang như tính tay (đo mức, nạp, xuất, điều chỉnh, đo lại; còn trống, còn nạp; trạng thái)', () => {
  const kf = C.makeKeyFn(0);
  const NOW = Date.UTC(2026, 11, 22, 5, 0);
  const at = (day, n) => ({ ts: `2026-12-${day}T0${n}:00:00.000Z`, createdAt: n });
  // Đường kính ví dụ cho loại chưa có số của xưởng (0 = chưa nhập); bồn 2m3 dùng đúng 1,274 m của xưởng
  for (const [model, Dmm] of [['2m3', 1274], ['6m3', 2000], ['6m3', 1900], ['7m3', 1900], ['14m3', 0], ['20m3', 2400], ['35m3', 2800], ['50m3', 0], ['tote', 1100], ['phuy', 0]]) {
    const info = C.modelInfo(model);
    const V = info.m3, Hm = (info.h || 0) / 1000, cap = V * 1000;
    const t = { id: 'x', code: 'X', maxFillPct: 95, models: [model], ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, Dmm, cap), refHeightMm: info.h || 0 };
    const geo = C.geometry(t);
    const metrics = (txs, d) => { const { rows, balance } = C.replay(txs); return { rows, m: C.tankMetrics(t, geo, rows, balance, { density: d, keyOf: kf, now: NOW }) }; };
    const name = `${model} D${Dmm}`;
    near(geo.capacityL, cap, 1e-5, `${name}: dung tích`);
    for (const d of [1, 1.3]) {
      if (Dmm && Hm) {
        // Đo bằng bảng: tồn = khối lượng của bảng; % = thể tích còn ÷ thể tích bồn (đầy tới miệng có thể hơn 100%); mức = chiều cao bồn − h
        const top = Hm * 100;
        for (const h of [0, 30, top / 2, top - 10, top - 1]) {
          const s = C.sheetMass(V, Dmm / 1000, h, d, Hm);
          const { m } = metrics([{ id: 'm', type: 'measure', ...at(21, 1), measuredKg: s.kg, density: d }], d);
          assert.ok(s.kg > 0, `${name} h${h}: còn hàng`);
          near(m.balanceKg, s.kg, 1e-9, `${name} d${d} h${h}: tồn`);
          near(m.pct, (s.paintM3 / V) * 100, 1e-5, `${name} d${d} h${h}: %`);
          near(m.volL, s.paintM3 * 1000, 1e-9, `${name} d${d} h${h}: thể tích`);
          assert.ok(Math.abs(m.heightMm - (Hm * 100 - h) * 10) < 0.5, `${name} d${d} h${h}: mức ${m.heightMm}`);
        }
      }
      // Nạp 60%, xuất 25%, điều chỉnh −1%, đo lại 30%, nạp 50% → tồn 80% bồn đầy
      const txs = [
        { id: 'a', type: 'refill', ...at(20, 1), qtyKg: cap * d * 0.6 },
        { id: 'b', type: 'usage', ...at(20, 3), qtyKg: cap * d * 0.25 },
        { id: 'c', type: 'adjust', ...at(20, 4), qtyKg: -cap * d * 0.01 },
        { id: 'e', type: 'measure', ...at(21, 1), measuredKg: cap * d * 0.3, density: d },
        { id: 'f', type: 'refill', ...at(21, 2), qtyKg: cap * d * 0.5 },
      ];
      const { rows, m } = metrics(txs, d);
      near(rows[2].after, cap * d * 0.34, 1e-9, `${name} d${d}: tồn sau nạp, xuất, điều chỉnh`);
      near(rows[3].variance, -cap * d * 0.04, 1e-9, `${name} d${d}: chênh lệch khi đo lại`);
      near(m.balanceKg, cap * d * 0.8, 1e-9, `${name} d${d}: tồn`);
      near(m.pct, 80, 1e-5, `${name} d${d}: %`);
      near(m.capKg, cap * d, 1e-5, `${name} d${d}: bồn đầy (kg)`);
      near(m.capKg - m.balanceKg, cap * d * 0.2, 1e-4, `${name} d${d}: còn trống tới đầy (phiếu Nạp)`);
      near(m.ullageKg, cap * d * 0.15, 1e-4, `${name} d${d}: còn nạp tới mức an toàn 95%`);
      if (Hm && !Dmm) near(m.heightMm, Hm * 1000 * 0.8, 1e-5, `${name}: chưa có đường kính thì mức chia theo thể tích`);
      if (!Hm && !Dmm) assert.equal(m.heightMm, null, `${name}: chưa có chiều cao lẫn đường kính thì không hiện mức`);
      const s = C.periodSummary(rows, '2026-12-20', '2026-12-21', kf);
      near(s.open + s.init + s.refill - s.usage + s.adj + s.measVar, s.close, 1e-9, `${name} d${d}: đầu kỳ + nạp − xuất ± đo, điều chỉnh = cuối kỳ`);
      near(s.close, m.balanceKg, 1e-9, `${name} d${d}: cuối kỳ = tồn`);
    }
  }
  // Trạng thái theo % và ngưỡng (bồn 2m3, bật cảnh báo 300 kg): đo 180 cm (còn 5 cm, 63,7 kg) là Gần hết, không phải Hết
  const t = { id: 'y', code: 'Y', maxFillPct: 95, models: ['2m3'], refHeightMm: 1850, alert: { on: true, kg: 300, unit: 'kg' }, ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 1274, 2100) };
  const geo = C.geometry(t);
  const status = (kg) => { const { rows, balance } = C.replay([{ id: 'm', type: 'measure', ...at(21, 1), measuredKg: kg, density: 1 }]); return C.tankMetrics(t, geo, rows, balance, { density: 1, keyOf: kf, now: NOW }).status; };
  assert.deepEqual([2100, 1995, 1996.5, 200, 105, C.sheetMass(2.1, 1.274, 180, 1, 1.85).kg, 0].map(status), ['over', 'ok', 'over', 'low', 'critical', 'critical', 'empty']);
});
