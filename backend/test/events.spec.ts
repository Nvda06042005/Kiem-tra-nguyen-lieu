import { adminToken, call, describeDb, makeUser, openEvents, plan, rows, sql, startApp, Started } from './harness';
import { InventoryService } from '../src/inventory/inventory.service';

describeDb('kênh cập nhật tức thì (Server-Sent Events)', () => {
  let s: Started;
  let admin: string;
  beforeAll(async () => {
    s = await startApp('kovanano_events', { CHANGE_WATCH_SECONDS: '1', EVENTS_HEARTBEAT_SECONDS: '1' });
    admin = await adminToken(s.base);
  });
  afterAll(async () => s?.close());

  it('cần đăng nhập', async () => {
    const r = await fetch(`${s.base}/api/events`);
    expect(r.status).toBe(401);
    expect((await fetch(`${s.base}/api/data/version`)).status).toBe(401);
  });

  it('máy khác nhận ngay các dòng vừa ghi, kể cả giao dịch bị xóa theo bồn', async () => {
    const op = await makeUser(s.base, admin, 'ca.dem', 'operator', 'Ca đêm');
    const watcher = await openEvents(s.base, admin);
    expect(watcher.status).toBe(200);
    const hello = await watcher.waitFor((e) => e.event === 'hello');
    expect(typeof hello.data.version).toBe('number');

    const r = await call(s.base, 'POST', '/api/data/apply', plan({ tx: { insert: [rows.tx('e1', 't101')] } }), op.token);
    const change = await watcher.waitFor((e) => e.event === 'change' && e.data.version === r.body.version);
    expect(change.data.by).toEqual({ id: op.id, name: 'Ca đêm' });
    expect(change.data.rows.tx[0]).toMatchObject({ id: 'e1', created_by: op.id });

    const del = await call(s.base, 'POST', '/api/data/apply', plan({ tanks: { delete: ['t101'] } }), op.token);
    const gone = await watcher.waitFor((e) => e.event === 'change' && e.data.version === del.body.version);
    expect(gone.data.deleted).toEqual({ materials: [], tanks: ['t101'], tx: ['e1'] });
    watcher.close();
  });

  it('thay đổi lớn → báo tải lại; thay đổi bằng SQL ngoài API → báo tải lại', async () => {
    const watcher = await openEvents(s.base, admin);
    await watcher.waitFor((e) => e.event === 'hello');
    const many = Array.from({ length: 450 }, (_, i) => rows.tx(`b${i}`, 't102', { created_ms: 1765846800000 + i }));
    const r = await call(s.base, 'POST', '/api/data/apply', plan({ tx: { insert: many } }), admin);
    expect(r.status).toBe(200);
    await watcher.waitFor((e) => e.event === 'resync' && e.data.version === r.body.version);

    await sql(s.url, "update kovanano_tanks set name = 'Sửa trong SQL Editor' where id = 't103'");
    const ext = await watcher.waitFor((e) => e.event === 'resync' && e.data.version > r.body.version, 6000);
    expect(ext.data.version).toBeGreaterThan(r.body.version);
    watcher.close();
  });

  it('ghi qua API sau khi sửa SQL vẫn báo các máy tải bù cả hai thay đổi', async () => {
    const inventory = s.moduleRef.get(InventoryService);
    inventory.onModuleDestroy(); // Kiểm tra tình huống giữa hai lượt dò thay đổi ngoài API.
    const watcher = await openEvents(s.base, admin);
    try {
      await watcher.waitFor((e) => e.event === 'hello');
      await sql(s.url, "update kovanano_tanks set name = 'Bồn sửa trong SQL' where id = 't104'");
      const write = await call(s.base, 'POST', '/api/data/apply', plan({ tx: { insert: [rows.tx('mixed1', 't105')] } }), admin);
      expect(write.status).toBe(200);
      await watcher.waitFor((e) => e.event === 'resync' && e.data.version === write.body.version);
      const check = await call(s.base, 'GET', '/api/data/version', undefined, admin);
      expect(check.body).toEqual({ version: write.body.version });
      const snapshot = await call(s.base, 'GET', '/api/data', undefined, admin);
      expect(snapshot.body.tanks).toEqual(expect.arrayContaining([expect.objectContaining({ id: 't104', name: 'Bồn sửa trong SQL' })]));
      expect(snapshot.body.tx).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'mixed1' })]));
    } finally {
      watcher.close();
      inventory.onApplicationBootstrap();
    }
  });

  it('khóa tài khoản thì kênh của tài khoản đó bị ngắt kèm lý do', async () => {
    const u = await makeUser(s.base, admin, 'bi.khoa', 'viewer');
    const watcher = await openEvents(s.base, u.token);
    await watcher.waitFor((e) => e.event === 'hello');
    await call(s.base, 'PATCH', `/api/users/${u.id}`, { is_active: false }, admin);
    const bye = await watcher.waitFor((e) => e.event === 'bye');
    expect(bye.data.reason).toMatch(/khóa/);
    for (let i = 0; i < 50 && !watcher.isClosed(); i += 1) await new Promise((r) => setTimeout(r, 20));
    expect(watcher.isClosed()).toBe(true);
  });

  it('giữ kết nối bằng nhịp ping', async () => {
    const res = await fetch(`${s.base}/api/events`, { headers: { Authorization: `Bearer ${admin}` } });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const deadline = Date.now() + 4000;
    while (!text.includes(': ping') && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    expect(text).toContain(': ping');
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    await reader.cancel();
  });
});
