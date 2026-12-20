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
  assert.equal(C.tankModelText({ models: ['6m3', '20m3'] }), '6m3 + 20m3');
  // tên như mã trong cơ sở dữ liệu; thể tích danh định để tự điền thể tích bồn
  assert.deepEqual(Object.keys(C.TANK_MODELS), ['2m3', '6m3', '7m3', '14m3', '20m3', 'tote', 'phuy']);
  assert.deepEqual(Object.values(C.TANK_MODELS).map((m) => m.m3), [2, 6, 7, 14, 20, 1, 0.2]);
  assert.equal(C.tankModelText({ models: ['tote'] }), 'Tote');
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

test('mã gồm 2 bồn: kích thước chung đang lưu được coi là của bồn có thể tích gần nhất; không rõ thì theo loại bồn', () => {
  const tank = (m3, models = ['6m3', '20m3'], D = 1900) => ({ ...C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000), models });
  const brief = (t) => C.tankParts(t).map((p) => [p.name, p.on, p.capL, p.D]);
  // Mã một bồn (hoặc chưa chọn hình): không có danh sách bồn
  for (const t of [{}, null, { models: ['6m3'] }, { models: ['6m3', 'abc'] }]) {
    assert.deepEqual(C.tankParts(t), []);
    assert.equal(C.partsInUse(t), '');
    assert.equal(C.heightKnown(t), true);
  }
  // 6,65 m³ là bồn 6m3; 18 m³ là bồn 20m3
  assert.deepEqual(brief(tank(6.65)), [['6m3', true, 6650, 1900], ['20m3', true, null, null]]);
  assert.deepEqual(brief(tank(18)), [['6m3', true, null, null], ['20m3', true, 18000, 1900]]);
  // Tổng hai bồn (26 m³) hoặc kích thước mặc định (1,7 m³): không phải của riêng bồn nào
  for (const m3 of [26, 1.696, 12]) assert.deepEqual(brief(tank(m3)), [['6m3', true, null, null], ['20m3', true, null, null]], `${m3} m³`);
  assert.deepEqual(C.tankParts(tank(1.7)).map(C.partCapL), [6000, 20000], 'chưa nhập → thể tích theo loại bồn');
  // Hai bồn cùng loại: tên kèm số thứ tự; mã đang tắt thì cả hai đều tắt
  assert.deepEqual(C.tankParts({ models: ['tote', 'tote'] }).map((p) => p.name), ['Tote (1)', 'Tote (2)']);
  assert.deepEqual(C.tankParts({ models: ['6m3', '20m3'], active: false }).map((p) => p.on), [false, false]);
  assert.equal(C.partsInUse(tank(6)), '6m3 + 20m3');
  assert.equal(C.heightKnown(tank(6)), true, 'chưa tách riêng thì vẫn theo kích thước chung');
});

test('mã gồm 2 bồn: dung tích, %, chiều cao tính theo (các) bồn đang bật', () => {
  const base = { ...C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, 1200, 1696), models: ['6m3', '20m3'], maxFillPct: 95 };
  const cap = (t) => C.geometry(t).capacityL;
  const set = (t, on, dims = []) => C.withParts(t, C.tankParts(t).map((p, i) => ({ ...p, on: on[i], ...(dims[i] || {}) })));
  const metrics = (t, kg) => {
    const { rows, balance } = C.replay([tx('measure', at(1, 7), { measuredKg: kg })]);
    return C.tankMetrics(t, C.geometry(t), rows, balance, { density: 1, keyOf: C.makeKeyFn(0), now: Date.parse(at(10, 12)) });
  };

  // Chỉ dùng bồn 20m3, chưa biết đường kính: dung tích 20 m³, chiều cao chưa tính được
  const one = set(base, [false, true]);
  near(cap(one), 20000, 1e-6);
  assert.deepEqual(one.parts, [{ off: true }, {}]);
  assert.ok(!('active' in one));
  assert.equal(C.partsInUse(one), '20m3');
  let m = metrics(one, 5000);
  near(m.pct, 25, 1e-6);
  near(m.ullageL, 14000, 1e-6);
  assert.equal(m.heightMm, null);
  assert.equal(m.hasData, true);

  // Biết đường kính 2,4 m: kích thước của mã là đúng bồn 20m3
  const known = set(one, [false, true], [null, { capL: 20000, D: 2400 }]);
  assert.equal(known.D, 2400);
  m = metrics(known, 5000);
  near(m.heightMm, 5000 * 1e6 / (PI * 1200 * 1200), 1e-5);

  // Dùng cả hai: cộng thể tích, tiết diện chung bằng tổng hai tiết diện; mỗi bồn một mức nên không có chiều cao chung
  const both = set(known, [true, true], [{ capL: 6650, D: 1900 }, null]);
  near(cap(both), 26650, 1e-5); // chiều cao bồn lưu tròn 0,01 mm
  near(both.D, Math.sqrt(1900 ** 2 + 2400 ** 2), 1e-6);
  assert.equal(metrics(both, 5000).heightMm, null);
  near(metrics(both, 5000).pct, (5000 / 26650) * 100, 1e-5);
  assert.deepEqual(both.parts, [{ capL: 6650, D: 1900 }, { capL: 20000, D: 2400 }]);

  // Tắt cả hai: mã không dùng, kích thước đang lưu giữ nguyên; bật lại đúng một bồn thì theo bồn đó
  const off = set(both, [false, false]);
  assert.equal(off.active, false);
  assert.equal(C.tankActive(off), false);
  assert.deepEqual([off.D, off.H], [both.D, both.H]);
  assert.equal(metrics(off, 5000).status, 'off');
  assert.equal(C.partsInUse(off), '');
  const back = set(off, [true, false]);
  assert.ok(!('active' in back));
  near(cap(back), 6650, 1e-5);
  assert.equal(back.D, 1900);

  // Dữ liệu lệch (mã đang dùng mà cả hai bồn ghi là tắt, hoặc parts hỏng) → coi như dùng cả hai, không lỗi
  assert.deepEqual(C.tankParts({ ...off, active: undefined }).map((p) => p.on), [true, true]);
  assert.deepEqual(C.tankParts({ models: ['6m3', '20m3'], parts: [null, 'x'] }).map((p) => [p.on, p.capL, p.D]), [[true, null, null], [true, null, null]]);
  // Thể tích không hợp đáy bồn → giữ kích thước đang lưu
  assert.equal(C.fitParts({ ...base, bottom: 'cone', coneH: 3000 }, [{ on: true, m3: 6, capL: 100, D: 3000 }]), null);
});

test('nhóm Màn hình giám sát: chất lỏng = mọi bồn trừ 214, 215; pasti 205–208, 218, 219', () => {
  const t = (code, group) => ({ code, group });
  assert.equal(C.tankGroup(t('214')), 'solid');
  assert.equal(C.tankGroup(t('215')), 'solid');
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

test('loại bồn (lỏng / bột / tote / phuy): tự theo hình bồn và nhóm, chọn tay thì giữ', () => {
  assert.deepEqual(Object.keys(C.TANK_KINDS), ['liquid', 'powder', 'tote', 'drum']);
  assert.deepEqual(Object.values(C.TANK_KINDS).map((k) => k.label), ['Lỏng', 'Bột', 'Tote', 'Phuy']);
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
