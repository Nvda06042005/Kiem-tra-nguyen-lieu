// Kiểm thử dữ liệu mẫu: node --test tests/demo.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/calc.js');
const D = require('../js/demo.js');

function analyse(now) {
  const data = D.generate(now);
  const keyOf = C.makeKeyFn(0);
  const out = {};
  for (const t of data.tanks) {
    const mat = data.materials.find((m) => m.id === t.materialId);
    const list = data.tx.filter((x) => x.tankId === t.id).sort(C.txCompare);
    const geo = C.geometry(t);
    const { rows, balance } = C.replay(list);
    const m = C.tankMetrics(t, geo, rows, balance, {
      density: mat ? mat.density : 1, leadTimeDays: mat ? mat.leadTimeDays : 0, safetyDays: mat ? mat.safetyDays : 0,
      windowDays: 14, keyOf, now,
    });
    out[t.code] = { t, geo, rows, m, list };
  }
  return { data, out };
}

for (const hour of [6, 11.5, 15, 21]) {
  test(`dữ liệu mẫu hợp lệ (mở lúc ${hour} giờ)`, () => {
    const base = new Date(2026, 11, 14);
    const now = base.getTime() + hour * 3600e3;
    const { data, out } = analyse(now);
    assert.equal(data.tanks.length, 26);
    assert.deepEqual(data.tanks.filter((t) => t.code.startsWith('FM')).map((t) => t.code), ['FM112', 'FM124', 'FM126']);
    assert.ok(data.tx.length > 1500, 'đủ giao dịch: ' + data.tx.length);
    for (const x of data.tx) assert.ok(Date.parse(x.ts) < now, 'không có giao dịch tương lai');
    for (const [code, a] of Object.entries(out)) {
      assert.ok(a.geo.valid, code + ' hình học hợp lệ');
      for (const r of a.rows) {
        assert.ok(r.after >= -1e-6, `${code} tồn âm tại ${r.tx.ts}`);
        assert.ok(r.after <= a.m.capKg * 1.0001, `${code} vượt dung tích tại ${r.tx.ts}`);
      }
    }
    assert.equal(out['120'].m.status, 'nodata');
    assert.ok(['critical', 'empty'].includes(out.FM112.m.status), 'FM112: ' + out.FM112.m.status + ' ' + out.FM112.m.pct);
    assert.ok(['low', 'critical'].includes(out['117'].m.status), '117: ' + out['117'].m.status + ' ' + out['117'].m.pct);
    assert.ok(['reorder', 'low'].includes(out['109'].m.status), '109: ' + out['109'].m.status + ' ' + out['109'].m.pct);
    const okCount = Object.values(out).filter((a) => a.m.status === 'ok').length;
    assert.ok(okCount >= 12, 'đa số bồn bình thường: ' + okCount);
    // Có ít nhất một lần chênh lệch đo vượt 2% (bồn 108 – kịch bản hao hụt)
    assert.ok(out['108'].rows.some((r) => r.tx.type === 'measure' && !r.opening && r.variance / r.before < -0.02));
  });
}

test('dữ liệu mẫu cố định (cùng thời điểm → cùng kết quả)', () => {
  const now = new Date(2026, 11, 14, 10).getTime();
  const a = D.generate(now);
  const b = D.generate(now);
  assert.deepEqual(a.tx.slice(0, 50), b.tx.slice(0, 50));
  assert.equal(a.tx.length, b.tx.length);
});

test('dữ liệu mẫu chạy được vào Chủ nhật', () => {
  const now = new Date(2026, 11, 13, 10).getTime(); // 13/12/2026 là Chủ nhật
  assert.equal(new Date(now).getDay(), 0);
  const { out } = analyse(now);
  for (const a of Object.values(out)) for (const r of a.rows) assert.ok(r.after >= -1e-6);
});
