import { adminToken, call, describeDb, makeUser, plan, rows, sql, startApp, Started } from './harness';

describeDb('dữ liệu kho: đọc toàn bộ và ghi kế hoạch thay đổi', () => {
  let s: Started;
  let admin: string;
  let op: { id: string; token: string };
  let viewer: { id: string; token: string };
  beforeAll(async () => {
    s = await startApp('kovanano_inventory');
    admin = await adminToken(s.base);
    op = await makeUser(s.base, admin, 'van.hanh', 'operator', 'Lê Vận Hành');
    viewer = await makeUser(s.base, admin, 'chi.xem', 'viewer');
  });
  afterAll(async () => s?.close());

  it('đọc toàn bộ: 37 bồn tạo sẵn, số là số JSON, cột do máy chủ ghi', async () => {
    const r = await call(s.base, 'GET', '/api/data', undefined, viewer.token);
    expect(r.status).toBe(200);
    expect(r.body.tanks).toHaveLength(37);
    expect(r.body.materials).toEqual([]);
    expect(r.body.tx).toEqual([]);
    expect(r.body.settings).toEqual({});
    expect(typeof r.body.version).toBe('number');
    const t = r.body.tanks.find((x: { id: string }) => x.id === 't101');
    expect(t).toMatchObject({ code: '101', shape: 'vcyl', max_fill_pct: 95, low_pct: 20, crit_pct: 10, material_id: null });
    expect(t.extra.models).toEqual(['2m3']); // loại bồn (migration 006) đi kèm cột extra
    expect(typeof t.updated_at).toBe('string');
  });

  it('nhân viên vận hành ghi nguyên liệu, bồn, giao dịch trong một lần; nhận lại dòng chuẩn từ máy chủ', async () => {
    const before = (await call(s.base, 'GET', '/api/data', undefined, viewer.token)).body.version;
    const r = await call(s.base, 'POST', '/api/data/apply', plan({
      materials: { insert: [rows.material('m1', 'NL01')] },
      tanks: { update: [rows.tank('t101', '101', { material_id: 'm1', name: 'Bồn nhựa' })] },
      tx: { insert: [rows.tx('x1', 't101', { qty_kg: 123.456789, input: { mode: 'mass', value: 5 } }), rows.tx('x2', 't101', { type: 'measure', qty_kg: null, measured_kg: 0 })] },
    }), op.token);
    expect(r.status).toBe(200);
    expect(r.body.by).toEqual({ id: op.id, name: 'Lê Vận Hành' });
    expect(r.body.rows.materials[0]).toMatchObject({ id: 'm1', density: 1.05, updated_by: op.id });
    expect(r.body.rows.tanks[0]).toMatchObject({ id: 't101', material_id: 'm1', name: 'Bồn nhựa' });
    const x1 = r.body.rows.tx.find((x: { id: string }) => x.id === 'x1');
    expect(x1).toMatchObject({ qty_kg: 123.456789, created_ms: 1765846800000, created_by: op.id, input: { mode: 'mass', value: 5 }, ts: '2026-12-16T01:00:00.000Z' });
    expect(typeof x1.inserted_at).toBe('string');
    expect(r.body.version).toBeGreaterThan(0);

    const snap = await call(s.base, 'GET', '/api/data', undefined, viewer.token);
    expect(snap.body.tx).toHaveLength(2);
    expect(snap.body.version).toBe(r.body.version);
    // mọi dòng nhật ký của lần ghi này mang đúng người ghi (bồn 101 tạo sẵn lúc migration thì không có người ghi)
    const audit = await sql<{ actor: string | null; n: number }>(s.url, 'select actor, count(*)::int as n from kovanano_audit where id > $1 group by actor', [before]);
    expect(audit).toEqual([{ actor: op.id, n: 4 }]);
  });

  it('người chỉ xem không ghi được; thông số dùng chung chỉ quản trị viên đổi', async () => {
    const v = await call(s.base, 'POST', '/api/data/apply', plan({ tx: { insert: [rows.tx('x9', 't101')] } }), viewer.token);
    expect(v.status).toBe(403);
    expect(v.body.detail).toMatch(/chỉ xem/);
    const o = await call(s.base, 'POST', '/api/data/apply', plan({ settings: { plantName: 'Xưởng A' } }), op.token);
    expect(o.status).toBe(403);
    expect(o.body.detail).toMatch(/quản trị viên/);
    const a = await call(s.base, 'POST', '/api/data/apply', plan({ settings: { plantName: 'Xưởng A', avgWindowDays: 14, theme: 'light', operator: 'X' } }), admin);
    expect(a.status).toBe(200);
    expect(a.body.settings).toEqual({ plantName: 'Xưởng A', avgWindowDays: 14 });
    expect((await call(s.base, 'GET', '/api/data', undefined, op.token)).body.settings).toEqual({ plantName: 'Xưởng A', avgWindowDays: 14 });
  });

  it('kiểm tra dữ liệu: cột lạ, sai kiểu, thiếu cột, vi phạm ràng buộc → không ghi gì', async () => {
    const before = await sql<{ n: number }>(s.url, 'select count(*)::int as n from kovanano_tx');
    const cases: Array<[unknown, number, RegExp]> = [
      [plan({ tx: { insert: [{ ...rows.tx('y1', 't101'), created_by: op.id }] } }), 422, /created_by/],
      [plan({ tx: { insert: [rows.tx('y1', 't101', { qty_kg: '12' })] } }), 422, /phải là số/],
      [plan({ tanks: { insert: [{ id: 't999', code: '999' }] } }), 422, /Thiếu "shape"/],
      [plan({ tanks: { insert: [rows.tank('t999', '999', { low_pct: 5, crit_pct: 10 })] } }), 422, /Ngưỡng/],
      [plan({ tx: { insert: [rows.tx('y1', 't101', { qty_kg: -5 })] } }), 422, /Số lượng giao dịch/],
      [plan({ tx: { insert: [rows.tx('y1', 'khong-co-bon')] } }), 409, /không còn/],
      [plan({ tx: { insert: [rows.tx('x1', 't101')] } }), 409, /đã được lưu/],
      [plan({ materials: { insert: [rows.material('m2', 'nl01')] } }), 409, /Mã nguyên liệu/],
      [plan({ tx: { insert: [rows.tx('y1', 't101'), rows.tx('y1', 't101')] } }), 422, /hai lần/],
      [{ tx: { insert: [rows.tx('y1', 't101')], merge: [] } }, 400, /không hợp lệ/],
      [{ users: {} }, 400, /không hợp lệ/],
      [[1, 2], 400, /không hợp lệ/],
    ];
    for (const [body, status, detail] of cases) {
      const r = await call(s.base, 'POST', '/api/data/apply', body, op.token);
      expect({ status: r.status, detail: r.body.detail }).toEqual({ status, detail: expect.stringMatching(detail) });
    }
    // lần ghi lỗi giữa chừng (dòng thứ hai vi phạm) không để lại dòng thứ nhất
    const partial = await call(s.base, 'POST', '/api/data/apply', plan({ tx: { insert: [rows.tx('y2', 't102'), rows.tx('y3', 't102', { qty_kg: 0 })] } }), op.token);
    expect(partial.status).toBe(422);
    const after = await sql<{ n: number }>(s.url, 'select count(*)::int as n from kovanano_tx');
    expect(after[0].n).toBe(before[0].n);
  });

  it('xóa bồn kéo theo giao dịch của bồn; xóa nguyên liệu bỏ gán khỏi bồn — báo đủ cho các máy', async () => {
    await call(s.base, 'POST', '/api/data/apply', plan({
      materials: { insert: [rows.material('m3', 'NL03')] },
      tanks: { insert: [rows.tank('t200', '200', { material_id: 'm3' }), rows.tank('t201', '201', { material_id: 'm3' })] },
      tx: { insert: [rows.tx('z1', 't200'), rows.tx('z2', 't200', { type: 'usage', qty_kg: 10 })] },
    }), op.token);
    const delTank = await call(s.base, 'POST', '/api/data/apply', plan({ tanks: { delete: ['t200'] } }), op.token);
    expect(delTank.status).toBe(200);
    expect(delTank.body.deleted.tanks).toEqual(['t200']);
    expect(delTank.body.deleted.tx.sort()).toEqual(['z1', 'z2']);
    const delMat = await call(s.base, 'POST', '/api/data/apply', plan({ materials: { delete: ['m3', 'khong-co'] } }), op.token);
    expect(delMat.body.deleted.materials).toEqual(['m3']);
    expect(delMat.body.rows.tanks).toHaveLength(1);
    expect(delMat.body.rows.tanks[0]).toMatchObject({ id: 't201', material_id: null });
  });

  it('dấu nháy, gạch chéo ngược, dấu ; và mã lạ được ghi rồi đọc lại nguyên vẹn (giá trị chèn thẳng vào câu lệnh gửi một lượt)', async () => {
    const tricky = "O'Brien \\ \\' ''; DROP TABLE public.kovanano_tx; -- $1 $$ E'x' \"nháy kép\"\nxuống dòng ✓";
    const before = (await call(s.base, 'GET', '/api/data', undefined, viewer.token)).body;
    const r = await call(s.base, 'POST', '/api/data/apply', plan({
      materials: { insert: [rows.material("m'q", 'NLQ', { name: tricky, note: tricky, extra: { ghi_chu: tricky } })] },
      tx: { insert: [rows.tx("q'1", 't101', { note: tricky, operator: tricky, input: { text: tricky } })], delete: ["x'); DELETE FROM public.kovanano_tx; --"] },
    }), op.token);
    expect(r.status).toBe(200);
    expect(r.body.deleted.tx).toEqual([]);
    expect(r.body.rows.tx[0]).toMatchObject({ id: "q'1", note: tricky, operator: tricky, input: { text: tricky } });
    const after = (await call(s.base, 'GET', '/api/data', undefined, viewer.token)).body;
    expect(after.tx).toHaveLength(before.tx.length + 1);
    expect(after.materials.find((m: { id: string }) => m.id === "m'q")).toMatchObject({ name: tricky, note: tricky, extra: { ghi_chu: tricky } });
    expect(after.tx.find((x: { id: string }) => x.id === "q'1")).toMatchObject({ note: tricky, operator: tricky });
  });

  it('khôi phục file sao lưu lớn (> 100 KB) trong một lần ghi: xóa toàn bộ rồi thêm lại', async () => {
    const snap = (await call(s.base, 'GET', '/api/data', undefined, admin)).body;
    const tx = Array.from({ length: 1500 }, (_, i) => rows.tx(`r${i}`, 't101', { created_ms: 1765846800000 + i, note: 'Khôi phục '.repeat(5) }));
    const body = plan({
      materials: { delete: snap.materials.map((m: { id: string }) => m.id), insert: [rows.material('m1', 'NL01'), rows.material('mX', 'NL99')] },
      tanks: { delete: snap.tanks.filter((t: { id: string }) => t.id !== 't101').map((t: { id: string }) => t.id), update: [rows.tank('t101', '101', { material_id: 'mX' })] },
      tx: { delete: snap.tx.map((x: { id: string }) => x.id), insert: tx },
      settings: { plantName: 'Khôi phục' },
    });
    expect(JSON.stringify(body).length).toBeGreaterThan(100_000);
    const r = await call(s.base, 'POST', '/api/data/apply', body, admin);
    expect(r.status).toBe(200);
    const now = (await call(s.base, 'GET', '/api/data', undefined, admin)).body;
    expect(now.tanks).toHaveLength(1);
    expect(now.materials.map((m: { code: string }) => m.code).sort()).toEqual(['NL01', 'NL99']);
    expect(now.tx).toHaveLength(1500);
    expect(now.settings).toEqual({ plantName: 'Khôi phục' });
    const gz = await fetch(`${s.base}/api/data`, { headers: { Authorization: `Bearer ${admin}`, 'Accept-Encoding': 'gzip' } });
    expect(gz.headers.get('content-encoding')).toBe('gzip');
  });
});
