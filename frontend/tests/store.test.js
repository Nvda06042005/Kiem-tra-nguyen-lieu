/*
 * Kiểm thử trạng thái dữ liệu trên trang (js/store.js) với máy chủ giả lập theo đúng cách API thật làm:
 * nhận kế hoạch ghi dạng dòng (M.planRows), ghi trong một lần, trả về dòng chuẩn kèm phiên bản,
 * phát thay đổi cho mọi máy đang mở trang (kể cả máy vừa ghi) theo thứ tự ghi.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const M = require('../js/dbmap.js');

const scripts = ['calc.js', 'dbmap.js', 'store.js'].map((file) => fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'));
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const clone = (o) => JSON.parse(JSON.stringify(o));
const KINDS = ['materials', 'tanks', 'tx'];
const ALLOWED = {
  materials: ['id', 'code', 'name', 'density', 'lead_time_days', 'safety_days', 'note', 'extra'],
  tanks: ['id', 'code', 'name', 'material_id', 'location', 'note', 'shape', 'geometry', 'max_fill_pct', 'low_pct', 'crit_pct', 'dead_volume_l', 'ref_height_mm', 'extra'],
  tx: ['id', 'tank_id', 'type', 'ts', 'qty_kg', 'qty_l', 'measured_kg', 'density', 'unit', 'height_mm', 'volume_l', 'input', 'material_id', 'material_name',
    'lot', 'supplier', 'doc_no', 'batch_no', 'product', 'reason', 'operator', 'note', 'created_ms', 'extra'],
};

function device() {
  const context = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext('window = globalThis', context);
  scripts.forEach((script) => vm.runInContext(script, context));
  const store = context.KN.store;
  const events = [];
  store.on((e) => events.push(e));
  return { store, events };
}

/** Máy chủ giả lập: bảng theo dòng (tên cột SQL), 26 bồn tạo sẵn như migration 005. */
function server() {
  const db = { materials: new Map(), tanks: new Map(), tx: new Map(), settings: {} };
  let version = 26;
  const subs = new Set();
  const calls = [];
  const bodies = [];
  for (let i = 101; i <= 126; i++) {
    const code = [112, 124, 126].includes(i) ? 'FM' + i : String(i);
    db.tanks.set('t' + code, {
      id: 't' + code, code, name: 'Bồn ' + code, material_id: null, location: '', note: '', shape: 'vcyl',
      geometry: { D: 1200, H: 1500, L: 2000, W: 1000, bottom: 'flat', coneH: 300, coneD: 0, dishZ: 0, heads: 'flat', headZ: 0, table: [] },
      max_fill_pct: 95, low_pct: 20, crit_pct: 10, dead_volume_l: 0, ref_height_mm: 0, extra: { createdAt: 1, updatedAt: 1 },
    });
  }
  const rowsOf = () => ({ materials: [...db.materials.values()], tanks: [...db.tanks.values()], tx: [...db.tx.values()] });

  function write(body, user) {
    const rows = { materials: [], tanks: [], tx: [] };
    const deleted = { materials: [], tanks: [], tx: [] };
    const part = (k) => body[k] || {};
    for (const id of part('tx').delete || []) if (db.tx.delete(id)) deleted.tx.push(id);
    for (const id of part('tanks').delete || []) {
      for (const [xid, r] of db.tx) if (r.tank_id === id) { db.tx.delete(xid); deleted.tx.push(xid); }
      if (db.tanks.delete(id)) deleted.tanks.push(id);
    }
    for (const id of part('materials').delete || []) {
      for (const t of db.tanks.values()) if (t.material_id === id) { t.material_id = null; rows.tanks.push(clone(t)); }
      if (db.materials.delete(id)) deleted.materials.push(id);
    }
    for (const kind of KINDS) {
      for (const op of ['insert', 'update']) {
        for (const row of part(kind)[op] || []) {
          for (const key of Object.keys(row)) if (!ALLOWED[kind].includes(key)) throw Object.assign(new Error(`Cột "${key}" không có trong bảng`), { status: 422 });
          const old = db[kind].get(row.id);
          if (kind === 'tx' && op === 'insert' && old) throw Object.assign(new Error('Giao dịch này đã được lưu'), { status: 409 });
          const saved = { ...clone(row) };
          if (kind === 'tx') Object.assign(saved, { created_by: old ? old.created_by : user.id, inserted_at: old ? old.inserted_at : new Date().toISOString() });
          db[kind].set(row.id, saved);
          rows[kind].push(clone(saved));
        }
      }
    }
    let settings = null;
    if (body.settings) { db.settings = clone(body.settings); settings = clone(db.settings); }
    version += KINDS.reduce((n, k) => n + rows[k].length + deleted[k].length, 0) + (settings ? 1 : 0);
    return { version, by: { id: user.id, name: user.name }, rows, deleted, settings };
  }

  function broadcast(change, delay) {
    for (const s of subs) setTimeout(() => s.onChange(clone(change)), delay);
  }

  /** Kết nối của một máy. opts: { user, delay (ms trước khi phát thay đổi), reject(body) → lỗi } */
  function adapter(opts = {}) {
    const user = opts.user || { id: 'u-' + Math.random().toString(36).slice(2, 8), name: 'Người dùng' };
    return {
      async load() {
        calls.push('load');
        return { version, settings: clone(db.settings), ...M.fromRows(clone(rowsOf())) };
      },
      async apply(plan) {
        calls.push('apply');
        const body = JSON.parse(JSON.stringify(M.planRows(plan))); // đúng nội dung gửi qua mạng
        bodies.push(body);
        if (opts.reject) { const e = opts.reject(body); if (e) throw e; }
        const change = write(body, user);
        broadcast(change, opts.delay || 0);
        return { version: change.version, by: change.by, rows: M.fromRows(change.rows), deleted: change.deleted, settings: change.settings };
      },
      watch(onChange, onResync, currentVersion) {
        const s = { onChange: (evt) => onChange({ ...evt, rows: M.fromRows(evt.rows) }), onResync };
        subs.add(s);
        // "hello": phiên bản trên máy chủ khác phiên bản trang đang có → tải lại
        setTimeout(() => { if (currentVersion() !== version) onResync(); }, 0);
        return () => subs.delete(s);
      },
    };
  }
  return { db, adapter, calls, bodies, get version() { return version; }, external(fn) { fn(db); version += 1; for (const s of subs) setTimeout(() => s.onResync(), 0); } };
}

const material = { code: 'NL01', name: 'Nhựa PU', density: 1.1, leadTimeDays: 5, safetyDays: 2 };

test('chưa kết nối máy chủ thì không ghi được; mở kết nối thì có 26 bồn tạo sẵn', async () => {
  const { store } = device();
  await assert.rejects(store.saveMaterial(material), /Chưa kết nối máy chủ/);
  assert.equal(store.connected, false);
  const srv = server();
  await store.open(srv.adapter());
  assert.equal(store.connected, true);
  assert.equal(store.tanks().length, 26);
  assert.equal(store.tanksSorted()[0].code, '101');
  assert.equal(store.serverVersion, 26);
  assert.equal(store.tank('t101').D, 1200);
});

test('hai máy: ghi trên máy A hiện ngay trên máy B, số liệu khớp; máy A không bị nháy khi nhận lại thay đổi của chính mình', async () => {
  const srv = server();
  const A = device();
  const B = device();
  await A.store.open(srv.adapter({ user: { id: 'ua', name: 'Ca sáng' } }));
  await B.store.open(srv.adapter({ user: { id: 'ub', name: 'Ca chiều' } }));
  await tick();

  const m = await A.store.saveMaterial(material);
  await A.store.saveTank({ ...A.store.tank('t101'), materialId: m.id, location: 'Khu A' });
  const x = await A.store.addTx({ type: 'measure', tankId: 't101', ts: new Date(Date.now() - 3600e3).toISOString(), measuredKg: 500 });
  await A.store.addTx({ type: 'usage', tankId: 't101', ts: new Date(Date.now() - 600e3).toISOString(), qtyKg: 120, unit: 'kg' });
  // dòng chuẩn từ máy chủ: người tạo giao dịch
  assert.equal(A.store.txAll().find((t) => t.id === x.id).createdBy, 'ua');
  const aEvents = A.events.length;
  await tick(20);
  assert.equal(A.events.length, aEvents, 'nhận lại thay đổi của chính mình không phát sự kiện mới');

  assert.equal(B.store.materials().length, 1);
  assert.equal(B.store.tank('t101').materialId, m.id);
  assert.equal(B.store.txAll().length, 2);
  assert.ok(B.events.some((e) => e.type === 'remote'));
  const ma = A.store.metrics('t101');
  const mb = B.store.metrics('t101');
  assert.equal(mb.balanceKg, 380);
  assert.equal(ma.balanceKg, mb.balanceKg);
  assert.equal(B.store.serverVersion, srv.version);
  // nội dung gửi lên đúng tên cột, không có cột do máy chủ ghi
  for (const body of srv.bodies) for (const kind of KINDS) for (const row of [...((body[kind] || {}).insert || []), ...((body[kind] || {}).update || [])]) {
    assert.ok(!('demo' in row) && !('created_by' in row) && !('inserted_at' in row));
  }
});

test('ghi cùng lúc: thay đổi của máy khác đến sau kết quả ghi của mình vẫn hội tụ về đúng dữ liệu máy chủ', async () => {
  const srv = server();
  const A = device();
  const B = device();
  // máy chủ phát thay đổi của B chậm (B ghi trước, A ghi sau nhưng nhận kết quả của mình trước)
  await A.store.open(srv.adapter({ user: { id: 'ua', name: 'A' } }));
  await B.store.open(srv.adapter({ user: { id: 'ub', name: 'B' }, delay: 30 }));
  await tick();
  await B.store.saveTank({ ...B.store.tank('t102'), name: 'Bồn của B' });
  await A.store.saveTank({ ...A.store.tank('t102'), name: 'Bồn của A' });
  assert.equal(A.store.tank('t102').name, 'Bồn của A');
  await tick(60);
  assert.equal(srv.db.tanks.get('t102').name, 'Bồn của A');
  assert.equal(A.store.tank('t102').name, 'Bồn của A');
  assert.equal(B.store.tank('t102').name, 'Bồn của A');
});

test('máy chủ từ chối (xung đột, không có quyền): số liệu trên trang giữ nguyên; xung đột thì tải lại', async () => {
  const srv = server();
  const A = device();
  let reject = null;
  await A.store.open(srv.adapter({ reject: (body) => reject && reject(body) }));
  await tick();
  reject = () => Object.assign(new Error('Tài khoản chỉ xem không ghi được dữ liệu.'), { status: 403 });
  await assert.rejects(A.store.saveMaterial(material), /chỉ xem/);
  assert.equal(A.store.materials().length, 0);

  const loads = srv.calls.filter((c) => c === 'load').length;
  reject = () => Object.assign(new Error('Bồn hoặc nguyên liệu liên quan không còn'), { status: 409 });
  await assert.rejects(A.store.addTx({ type: 'measure', tankId: 't103', ts: new Date().toISOString(), measuredKg: 10 }), /không còn/);
  assert.equal(A.store.txAll().length, 0);
  await A.store.idle();
  assert.equal(srv.calls.filter((c) => c === 'load').length, loads + 1, 'xung đột → tải lại toàn bộ');
});

test('xóa bồn kéo theo giao dịch; xóa nguyên liệu đang gán thì báo lỗi trước khi gửi', async () => {
  const srv = server();
  const A = device();
  const B = device();
  await A.store.open(srv.adapter());
  await B.store.open(srv.adapter());
  await tick();
  const m = await A.store.saveMaterial(material);
  await A.store.saveTank({ ...A.store.tank('t104'), materialId: m.id });
  await A.store.addTx({ type: 'measure', tankId: 't104', ts: new Date().toISOString(), measuredKg: 50 });
  const applies = srv.calls.filter((c) => c === 'apply').length;
  await assert.rejects(A.store.deleteMaterial(m.id), /đang được gán/);
  assert.equal(srv.calls.filter((c) => c === 'apply').length, applies);
  await A.store.deleteTank('t104');
  assert.equal(srv.db.tx.size, 0);
  await tick(20);
  assert.equal(B.store.tank('t104'), null);
  assert.equal(B.store.txAll().length, 0);
});

test('thông số dùng chung: chỉ gửi khóa dùng chung; máy khác nhận và tính lại', async () => {
  const srv = server();
  const A = device();
  const B = device();
  await A.store.open(srv.adapter());
  await B.store.open(srv.adapter());
  await tick();
  await A.store.saveSettings({ plantName: 'Xưởng Bình Dương', avgWindowDays: 30, operator: 'không gửi', theme: 'light' });
  const body = srv.bodies[srv.bodies.length - 1];
  assert.deepEqual(Object.keys(body), ['settings']);
  assert.equal(body.settings.plantName, 'Xưởng Bình Dương');
  assert.ok(!('operator' in body.settings) && !('theme' in body.settings));
  await tick(20);
  assert.equal(B.store.settings.avgWindowDays, 30);
  assert.ok(B.events.some((e) => e.type === 'remote' && e.settings));
});

test('khôi phục file sao lưu của bản cũ: bỏ giao dịch mẫu và tùy chọn riêng từng máy, ghi trong một lần', async () => {
  const srv = server();
  const A = device();
  await A.store.open(srv.adapter());
  await tick();
  const backup = {
    app: 'KovaNano-TMS', schema: 3, exportedAt: '2026-12-01T00:00:00.000Z',
    settings: { plantName: 'Cũ', operator: 'Ai đó', theme: 'dark', demoActive: true, legacyDismissed: true, lastBackupAt: '2026-11-01' },
    materials: [{ id: 'm1', code: 'NL1', name: 'Dầu', density: 0.9 }],
    tanks: [{ id: 'tA', code: 'A1', shape: 'vcyl', D: 1000, H: 1000, materialId: 'm1' }],
    tx: [
      { id: 'x1', tankId: 'tA', type: 'measure', ts: '2026-11-30T01:00:00.000Z', measuredKg: 300, createdAt: 1 },
      { id: 'x2', tankId: 'tA', type: 'usage', ts: '2026-11-30T05:00:00.000Z', qtyKg: 20, createdAt: 2, demo: true },
      { id: 'x3', tankId: 'khong-co', type: 'usage', ts: '2026-11-30T06:00:00.000Z', qtyKg: 5, createdAt: 3 },
    ],
  };
  const applies = srv.calls.filter((c) => c === 'apply').length;
  const r = await A.store.importData(backup);
  assert.deepEqual({ ...r }, { materials: 1, tanks: 1, tx: 1, dropped: 1, demo: 1 });
  assert.equal(srv.calls.filter((c) => c === 'apply').length, applies + 1);
  assert.equal(srv.db.tanks.size, 1);
  assert.deepEqual([...srv.db.tx.keys()], ['x1']);
  assert.equal(srv.db.settings.plantName, 'Cũ');
  assert.ok(!('operator' in srv.db.settings) && !('demoActive' in srv.db.settings));
  assert.equal(A.store.metrics('tA').balanceKg, 300);
});

test('thay đổi ngoài API (sửa bằng SQL) → máy chủ báo tải lại; đăng xuất thì xóa dữ liệu khỏi trang', async () => {
  const srv = server();
  const A = device();
  await A.store.open(srv.adapter());
  await tick();
  srv.external((db) => { db.tanks.get('t105').name = 'Sửa trong SQL Editor'; });
  await tick(20);
  await A.store.idle();
  assert.equal(A.store.tank('t105').name, 'Sửa trong SQL Editor');
  await A.store.close();
  assert.equal(A.store.connected, false);
  assert.equal(A.store.tanks().length, 0);
  await assert.rejects(A.store.saveTank({ code: 'X1', shape: 'vcyl', D: 1000, H: 1000 }), /Chưa kết nối máy chủ/);
});

test('loại bồn lưu trong cột extra: kể cả cỡ tự nhập (10m3), máy khác thấy đúng; bỏ chọn hoặc giá trị lạ thì xóa trường', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  await store.saveTank({ ...store.tank('t117'), models: ['10m3'] });
  assert.deepEqual(srv.db.tanks.get('t117').extra.models, ['10m3']);
  const other = device();
  await other.store.open(srv.adapter());
  assert.deepEqual(clone(other.store.tank('t117').models), ['10m3']);
  await store.saveTank({ ...store.tank('t117'), models: ['6m3', '20m3'] });
  assert.deepEqual(srv.db.tanks.get('t117').extra.models, ['6m3'], 'một bồn chỉ có một loại; thêm bồn thì dùng addTank');
  await store.saveTank({ ...store.tank('t117'), models: ['khong-co'] });
  assert.ok(!('models' in srv.db.tanks.get('t117').extra));
  assert.ok(!('models' in store.tank('t117')));
  await store.saveTank({ ...store.tank('t118'), models: [] });
  assert.ok(!('models' in srv.db.tanks.get('t118').extra));
});

test('ngưỡng cảnh báo và nhóm giám sát lưu trong cột extra: máy khác thấy đúng; báo dưới ngưỡng / gần hết 5%', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  const C = require('../js/calc.js');
  assert.equal(C.tankGroup(store.tank('t101')), 'liquid');
  await store.saveTank({ ...store.tank('t114'), alert: { on: true, kg: '2000', unit: 't' }, group: 'solid' });
  assert.deepEqual(srv.db.tanks.get('t114').extra.alert, { on: true, kg: 2000, unit: 't' });
  assert.equal(srv.db.tanks.get('t114').extra.group, 'solid');
  const other = device();
  await other.store.open(srv.adapter());
  assert.deepEqual(other.store.tank('t114').alert, { on: true, kg: 2000, unit: 't' });
  assert.equal(C.tankGroup(other.store.tank('t114')), 'solid');
  assert.ok(C.inGroup(other.store.tank('t114'), 'solid') && !C.inGroup(other.store.tank('t114'), 'liquid'));
  // Bồn 114 (1,696 m³, tỉ trọng 1): đo 1.500 kg → dưới ngưỡng 2 tấn; đo 50 kg (≈ 2,9%) → gần hết
  const at = (min) => new Date(Date.now() - min * 60e3).toISOString();
  await store.addTx({ type: 'measure', tankId: 't114', ts: at(30), measuredKg: 1500, heightMm: 0, density: 1 });
  assert.equal(store.metrics('t114').status, 'low');
  await store.addTx({ type: 'measure', tankId: 't114', ts: at(10), measuredKg: 50, heightMm: 0, density: 1 });
  assert.equal(store.metrics('t114').status, 'critical');
  // Tắt cảnh báo → không báo mức thấp; nhóm lạ thì bỏ trường (về nhóm theo mã bồn)
  await store.saveTank({ ...store.tank('t114'), alert: { on: false, kg: 2000, unit: 't' }, group: 'khac' });
  assert.equal(store.metrics('t114').status, 'ok');
  assert.ok(!('group' in srv.db.tanks.get('t114').extra));
  assert.equal(C.tankGroup(store.tank('t114')), 'liquid');
  assert.equal(C.tankGroup({ code: '214' }), 'solid');
  assert.equal(C.tankGroup({ code: '208' }), 'pasti');
  assert.ok(C.inGroup({ code: '208' }, 'liquid'), 'nhóm chất lỏng gồm cả bồn pasti');
});

test('loại bồn (lỏng / bột / tote / phuy) lưu trong cột extra: máy khác thấy đúng; giá trị lạ thì bỏ trường', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  const C = require('../js/calc.js');
  assert.equal(C.tankKind(store.tank('t101')), 'liquid');
  await store.saveTank({ ...store.tank('t101'), kind: 'drum' });
  assert.equal(srv.db.tanks.get('t101').extra.kind, 'drum');
  const other = device();
  await other.store.open(srv.adapter());
  assert.equal(C.tankKind(other.store.tank('t101')), 'drum');
  await store.saveTank({ ...store.tank('t101'), kind: 'khac' });
  assert.ok(!('kind' in srv.db.tanks.get('t101').extra));
  assert.equal(C.tankKind(store.tank('t101')), 'liquid', 'về loại tự theo hình bồn / nhóm');
});

test('bật / tắt dùng bồn lưu trong cột extra: máy khác thấy ngay; bật lại thì bỏ trường; máy chủ từ chối thì giữ như cũ', async () => {
  const srv = server();
  const a = device();
  const b = device();
  let refuse = null;
  await a.store.open(srv.adapter({ reject: () => refuse }));
  await b.store.open(srv.adapter());
  const applies = () => srv.calls.filter((c) => c === 'apply').length;
  const extra = () => srv.db.tanks.get('t103').extra;

  // Tắt: chỉ gửi đúng dòng bồn đó, các trường khác giữ nguyên
  const before = clone(srv.db.tanks.get('t103'));
  await a.store.setTankActive('t103', false);
  assert.equal(extra().active, false);
  assert.equal(applies(), 1);
  const sent = srv.bodies.at(-1);
  assert.deepEqual(sent.tanks.update.map((r) => r.id), ['t103']);
  assert.ok(!sent.tx && !sent.materials && !sent.settings, 'không đụng giao dịch, nguyên liệu, thông số');
  const after = clone(srv.db.tanks.get('t103'));
  assert.deepEqual({ ...after, extra: 0 }, { ...before, extra: 0 });
  assert.equal(a.store.metrics('t103').status, 'off');
  await tick(20);
  assert.equal(b.store.tank('t103').active, false, 'máy B thấy ngay');
  assert.equal(b.store.metrics('t103').status, 'off');
  assert.equal(b.store.metrics('t104').status, 'nodata', 'bồn khác không đổi');

  // Tắt lần nữa (máy khác đã tắt trước): không ghi gì
  await b.store.setTankActive('t103', false);
  assert.equal(applies(), 1);

  // Máy chủ từ chối → trên trang vẫn như cũ
  refuse = Object.assign(new Error('Tài khoản chỉ xem'), { status: 403 });
  await assert.rejects(a.store.setTankActive('t103', true), /chỉ xem/);
  assert.equal(a.store.metrics('t103').status, 'off');
  refuse = null;

  // Bật lại: bỏ hẳn trường active
  await a.store.setTankActive('t103', true);
  assert.ok(!('active' in extra()) && !('active' in a.store.tank('t103')));
  await tick(20);
  assert.equal(b.store.metrics('t103').status, 'nodata');
  await assert.rejects(a.store.setTankActive('khong-co', false), /Không tìm thấy bồn/);
});

test('bồn không dùng: sửa cấu hình giữ trạng thái tắt, kích thước chưa hợp lệ vẫn tắt được; phiếu Nạp / Xuất nhắc chọn đúng bồn', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  const at = (min) => new Date(Date.now() - min * 60e3).toISOString();
  await store.addTx({ type: 'measure', tankId: 't103', ts: at(30), measuredKg: 500, heightMm: 0, density: 1 });
  const warn = (tx) => store.checkTx({ tankId: 't103', ts: at(5), ...tx });
  assert.ok(!/không dùng/.test(warn({ type: 'usage', qtyKg: 10 }).warnings.join(' ')));

  await store.setTankActive('t103', false);
  assert.equal(store.metrics('t103').balanceKg, 500, 'tồn kho giữ nguyên');
  for (const tx of [{ type: 'usage', qtyKg: 10 }, { type: 'refill', qtyKg: 10 }]) {
    const r = warn(tx);
    assert.equal(r.errors.length, 0, 'vẫn ghi được, chỉ nhắc');
    assert.match(r.warnings.join(' '), /Bồn 103 đang tắt \(không dùng\)/);
  }
  // Đo mức, điều chỉnh: việc kiểm kê bình thường của bồn đang tắt → không nhắc
  for (const tx of [{ type: 'measure', measuredKg: 400, heightMm: 0 }, { type: 'adjust', qtyKg: -5 }]) assert.ok(!/không dùng/.test(warn(tx).warnings.join(' ')), tx.type);

  // Sửa cấu hình: không đổi ô "Sử dụng bồn" thì vẫn tắt; gạt bật trong form thì dùng lại
  await store.saveTank({ ...store.tank('t103'), kind: 'tote' });
  assert.equal(srv.db.tanks.get('t103').extra.active, false);
  await store.saveTank({ ...store.tank('t103'), active: true });
  assert.ok(!('active' in srv.db.tanks.get('t103').extra), 'đang dùng thì không lưu cờ');
  await store.saveTank({ ...store.tank('t103'), active: false });
  assert.equal(store.metrics('t103').status, 'off');

  // Bồn có kích thước chưa hợp lệ: nút gạt không bắt sửa kích thước trước
  srv.external((db) => { db.tanks.get('t104').geometry.D = 0; });
  await tick(20);
  await assert.rejects(store.saveTank({ ...store.tank('t104'), active: false }));
  await store.setTankActive('t104', false);
  assert.equal(srv.db.tanks.get('t104').extra.active, false);

  // File sao lưu giữ trạng thái không dùng
  const file = clone(store.exportData());
  await store.setTankActive('t103', true);
  await store.importData(file);
  assert.equal(srv.db.tanks.get('t103').extra.active, false);
  assert.equal(store.metrics('t103').status, 'off');
  assert.equal(store.metrics('t103').balanceKg, 500);
});

/** Máy chủ có mã 117 gồm 2 bồn (6m3 và 20m3), như dữ liệu thật: kích thước mặc định, chưa có phần riêng của từng bồn. */
function pairServer(patch) {
  const srv = server();
  Object.assign(srv.db.tanks.get('t117').extra, { models: ['6m3', '20m3'] }, patch);
  return srv;
}
const ago = (min) => new Date(Date.now() - min * 60e3).toISOString();
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test('mã gồm 2 bồn: mỗi bồn một sổ riêng — đo mức, nạp, xuất, điều chỉnh của bồn nào chỉ đổi bồn đó, trên mọi máy', async () => {
  const srv = pairServer();
  const a = device();
  const b = device();
  await a.store.open(srv.adapter());
  await b.store.open(srv.adapter());
  const applies = () => srv.calls.filter((c) => c === 'apply').length;
  const sorted = a.store.tanksSorted();
  assert.equal(a.store.tanks().length, 26, 'trong cơ sở dữ liệu vẫn 26 mã');
  assert.equal(sorted.length, 27, 'trên trang là 27 bồn');
  assert.deepEqual(clone(sorted.filter((t) => t.code === '117').map((t) => [t.id, t.partName])), [['t117~1', '6m3'], ['t117~2', '20m3']]);
  const at117 = sorted.findIndex((t) => t.code === '117');
  assert.deepEqual(clone(sorted.map((t) => t.code).slice(at117 - 1, at117 + 3)), ['116', '117', '117', '118'], 'hai bồn của một mã đứng cạnh nhau, đúng thứ tự số');
  assert.ok(a.store.tanksSorted().every((t) => a.store.metrics(t.id).status === 'nodata'));

  await a.store.addTx({ type: 'measure', tankId: 't117~1', ts: ago(50), measuredKg: 4000, density: 1 });
  await a.store.addTx({ type: 'measure', tankId: 't117~2', ts: ago(49), measuredKg: 9000, density: 1.2 });
  await a.store.addTx({ type: 'refill', tankId: 't117~1', ts: ago(40), qtyKg: 500 });
  await a.store.addTx({ type: 'usage', tankId: 't117~2', ts: ago(30), qtyKg: 1000 });
  await a.store.addTx({ type: 'adjust', tankId: 't117~2', ts: ago(20), qtyKg: -100 });
  await a.store.addTx({ type: 'refill', tankId: 't118', ts: ago(10), qtyKg: 100 });
  await tick(20);
  for (const { store } of [a, b]) {
    const [m1, m2] = [store.metrics('t117~1'), store.metrics('t117~2')];
    assert.deepEqual([m1.balanceKg, m2.balanceKg], [4500, 7900]);
    assert.deepEqual([m1.density, m2.density], [1, 1.2], 'tỉ trọng theo lần đo của từng bồn');
    near(m1.pct, (4500 / 6000) * 100, 1e-3);
    near(m2.pct, (7900 / 1.2 / 20000) * 100, 1e-3);
    assert.deepEqual([store.txOfTank('t117~1').length, store.txOfTank('t117~2').length], [2, 3]);
    assert.deepEqual(clone(store.ledgers(['t117~1', 't117~2'], '2020-01-01', '2020-01-01').total.length), 1);
  }
  // Trong cơ sở dữ liệu: phiếu ghi theo mã (tank_id) kèm bồn thứ mấy; mã một bồn thì không có
  const rows = [...srv.db.tx.values()];
  assert.deepEqual(rows.map((r) => [r.tank_id, (r.extra || {}).part]), [['t117', 1], ['t117', 2], ['t117', 1], ['t117', 2], ['t117', 2], ['t118', undefined]]);
  assert.ok(rows.every((r) => !('use' in r.extra) && !('capL' in r.extra)));
  // Dòng sổ, bồn của từng giao dịch
  const idx = a.store.rowIndex();
  assert.equal(a.store.txAll().length, 6);
  assert.deepEqual(clone(a.store.txAll().map((x) => [a.store.tankOf(x).id, idx.get(x).after])), [['t117~1', 4000], ['t117~2', 9000], ['t117~1', 4500], ['t117~2', 8000], ['t117~2', 7900], ['t118', 100]]);

  // Giới hạn theo từng bồn: bồn 6m3 không nhận nổi 2 tấn nữa, bồn 20m3 thì được; xuất quá tồn của riêng bồn đó thì chặn
  assert.match(a.store.checkTx({ type: 'refill', tankId: 't117~1', ts: ago(5), qtyKg: 2000 }).errors.join(), /Vượt dung tích/);
  assert.equal(a.store.checkTx({ type: 'refill', tankId: 't117~2', ts: ago(5), qtyKg: 2000 }).errors.length, 0);
  assert.equal(a.store.checkTx({ type: 'usage', tankId: 't117', part: 2, ts: ago(5), qtyKg: 5000 }).errors.length, 0, 'tankId của mã kèm part cũng được');
  await assert.rejects(a.store.addTx({ type: 'usage', tankId: 't117~1', ts: ago(5), qtyKg: 5000 }), /vượt tồn/);
  // Xóa phiếu đo của bồn 20m3 → chỉ kiểm tra và tính lại bồn 20m3
  const meas = a.store.txOfTank('t117~2')[0];
  assert.match(a.store.checkDelete([meas.id]), /tồn bồn 117 \(20m3\) bị âm/);
  const n = applies();
  await a.store.deleteTx(a.store.txOfTank('t117~2').slice(1).map((x) => x.id));
  assert.equal(applies(), n + 1);
  assert.deepEqual([a.store.metrics('t117~1').balanceKg, a.store.metrics('t117~2').balanceKg], [4500, 9000]);
  // id của mã → bồn đang dùng đầu tiên; cấu hình của mã lấy bằng codeOf / tank
  assert.equal(a.store.unit('t117').id, 't117~1');
  assert.equal(a.store.codeOf('t117~2'), a.store.tank('t117'));
  assert.deepEqual([a.store.tank('t117~3'), a.store.tank('t118~2'), a.store.metrics('khong-co')], [null, null, null]);
  // Xóa theo mã khi mã có nhiều bồn: không rõ là bồn nào → từ chối. Xóa từng bồn: bồn còn lại giữ nguyên; bồn cuối cùng thì xóa mã
  await assert.rejects(a.store.deleteTank('t117'), /Mã 117 vừa được thêm hoặc xóa bồn/);
  const k = applies();
  await a.store.deleteTank('t117~1');
  assert.equal(applies(), k + 1, 'một lần ghi');
  await tick(20);
  for (const { store } of [a, b]) {
    assert.equal(store.tanksSorted().length, 26);
    assert.deepEqual([store.metrics('t117').balanceKg, store.tank('t117').models[0], store.tank('t117').partNo], [9000, '20m3', 2]);
    assert.equal(store.unit('t117~2').id, 't117', 'liên kết cũ của bồn còn lại vẫn mở đúng');
    assert.equal(store.unit('t117~1'), null);
  }
  await a.store.deleteTank('t117');
  assert.equal(a.store.tanksSorted().length, 25);
  assert.ok([...srv.db.tx.values()].every((r) => r.tank_id === 't118'));
  await assert.rejects(a.store.deleteTank('t117'), /Không tìm thấy bồn/);
});

test('mã gồm 2 bồn: bật / tắt, ngưỡng cảnh báo, kích thước lưu riêng từng bồn; kích thước ghi cùng kết quả đo trong một lần', async () => {
  const srv = pairServer({ alert: { on: true, kg: 300, unit: 'kg' } });
  const { store } = device();
  let refuse = null;
  await store.open(srv.adapter({ reject: () => refuse }));
  const C = require('../js/calc.js');
  const extra = () => clone(srv.db.tanks.get('t117').extra);
  const applies = () => srv.calls.filter((c) => c === 'apply').length;
  const status = () => ['t117~1', 't117~2'].map((id) => store.metrics(id).status);

  // Tắt bồn 6m3: chỉ ghi dòng bồn; bồn 20m3 vẫn dùng; kích thước của mã không đổi
  const geo = clone(srv.db.tanks.get('t117').geometry);
  let n = applies();
  await store.setTankActive('t117~1', false);
  assert.equal(applies(), n + 1);
  const sent = srv.bodies.at(-1);
  assert.deepEqual(sent.tanks.update.map((r) => r.id), ['t117']);
  assert.ok(!sent.tx && !sent.materials && !sent.settings);
  assert.deepEqual(extra().parts.map((p) => p.off === true), [true, false]);
  assert.ok(!('active' in extra()) && !('alert' in extra()));
  assert.deepEqual(extra().parts.map((p) => p.alert.kg), [300, 300], 'ngưỡng chung từ trước giữ cho cả hai bồn');
  assert.deepEqual(clone(srv.db.tanks.get('t117').geometry), geo);
  assert.deepEqual(status(), ['off', 'nodata']);
  // Bấm lại trạng thái đang có: không ghi gì; máy chủ từ chối → giữ như cũ
  n = applies();
  await store.setTankActive('t117~1', false);
  assert.equal(applies(), n);
  refuse = Object.assign(new Error('Tài khoản chỉ xem'), { status: 403 });
  await assert.rejects(store.setTankActive('t117~2', false), /chỉ xem/);
  refuse = null;
  assert.deepEqual(status(), ['off', 'nodata']);
  await store.setTankActive('t117~2', false);
  assert.equal(extra().active, false);
  await store.setTankActive('t117', true);
  assert.ok(!('active' in extra()) && extra().parts.every((p) => !('off' in p)));

  // Ngưỡng riêng: lưu như một bồn bình thường, bồn kia giữ nguyên
  await store.saveTank({ ...store.tank('t117~2'), alert: { on: true, kg: 5000, unit: 'kg' } });
  assert.deepEqual(extra().parts.map((p) => p.alert.kg), [300, 5000]);

  // Đo mức bồn 20m3 kèm thể tích, đường kính thật: một lần ghi; phiếu lỗi thì không đổi gì
  const u = store.tank('t117~2');
  const sized = C.resizeTank(u, 2400, 20500);
  const s = C.sheetMass(20.5, 2.4, 100, 1.3, 4.4); // bồn 20m3 cao 4,4 m, đo 100 cm → còn 340 cm
  const tx = { type: 'measure', tankId: 't117~2', ts: ago(1), density: 1.3, measuredKg: s.kg, volumeL: s.paintM3 * 1000, input: { mode: 'sheet', V: 20.5, D: 2.4, H: 4.4, hCm: 100, density: 1.3 } };
  await assert.rejects(store.addMeasure({ ...tx, ts: new Date(Date.now() + 3600e3).toISOString() }, sized), /tương lai/);
  assert.ok(!('D' in extra().parts[1]), 'kết quả đo lỗi → bồn giữ nguyên');
  n = applies();
  await store.addMeasure(tx, sized);
  assert.equal(applies(), n + 1, 'một lần ghi');
  assert.deepEqual(extra().parts, [{ n: 1, alert: { on: true, kg: 300, unit: 'kg' } }, { n: 2, capL: 20500, D: 2400, alert: { on: true, kg: 5000, unit: 'kg' } }]);
  const m = store.metrics('t117~2');
  near(m.capL, 20500, 0.1);
  near(m.balanceKg, s.kg);
  near(m.heightMm, m.geo.maxH - 1000, 2);
  assert.equal(store.metrics('t117~1').hasData, false, 'bồn 6m3 chưa đo');
  // Xuất tới dưới ngưỡng của bồn 20m3: chỉ bồn đó báo
  await store.addTx({ type: 'usage', tankId: 't117~2', ts: ago(0), qtyKg: s.kg - 4000 });
  assert.deepEqual(status(), ['nodata', 'low']);

  // Sửa cấu hình chung của mã không đụng phần riêng; file sao lưu cũng giữ
  const parts = extra().parts;
  await store.saveTank({ ...store.tank('t117'), group: 'solid' });
  assert.deepEqual(extra().parts, parts);
  assert.deepEqual(clone(store.unitsOf(store.tank('t117')).map(C.tankGroup)), ['solid', 'solid']);
  const file = clone(store.exportData());
  await store.setTankActive('t117~2', false);
  await store.importData(file);
  assert.deepEqual(extra().parts, parts);
  assert.deepEqual(status(), ['nodata', 'low']);
  // Máy khác vừa đổi mã thành một bồn → báo rõ, không ghi nhầm
  await assert.rejects(store.saveTank({ ...store.tank('t117~1'), codeId: 't118', code: '118' }), /Mã 118 vừa được thêm hoặc xóa bồn/);
  await assert.rejects(store.setTankActive('t118~2', false), /Không tìm thấy bồn/);
});

test('mã gồm 2 bồn: phiếu cũ ghi chung cho cả mã về đúng bồn mà không sửa cơ sở dữ liệu', async () => {
  const srv = pairServer({ parts: [{ off: true }, { capL: 20000, D: 2400 }] });
  const row = (id, type, min, o, extra = {}) => srv.db.tx.set(id, { id, tank_id: 't117', type, ts: ago(min), density: 1, created_ms: 1, extra, ...o });
  row('o1', 'measure', 90, { measured_kg: 9000, volume_l: 9000, input: { mode: 'sheet', density: 1, parts: [{ name: '6m3', V: 6, D: 1.9, hCm: 100, kg: 2000 }, { name: '20m3', V: 20, D: 2.4, hCm: 300, kg: 7000 }] } });
  row('o2', 'usage', 80, { qty_kg: 500 }, { use: '20m3', capL: 20000 });
  row('o3', 'refill', 70, { qty_kg: 100 });
  const before = clone([...srv.db.tx.values()]);
  const { store } = device();
  await store.open(srv.adapter());
  assert.deepEqual([store.metrics('t117~1').balanceKg, store.metrics('t117~2').balanceKg], [2100, 6500]);
  assert.equal(store.txAll().length, 4, 'phiếu đo cả hai bồn hiện thành hai dòng');
  assert.equal(store.txOfTank('t117~1')[1].shared, true);
  // Ghi phiếu mới, bật lại bồn 6m3: phiếu cũ trong cơ sở dữ liệu giữ nguyên, không đổi bồn
  await store.addTx({ type: 'usage', tankId: 't117~1', ts: ago(1), qtyKg: 50 });
  await store.setTankActive('t117~1', true);
  assert.deepEqual([store.metrics('t117~1').balanceKg, store.metrics('t117~2').balanceKg], [2050, 6500]);
  assert.deepEqual(clone(before.map((r) => srv.db.tx.get(r.id))), before);
  assert.equal(store.exportData().tx.length, 4);
  // Xóa phiếu đo cả hai bồn → mất ở cả hai bồn (nên bị chặn khi tồn của một bồn thành âm)
  assert.match(store.checkDelete(['o1']), /bị âm/);
});

test('thêm / sửa / xóa từng bồn trong một mã: mỗi việc một lần ghi, bồn khác giữ nguyên, máy khác thấy ngay', async () => {
  const srv = server();
  const a = device();
  const b = device();
  let refuse = null;
  await a.store.open(srv.adapter({ reject: () => refuse }));
  await b.store.open(srv.adapter());
  const { store } = a;
  const C = require('../js/calc.js');
  const extra = () => clone(srv.db.tanks.get('t103').extra);
  const applies = () => srv.calls.filter((c) => c === 'apply').length;
  const made = (V, D, o) => ({ ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, D, V * 1000), models: [C.sizeModel(V)], ...o });
  const brief = (st) => clone(st.unitsOf(st.codeOf('t103')).map((t) => [t.id, t.partName, st.metrics(t.id).hasData ? st.metrics(t.id).balanceKg : null]));
  await store.saveTank({ ...store.tank('t103'), models: ['2m3'], alert: { on: true, kg: 90, unit: 'kg' } });
  await store.addTx({ type: 'measure', tankId: 't103', ts: ago(90), measuredKg: 900, density: 1 });
  await store.addTx({ type: 'usage', tankId: 't103', ts: ago(80), qtyKg: 100 });
  await tick(20);
  const before = clone([...srv.db.tx.values()]);
  const open = b.store.tank('t103'); // máy B đang mở hộp thoại của bồn 103 lúc mã còn một bồn

  // Thêm bồn 10m3: chỉ ghi dòng bồn; phiếu cũ trong cơ sở dữ liệu không đổi và vẫn là của bồn cũ
  let n = applies();
  const id = await store.addTank('t103', made(10, 0, { alert: { on: true, kg: 500, unit: 'kg' }, active: true }));
  assert.equal(id, 't103~2');
  assert.equal(applies(), n + 1);
  const sent = srv.bodies.at(-1);
  assert.deepEqual(sent.tanks.update.map((r) => r.id), ['t103']);
  assert.ok(!sent.tx && !sent.materials && !sent.settings);
  assert.deepEqual(clone([...srv.db.tx.values()]), before);
  assert.deepEqual(extra().parts.map((p) => [p.n, p.alert.kg]), [[1, 90], [2, 500]]);
  await tick(20);
  for (const st of [store, b.store]) assert.deepEqual(brief(st), [['t103~1', '2m3', 800], ['t103~2', '10m3', null]]);

  // Máy B ghi phiếu, lưu cấu hình, xóa theo hộp thoại cũ → báo rõ, không ghi nhầm vào bồn nào
  n = applies();
  const stale = { type: 'usage', tankId: 't103', ts: ago(5), qtyKg: 10 };
  assert.match(b.store.checkTx(stale).errors.join(), /Mã 103 vừa có thêm bồn/);
  await assert.rejects(b.store.addTx(stale), /Mã 103 vừa có thêm bồn/);
  await assert.rejects(b.store.saveTank({ ...open, models: ['7m3'] }), /Mã 103 vừa được thêm hoặc xóa bồn/);
  await assert.rejects(b.store.deleteTank('t103'), /Mã 103 vừa được thêm hoặc xóa bồn/);
  assert.equal(applies(), n);

  // Mỗi bồn một sổ; thêm tiếp tote (đưa id của một bồn trong mã cũng được)
  await store.addTx({ type: 'refill', tankId: 't103~2', ts: ago(60), qtyKg: 4000 });
  assert.equal(await store.addTank('t103~2', made(1, 0, { models: ['tote'] })), 't103~3');
  await store.addTx({ type: 'refill', tankId: 't103~3', ts: ago(50), qtyKg: 300 });
  assert.deepEqual(brief(store), [['t103~1', '2m3', 800], ['t103~2', '10m3', 4000], ['t103~3', 'Tote', 300]]);
  assert.equal(store.tanksSorted().length, 28);

  // Sửa 10m3 thành 14m3: tồn (kg) giữ nguyên, chỉ % đổi; bồn khác không đổi
  near(store.metrics('t103~2').pct, 40, 1e-3);
  const u = store.tank('t103~2');
  await store.saveTank({ ...C.resizeTank(u, 2200, 14000), models: ['14m3'] });
  near(store.metrics('t103~2').pct, (4000 / 14000) * 100, 1e-3);
  assert.deepEqual(brief(store), [['t103~1', '2m3', 800], ['t103~2', '14m3', 4000], ['t103~3', 'Tote', 300]]);
  assert.deepEqual(extra().parts.map((p) => [p.capL, p.D]), [[1696.46, 1200], [14000, 2200], [1000, undefined]]);
  // Đổi mã bồn ở form của một bồn: đổi cho cả mã; trùng mã khác thì từ chối
  await assert.rejects(store.saveTank({ ...store.tank('t103~2'), code: '104' }), /Mã bồn "104" đã tồn tại/);
  await assert.rejects(store.saveTank({ ...store.tank('t103~2'), shape: 'vcyl', D: 0, H: 0, capL: 0, models: [] }), /Bồn 103/);

  // Máy chủ từ chối xóa → mọi thứ như cũ
  refuse = Object.assign(new Error('Tài khoản chỉ xem'), { status: 403 });
  await assert.rejects(store.deleteTank('t103~2'), /chỉ xem/);
  refuse = null;
  assert.deepEqual(brief(store), [['t103~1', '2m3', 800], ['t103~2', '14m3', 4000], ['t103~3', 'Tote', 300]]);

  // Xóa bồn giữa cùng phiếu của nó, trong một lần ghi; bồn khác và phiếu của chúng giữ nguyên
  n = applies();
  await store.deleteTank('t103~2');
  assert.equal(applies(), n + 1);
  assert.deepEqual(srv.bodies.at(-1).tx.delete.length, 1);
  await tick(20);
  for (const st of [store, b.store]) assert.deepEqual(brief(st), [['t103~1', '2m3', 800], ['t103~3', 'Tote', 300]]);
  assert.deepEqual(clone(before.map((r) => srv.db.tx.get(r.id))), before);
  // Bồn thêm sau không nhận số của bồn còn phiếu; file sao lưu giữ đủ các bồn
  assert.equal(await store.addTank('t103', made(0.2, 0, { models: ['phuy'] })), 't103~4');
  const file = clone(store.exportData());
  const parts = extra().parts;
  await store.deleteTank('t103~4');
  await store.importData(file);
  assert.deepEqual(extra().parts, parts);
  assert.deepEqual(brief(store), [['t103~1', '2m3', 800], ['t103~3', 'Tote', 300], ['t103~4', 'Phuy', null]]);

  // Xóa dần tới bồn cuối: mã lại như bồn thường, cảnh báo của bồn còn lại giữ nguyên; xóa nốt thì hết mã
  await store.deleteTank('t103~4');
  await store.deleteTank('t103~3');
  assert.ok(['parts', 'basePart', 'oldNames'].every((k) => !(k in extra())));
  assert.deepEqual([extra().alert.kg, store.metrics('t103').balanceKg, store.tanksSorted().length], [90, 800, 26]);
  await store.addTx({ type: 'usage', tankId: 't103', ts: ago(1), qtyKg: 50 });
  assert.equal(store.metrics('t103').balanceKg, 750);
  await store.deleteTank('t103');
  assert.equal(store.codeOf('t103'), null);
  assert.equal(srv.db.tx.size, 0);
  await assert.rejects(store.addTank('t103', made(6)), /Không tìm thấy mã bồn/);
});

test('bồn chưa có đường kính (VD bồn 600 mới thêm): nhập ở phiếu Đo mức hoặc nút Sửa là có; xóa trống thì lại chưa có', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  const C = require('../js/calc.js');
  const tank = () => store.tanks().find((t) => t.code === '600');
  const state = () => [tank().D, tank().noD === true, srv.db.tanks.get(tank().id).extra.noD === true, Math.round(store.geoOf(tank()).capacityL)];
  await store.saveTank({ ...store.TANK_DEFAULTS, ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 0, 75000), code: '600', models: ['75m3'] });
  assert.deepEqual(state(), [4217, true, true, 75000]);
  // Sửa mục khác (nguyên cấu hình, hoặc chỉ vài trường) thì vẫn là chưa có đường kính
  await store.saveTank({ ...tank(), alert: { on: true, kg: 500, unit: 'kg' } });
  await store.saveTank({ id: tank().id, location: 'Xưởng bột' });
  assert.deepEqual(state(), [4217, true, true, 75000]);
  assert.equal(C.heightKnown(tank()), false);

  await store.addMeasure({ type: 'measure', tankId: tank().id, ts: new Date().toISOString(), measuredKg: 20000, density: 0.6 }, C.resizeTank(tank(), 3900, 75000));
  assert.deepEqual(state(), [3900, false, false, 75000]);
  assert.ok(store.metrics(tank().id).heightMm > 0);
  await store.saveTank({ ...C.resizeTank(tank(), 4000, 74000), models: ['75m3'] });
  assert.deepEqual(state(), [4000, false, false, 74000]);
  await store.saveTank({ ...C.resizeTank(tank(), 0, 75000), models: ['75m3'] });
  assert.deepEqual(state(), [4217, true, true, 75000]);
});

test('chiều cao bồn: lưu vào cột ref_height_mm; mã gồm nhiều bồn lưu ở từng bồn; đo mức, bật / tắt, ngưỡng cảnh báo không làm mất', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  const C = require('../js/calc.js');
  const row = () => srv.db.tanks.get('t103');
  await store.saveTank({ ...C.resizeTank(store.tank('t103'), 0, 2100), models: ['2m3'], refHeightMm: 1850 });
  assert.deepEqual([row().ref_height_mm, row().extra.noD, 'refHeightMm' in row().extra], [1850, true, false]);
  await store.addMeasure({ type: 'measure', tankId: 't103', ts: ago(5), measuredKg: 56.52, density: 1 }, C.resizeTank(store.tank('t103'), 1200, 2100)); // 3,14 × 0,6² × 0,05 m
  await store.saveTank({ ...store.tank('t103'), alert: { on: true, kg: 90, unit: 'kg' } });
  await store.setTankActive('t103', false);
  await store.setTankActive('t103', true);
  assert.deepEqual([row().ref_height_mm, row().geometry.D], [1850, 1200]);
  near(store.metrics('t103').heightMm, 50, 0.01); // đo trống 180 cm ở bồn cao 185 cm

  // Thêm một bồn nữa vào mã: chiều cao của từng bồn nằm ở parts, máy khác đọc ra đúng
  await store.addTank('t103', { ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 0, 10000), models: ['10m3'], refHeightMm: 2650 });
  assert.deepEqual([row().ref_height_mm, clone(row().extra.parts).map((p) => p.H)], [0, [1850, 2650]]);
  const b = device();
  await b.store.open(srv.adapter());
  assert.deepEqual(clone(b.store.unitsOf(b.store.tank('t103')).map(C.tankHeight)), [1850, 2650]);
  await b.store.deleteTank('t103~1');
  assert.deepEqual([row().ref_height_mm, 'parts' in row().extra], [2650, false]);
});

test('bảng đo bồn: lưu kích thước bồn mới cùng kết quả đo trong MỘT lần ghi; bồn chưa gán nguyên liệu dùng tỉ trọng lần đo', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  const t = store.tank('t101');
  assert.equal(store.densityOf(t), 1, 'chưa đo lần nào → 1 kg/L');
  const C = require('../js/calc.js');
  const fitted = { ...C.fitVcyl(t, 1900, 6650), refHeightMm: 2350 }; // thể tích, đường kính, chiều cao bồn nhập trong bảng đo
  const s = C.sheetMass(6.65, 1.9, 0.5, 1.3, 2.35); // còn 234,5 cm
  const tx = { type: 'measure', tankId: 't101', ts: new Date(Date.now() - 60e3).toISOString(), density: 1.3, measuredKg: s.kg, volumeL: s.paintM3 * 1000, heightMm: 0, input: { mode: 'sheet', V: 6.65, D: 1.9, H: 2.35, hCm: 0.5, density: 1.3 } };
  // Theo cấu hình cũ (1,7 m³) số đo vượt dung tích; xem trước với kích thước mới thì hợp lệ
  assert.match(store.checkTx(tx).errors.join(' '), /vượt dung tích/);
  assert.equal(store.checkTx(tx, { tank: fitted }).errors.length, 0);
  const applies = srv.calls.filter((c) => c === 'apply').length;
  await store.addMeasure(tx, fitted);
  assert.equal(srv.calls.filter((c) => c === 'apply').length, applies + 1, 'một lần ghi');
  assert.equal(srv.db.tanks.get('t101').geometry.D, 1900);
  assert.ok(Math.abs(store.geoOf(store.tank('t101')).capacityL - 6650) < 0.1);
  const saved = [...srv.db.tx.values()].find((x) => x.tank_id === 't101');
  assert.equal(saved.density, 1.3);
  assert.deepEqual(saved.input, { mode: 'sheet', V: 6.65, D: 1.9, H: 2.35, hCm: 0.5, density: 1.3 });
  assert.equal(Number(srv.db.tanks.get('t101').ref_height_mm), 2350);
  // Tồn = khối lượng đo; quy đổi lít theo tỉ trọng của lần đo (bồn chưa gán nguyên liệu)
  assert.equal(store.densityOf(store.tank('t101')), 1.3);
  const m = store.metrics('t101');
  assert.ok(Math.abs(s.kg - 8638.991725) < 1e-6, '3,14 × 0,95 × 0,95 × 2,345 × 1,3 tấn');
  assert.ok(Math.abs(m.balanceKg - s.kg) < 1e-6);
  assert.ok(Math.abs(m.volL - s.kg / 1.3) < 1e-6);
  assert.ok(m.pct > 99 && m.pct <= 100);
  // Lỗi ở kết quả đo → không ghi gì, kích thước bồn giữ nguyên
  const bad = { ...tx, ts: new Date(Date.now() + 3600e3).toISOString() };
  await assert.rejects(store.addMeasure(bad, C.fitVcyl(t, 2000, 7000)), /tương lai/);
  assert.equal(srv.db.tanks.get('t101').geometry.D, 1900);
});

test('sửa đường kính / chiều cao bồn: phiếu Đo mức bằng bảng đã ghi của bồn tính lại trong CÙNG lần ghi, máy khác thấy số mới', async () => {
  const srv = server();
  const A = device();
  const B = device();
  await A.store.open(srv.adapter());
  await B.store.open(srv.adapter());
  const C = require('../js/calc.js');
  const sheet = (h, H, D = 1.274, den = 1) => {
    const s = C.sheetMass(2.1, D, h, den, H);
    return { type: 'measure', tankId: 't104', density: den, measuredKg: Math.round(s.tons * 1e6) / 1000, volumeL: Math.round(s.paintM3 * 1e6) / 1000,
      heightMm: Math.round(s.leftCm * 1e4) / 1000, input: { mode: 'sheet', V: 2.1, D, H, hCm: h, density: den } };
  };
  // Bồn 104 loại 2m3: Ø 1,274 m cao 1,85 m; đo 100 cm, tỉ trọng 1 → 1.082,997 kg; nạp 500 kg sau đó
  await A.store.saveTank({ ...C.resizeTank(A.store.tank('t104'), 1274, 2100), models: ['2m3'], refHeightMm: 1850 });
  await A.store.addTx({ ...sheet(100, 1.85), ts: ago(30) });
  await A.store.addTx({ type: 'refill', tankId: 't104', ts: ago(20), qtyKg: 500, unit: 'kg' });
  await A.store.addTx({ type: 'measure', tankId: 't105', ts: ago(25), measuredKg: 300 });
  assert.equal(A.store.metrics('t104').balanceKg, 1582.997);
  const measureRow = () => [...srv.db.tx.values()].find((x) => x.tank_id === 't104' && x.type === 'measure');
  const applies = () => srv.calls.filter((c) => c === 'apply').length;

  // Sửa mục khác (ngưỡng cảnh báo): không tính lại
  await A.store.saveTank({ ...A.store.tank('t104'), alert: { on: true, kg: 90, unit: 'kg' } });
  assert.equal(A.store.lastRecalc(), 0);
  assert.equal(Number(measureRow().measured_kg), 1082.997);

  // Sửa chiều cao 1,85 → 1,9 m (nút Sửa): phiếu đo tính lại — còn 90 cm — ghi cùng lần lưu bồn; phiếu nạp, bồn khác giữ nguyên
  const n0 = applies();
  await A.store.saveTank({ ...A.store.tank('t104'), refHeightMm: 1900 });
  assert.equal(applies(), n0 + 1, 'một lần ghi');
  assert.equal(A.store.lastRecalc(), 1);
  assert.deepEqual([Number(measureRow().measured_kg), Number(measureRow().volume_l), Number(measureRow().height_mm), measureRow().input.H, measureRow().input.hCm],
    [1146.703, 1146.703, 900, 1.9, 100]);
  assert.equal(A.store.metrics('t104').balanceKg, 1646.703);
  assert.equal(A.store.metrics('t105').balanceKg, 300);
  await tick(20);
  assert.equal(B.store.metrics('t104').balanceKg, 1646.703, 'máy khác thấy số mới');
  assert.equal(B.store.txAll().find((x) => x.tankId === 't104' && x.type === 'measure').input.H, 1.9);

  // Lưu kết quả đo kèm chiều cao mới (ô Chiều cao bồn của phiếu Đo mức): phiếu đo cũ tính lại theo 2 m, phiếu mới lưu đúng số nhập
  const n1 = applies();
  await A.store.addMeasure({ ...sheet(150, 2), ts: ago(10) }, { ...A.store.tank('t104'), refHeightMm: 2000 });
  assert.equal(applies(), n1 + 1, 'một lần ghi');
  assert.equal(A.store.lastRecalc(), 1);
  const rows = [...srv.db.tx.values()].filter((x) => x.tank_id === 't104' && x.type === 'measure').sort((a, b) => a.ts.localeCompare(b.ts));
  assert.deepEqual(rows.map((x) => [Number(x.measured_kg), x.input.H]), [[1274.115, 2], [Math.round(C.sheetMass(2.1, 1.274, 150, 1, 2).tons * 1e6) / 1000, 2]]);
  assert.equal(A.store.lastRecalc(), 1);

  // Kết quả đo lỗi → không ghi gì: kích thước bồn, phiếu cũ giữ nguyên
  await assert.rejects(A.store.addMeasure({ ...sheet(150, 2.2), ts: new Date(Date.now() + 3600e3).toISOString() }, { ...A.store.tank('t104'), refHeightMm: 2200 }), /tương lai/);
  assert.equal(Number(srv.db.tanks.get('t104').ref_height_mm), 2000);
  assert.equal(Number(measureRow().measured_kg), 1274.115);
  // Xóa đường kính (chưa có): chưa đủ số thì phiếu giữ nguyên
  await A.store.saveTank({ ...C.resizeTank(A.store.tank('t104'), 0, 2100), models: ['2m3'] });
  assert.equal(A.store.lastRecalc(), 0);
  assert.equal(Number(measureRow().measured_kg), 1274.115);
});

test('ánh xạ dòng: planRows/fromRows giữ nguyên dữ liệu qua máy chủ', () => {
  const tx = { id: 'x1', tankId: 't1', type: 'refill', ts: '2026-12-16T01:02:03.456Z', qtyKg: 12.345678, unit: 'kg', lot: 'L01', createdAt: 1765846923456, demo: true, custom: { a: 1 } };
  const plan = { materials: { insert: [], update: [], delete: ['m9'] }, tanks: { insert: [], update: [], delete: [] }, tx: { insert: [tx], update: [], delete: [] }, settings: { plantName: 'X', theme: 'dark' } };
  const body = M.planRows(plan);
  assert.deepEqual(Object.keys(body).sort(), ['materials', 'settings', 'tx']);
  assert.deepEqual(body.materials, { delete: ['m9'] });
  assert.deepEqual(body.settings, { plantName: 'X' });
  const row = body.tx.insert[0];
  assert.equal(row.created_ms, 1765846923456);
  assert.equal(row.qty_kg, 12.345678);
  assert.deepEqual(row.extra, { custom: { a: 1 } });
  assert.ok(!('demo' in row));
  const back = M.fromRows({ tx: [{ ...row, created_by: 'u1', inserted_at: '2026-12-16T01:02:04.000Z' }] }).tx[0];
  assert.equal(back.createdBy, 'u1');
  assert.equal(back.createdAt, tx.createdAt);
  assert.equal(M.canon('tx', back), M.canon('tx', tx));
});

test('quy cách nạp lưu trong cột extra của mã: máy khác thấy đúng; phiếu nạp theo kg ghi kèm số phuy và quy cách lúc nạp', async () => {
  const srv = pairServer();
  const { store } = device();
  await store.open(srv.adapter());
  const C = require('../js/calc.js');
  const other = device();
  await other.store.open(srv.adapter());

  // Bồn 101: 1 phuy = 200 kg — số dạng chữ, số phuy một pallet (per) lưu trước khi bỏ pallet thì chuẩn lại
  await store.saveTank({ ...store.tank('t101'), pack: { type: 'phuy', kg: '200', per: 4 } });
  assert.deepEqual(srv.db.tanks.get('t101').extra.pack, { type: 'phuy', kg: 200 });
  await tick();
  assert.deepEqual(C.packOf(other.store.tank('t101')), { type: 'phuy', kg: 200 });

  // Phiếu nạp 590 kg của 3 phuy (cân thực tế): qty_kg, unit, input đi qua máy chủ nguyên vẹn; tồn kho theo số kg thật
  await store.addTx({ type: 'refill', tankId: 't101', ts: ago(5), qtyKg: 590, qtyL: 590, density: 1, unit: 'kg', input: { mode: 'pack', n: 3, type: 'phuy', kg: 200 } });
  const row = [...srv.db.tx.values()].find((r) => r.tank_id === 't101');
  assert.deepEqual([row.qty_kg, row.unit, row.input], [590, 'kg', { mode: 'pack', n: 3, type: 'phuy', kg: 200 }]);
  await tick();
  const x = other.store.txOfTank('t101')[0];
  assert.deepEqual(C.txPack(x), { type: 'phuy', kg: 200, items: 3, totalKg: 600, even: false });
  assert.equal(other.store.metrics('t101').balanceKg, 590);
  // Đổi quy cách sau đó: phiếu cũ vẫn là 3 phuy × 200 kg
  await store.saveTank({ ...store.tank('t101'), pack: { type: 'tote', kg: 1000 } });
  assert.equal(C.txPack(store.txOfTank('t101')[0]).totalKg, 600);
  // Chọn "Không" hoặc giá trị lạ → bỏ hẳn trường
  await store.saveTank({ ...store.tank('t101'), pack: undefined });
  assert.ok(!('pack' in srv.db.tanks.get('t101').extra));
  await store.saveTank({ ...store.tank('t101'), pack: { type: 'bao', kg: 25 } });
  assert.ok(!('pack' in srv.db.tanks.get('t101').extra));

  // Mã gồm 2 bồn (117): quy cách của cả mã, sửa ở bồn nào cũng vậy; các phần riêng của từng bồn giữ nguyên
  const parts = clone(srv.db.tanks.get('t117').extra.models);
  await store.saveTank({ ...store.tank('t117~2'), pack: { type: 'phuy', kg: 180 } });
  const extra = srv.db.tanks.get('t117').extra;
  assert.deepEqual(extra.pack, { type: 'phuy', kg: 180 });
  assert.deepEqual(extra.models, parts);
  assert.deepEqual(['t117~1', 't117~2'].map((id) => C.packOf(store.tank(id)).kg), [180, 180]);
  await tick();
  assert.deepEqual(['t117~1', 't117~2'].map((id) => C.packOf(other.store.tank(id)).kg), [180, 180]);
});

test('bồn Jumbo (bao jumbo): đếm bao ghi như phiếu đo, lưu kèm quy cách bao jumbo trong MỘT lần ghi; nạp theo số bao', async () => {
  const srv = server();
  const { store } = device();
  await store.open(srv.adapter());
  const C = require('../js/calc.js');
  const other = device();
  await other.store.open(srv.adapter());

  // Bồn 103 thành Jumbo: sức chứa xưởng tự nhập (10 m³), không có đường kính, chiều cao
  await store.saveTank(C.resizeTank({ ...store.tank('t103'), shape: 'vcyl', bottom: 'flat', models: ['jumbo'], refHeightMm: 0 }, 0, 10000));
  const t = store.tank('t103');
  assert.deepEqual(clone([C.tankModels(t), C.tankKind(t), C.bagTank(t), C.tankHeight(t), !!t.noD]), [['jumbo'], 'jumbo', true, 0, true]);
  near(store.geoOf(t).capacityL, 10000, 0.1);
  assert.deepEqual(srv.db.tanks.get('t103').extra.models, ['jumbo']);

  // Đếm bao: 3 bao × 1.000 kg + 250 kg bao dở = 3.250 kg; kg mỗi bao lưu vào quy cách nạp trong cùng lần ghi
  const kg = C.bagMass(3, 1000, 250);
  const tx = { type: 'measure', tankId: 't103', ts: ago(10), density: store.densityOf(t), measuredKg: kg, volumeL: kg, heightMm: 0, input: { mode: 'bags', n: 3, kg: 1000, rest: 250 } };
  assert.deepEqual(clone(store.checkTx(tx).errors), []);
  const applies = srv.calls.filter((c) => c === 'apply').length;
  await store.addMeasure(tx, { ...store.tank('t103'), pack: { type: 'jumbo', kg: 1000 } });
  assert.equal(srv.calls.filter((c) => c === 'apply').length, applies + 1, 'một lần ghi');
  assert.deepEqual(srv.db.tanks.get('t103').extra.pack, { type: 'jumbo', kg: 1000 });
  const row = [...srv.db.tx.values()].find((r) => r.tank_id === 't103');
  assert.deepEqual([row.type, row.measured_kg, row.input], ['measure', 3250, { mode: 'bags', n: 3, kg: 1000, rest: 250 }]);
  await tick();
  const m = other.store.metrics('t103');
  assert.equal(m.balanceKg, 3250);
  near(m.pct, 32.5, 1e-3); // 3.250 kg ÷ tỉ trọng 1 ÷ 10.000 L (thân bồn lưu tới 0,01 mm nên dung tích lệch vài mL)
  assert.deepEqual(C.txBags(other.store.txOfTank('t103')[0]), { n: 3, kg: 1000, rest: 250, totalKg: 3250 });
  assert.deepEqual(C.packOf(other.store.tank('t103')), { type: 'jumbo', kg: 1000 });

  // Nạp 2 bao jumbo = 2.000 kg: phiếu ghi số bao và quy cách lúc nạp
  await store.addTx({ type: 'refill', tankId: 't103', ts: ago(5), qtyKg: 2000, qtyL: 2000, density: 1, unit: 'kg', input: { mode: 'pack', n: 2, type: 'jumbo', kg: 1000 } });
  assert.equal(store.metrics('t103').balanceKg, 5250);
  assert.deepEqual(C.txPack(store.txOfTank('t103').find((x) => x.type === 'refill')), { type: 'jumbo', kg: 1000, items: 2, totalKg: 2000, even: true });

  // Đếm nhiều hơn sức chứa → không ghi, lỗi chỉ chỗ sửa (thể tích ở nút Sửa)
  const over = { ...tx, ts: ago(1), measuredKg: 12000, volumeL: 12000, input: { mode: 'bags', n: 12, kg: 1000, rest: 0 } };
  assert.match(store.checkTx(over).errors.join(' '), /Số bao đếm được nhiều hơn sức chứa của bồn \(thể tích 10(\.000)? m³.*nút Sửa/);
  // Phiếu đo kiểu khác vẫn báo như cũ
  assert.match(store.checkTx({ ...over, input: { mode: 'mass', value: 12000 } }).errors.join(' '), /Giá trị đo vượt dung tích bồn/);
});
