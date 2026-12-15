/*
 * Kiểm thử kho dữ liệu chung: nhiều "máy" cùng làm việc qua một máy chủ giả lập
 * (lưu theo bảng như PostgreSQL, phát thay đổi tới mọi máy như Supabase Realtime).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const M = require('../js/dbmap.js');

const scripts = ['calc.js', 'demo.js', 'dbmap.js', 'store.js'].map((file) => fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'));
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function device(withDemo = false) {
  const data = new Map();
  const context = vm.createContext({
    navigator: {}, console, setTimeout, clearTimeout,
    localStorage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    },
  });
  vm.runInContext('window = globalThis', context);
  scripts.forEach((script) => vm.runInContext(script, context));
  const store = context.KN.store;
  await store.init();
  await store.seed(withDemo);
  store.flush();
  const events = [];
  store.on((e) => events.push(e));
  return { store, data, events };
}

/** Máy chủ giả lập: bảng theo dòng (đúng định dạng cột SQL), phát sự kiện tới mọi máy đang theo dõi. */
function server() {
  const db = { materials: new Map(), tanks: new Map(), tx: new Map(), settings: {} };
  const subs = new Set();
  const calls = [];
  const broadcast = (evs) => { for (const s of subs) setTimeout(() => s(evs), 0); };
  function adapter(opts = {}) {
    return {
      async load() {
        calls.push('load');
        return {
          settings: JSON.parse(JSON.stringify(db.settings)),
          materials: [...db.materials.values()].map(M.rowToMaterial),
          tanks: [...db.tanks.values()].map(M.rowToTank),
          tx: [...db.tx.values()].map(M.rowToTx),
        };
      },
      async apply(p) {
        calls.push('apply');
        if (opts.fail) { const e = opts.fail(p); if (e) throw e; }
        const evs = [];
        const del = (kind, ids) => ids.forEach((id) => { if (db[kind].delete(id)) evs.push({ kind, type: 'delete', id }); });
        del('tx', p.tx.delete);
        for (const id of p.tanks.delete) {
          for (const [xid, r] of db.tx) if (r.tank_id === id) { db.tx.delete(xid); evs.push({ kind: 'tx', type: 'delete', id: xid }); }
        }
        del('tanks', p.tanks.delete);
        del('materials', p.materials.delete);
        const put = (kind, list) => list.forEach((o) => {
          const row = M.TO_ROW[kind](o);
          if (kind === 'tx' && !db.tx.has(row.id)) Object.assign(row, { created_by: opts.uid || null, inserted_at: new Date().toISOString() });
          db[kind].set(row.id, JSON.parse(JSON.stringify(row)));
          evs.push({ kind, type: 'upsert', row: M.FROM_ROW[kind](JSON.parse(JSON.stringify(row))) });
        });
        put('materials', [...p.materials.insert, ...p.materials.update]);
        put('tanks', [...p.tanks.insert, ...p.tanks.update]);
        put('tx', [...p.tx.insert, ...p.tx.update]);
        if (p.settings) { db.settings = JSON.parse(JSON.stringify(p.settings)); evs.push({ kind: 'settings', type: 'upsert', data: db.settings }); }
        broadcast(evs);
      },
      watch(onEvents) { subs.add(onEvents); return () => subs.delete(onEvents); },
    };
  }
  return { db, adapter, calls };
}

test('ánh xạ dòng SQL giữ nguyên dữ liệu mẫu (đi và về)', () => {
  const D = require('../js/demo.js');
  const d = D.generate(Date.now());
  for (const kind of ['materials', 'tanks', 'tx']) {
    for (const o of d[kind]) {
      const back = M.FROM_ROW[kind](JSON.parse(JSON.stringify(M.TO_ROW[kind](o))));
      assert.equal(M.canon(kind, back), M.canon(kind, o), `${kind} ${o.id}`);
    }
  }
  const t125 = d.tanks.find((t) => t.code === '125');
  const row = M.tankToRow(t125);
  assert.ok(Array.isArray(row.geometry.table) && row.geometry.table.length > 10);
  assert.equal(row.material_id, 'mNL02');
  assert.equal(M.tankToRow({ ...t125, materialId: '' }).material_id, null);
  const x = d.tx.find((t) => t.type === 'measure');
  const r = M.txToRow(x);
  assert.equal(r.measured_kg, x.measuredKg);
  assert.equal(r.created_ms, x.createdAt);
  assert.deepEqual(r.input, x.input);
});

test('kế hoạch ghi chỉ gồm phần thay đổi', () => {
  const D = require('../js/demo.js');
  const d = D.generate(Date.now());
  const before = { settings: { plantName: 'A', theme: 'dark' }, materials: d.materials, tanks: d.tanks, tx: d.tx };
  const newTx = { id: 'x-new', tankId: d.tanks[0].id, type: 'usage', ts: new Date().toISOString(), qtyKg: 10, createdAt: Date.now() };
  const changedTank = { ...d.tanks[1], name: 'Đổi tên' };
  const after = {
    settings: { plantName: 'A', theme: 'light', operator: 'B' },
    materials: d.materials.map((m) => ({ ...m })), // đối tượng mới, nội dung y hệt → không ghi
    tanks: d.tanks.map((t, i) => (i === 1 ? changedTank : t)),
    tx: d.tx.slice(1).concat([newTx]),
  };
  const p = M.plan(before, after);
  assert.equal(p.materials.insert.length + p.materials.update.length + p.materials.delete.length, 0);
  assert.deepEqual(p.tanks.update.map((t) => t.id), [changedTank.id]);
  assert.deepEqual(p.tx.insert.map((t) => t.id), ['x-new']);
  assert.deepEqual(p.tx.delete, [d.tx[0].id]);
  assert.equal(p.settings, null, 'đổi giao diện/người thao tác không ghi lên kho chung');
  assert.equal(p.size, 3);
});

test('hai máy dùng chung: chép dữ liệu lên, ghi giao dịch, nhận thay đổi tức thì', async () => {
  const srv = server();
  const A = await device(true);
  const B = await device(false);
  await A.store.openShared(srv.adapter({ uid: 'user-a' }));
  assert.equal(A.store.tanks().length, 0, 'kho chung ban đầu trống');
  const r = await A.store.copyLocalToShared();
  assert.equal(r.tanks, 26);
  assert.equal(srv.db.tanks.size, 26);
  assert.ok(srv.db.tx.size > 1000);

  await B.store.openShared(srv.adapter({ uid: 'user-b' }));
  assert.equal(B.store.tanks().length, 26);
  assert.equal(B.store.txAll().length, A.store.txAll().length);

  const tankId = A.store.tanks()[0].id;
  const before = B.store.metrics(tankId).balanceKg;
  const evA = A.events.length;
  const tx = await A.store.addTx({ type: 'refill', tankId, ts: new Date().toISOString(), qtyKg: 100, lot: 'L-TEST' });
  await tick(); await A.store.idle(); await B.store.idle();
  assert.ok(Math.abs(B.store.metrics(tankId).balanceKg - before - 100) < 1e-6, 'máy B thấy phiếu nạp của máy A');
  assert.equal(B.store.txAll().find((x) => x.id === tx.id).lot, 'L-TEST');
  assert.equal(A.events.length - evA, 1, 'bản sao thay đổi của chính mình không làm vẽ lại thêm lần nữa');
  assert.equal(A.store.txAll().find((x) => x.id === tx.id).createdBy, 'user-a', 'người tạo do máy chủ ghi được bổ sung');

  await B.store.deleteTx([tx.id]);
  await tick(); await A.store.idle();
  assert.ok(!A.store.txAll().some((x) => x.id === tx.id), 'máy A thấy giao dịch bị máy B xóa');

  await A.store.saveSettings({ plantName: 'Xưởng chung', operator: 'An', theme: 'light' });
  await tick(); await B.store.idle();
  assert.equal(B.store.settings.plantName, 'Xưởng chung');
  assert.notEqual(B.store.settings.operator, 'An', 'người thao tác là tùy chọn riêng của từng máy');
  assert.equal(srv.db.settings.operator, undefined);

  await A.store.closeShared();
  assert.equal(A.store.settings.plantName, 'KovaNano', 'trở về dữ liệu trên máy');
  assert.equal(A.store.settings.operator, 'An', 'giữ tùy chọn riêng mới nhất');
});

test('lỗi khi ghi lên máy chủ: không đổi số liệu; ghi dở dang thì tải lại', async () => {
  const srv = server();
  const A = await device(true);
  await A.store.openShared(srv.adapter());
  await A.store.copyLocalToShared();

  const failing = await device(false);
  let mode = 'deny';
  await failing.store.openShared(srv.adapter({
    fail: () => {
      if (mode === 'deny') return Object.assign(new Error('Tài khoản của bạn không có quyền thực hiện thao tác này.'), { code: '42501' });
      if (mode === 'partial') return Object.assign(new Error('Mất kết nối giữa chừng'), { partial: true });
      return null;
    },
  }));
  const tankId = failing.store.tanks()[0].id;
  const n = failing.store.txAll().length;
  const name = failing.store.tank(tankId).name;
  await assert.rejects(failing.store.addTx({ type: 'usage', tankId, ts: new Date().toISOString(), qtyKg: 1 }), /không có quyền/);
  assert.equal(failing.store.txAll().length, n);
  await assert.rejects(failing.store.saveTank({ ...failing.store.tank(tankId), name: 'Không lưu' }), /không có quyền/);
  assert.equal(failing.store.tank(tankId).name, name);

  const loads = srv.calls.filter((c) => c === 'load').length;
  mode = 'partial';
  await assert.rejects(failing.store.addTx({ type: 'usage', tankId, ts: new Date().toISOString(), qtyKg: 1 }), /giữa chừng/);
  assert.equal(srv.calls.filter((c) => c === 'load').length, loads + 1, 'tải lại sau khi ghi dở dang');
});

test('kho chung đã có dữ liệu thì không chép đè dữ liệu trên máy', async () => {
  const srv = server();
  const A = await device(true);
  await A.store.openShared(srv.adapter());
  await A.store.copyLocalToShared();
  const B = await device(true);
  await B.store.openShared(srv.adapter());
  await assert.rejects(B.store.copyLocalToShared(), /đã có dữ liệu/);
});
