import { BackupService, vietnamDay } from '../src/backup/backup.service';
import { adminToken, call, describeDb, makeUser, plan, rows, sql, startApp, Started } from './harness';

describe('ngày sao lưu theo giờ Việt Nam', () => {
  it('UTC+7: 17:00 UTC đã sang ngày mới ở Việt Nam', () => {
    expect(vietnamDay(Date.parse('2026-12-17T16:59:59Z'))).toBe('2026-12-17');
    expect(vietnamDay(Date.parse('2026-12-17T17:00:00Z'))).toBe('2026-12-18');
    expect(vietnamDay(Date.parse('2026-12-31T23:00:00Z'))).toBe('2027-01-01');
  });
});

/** Chờ tới khi điều kiện đúng (tối đa 15 giây) */
async function waitFor(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Hết thời gian chờ');
}

describeDb('sao lưu tự động mỗi ngày', () => {
  let s: Started;
  let admin: string;
  const today = vietnamDay();
  beforeAll(async () => {
    s = await startApp('kovanano_backup', { BACKUP_CHECK_MINUTES: '60', BACKUP_FIRST_DELAY_SECONDS: '0', BACKUP_KEEP: '3' });
    admin = await adminToken(s.base);
  });
  afterAll(async () => s?.close());

  it('khởi động xong tự sao lưu toàn bộ dữ liệu của hôm nay; không làm đổi phiên bản dữ liệu', async () => {
    await waitFor(async () => (await sql(s.url, 'select 1 from kovanano_backups where day = $1', [today])).length === 1);
    await waitFor(async () => (await call(s.base, 'GET', '/api/health')).body.backup_day === today);

    const list = await call(s.base, 'GET', '/api/backups', undefined, admin);
    expect(list.status).toBe(200);
    expect(list.body.keep).toBe(3);
    expect(list.body).toMatchObject({ max_mb: 250, min_keep: 30 });
    expect(list.body.backups).toHaveLength(1);
    expect(list.body.backups[0]).toMatchObject({ day: today, tanks: 38, materials: 0, tx: 0 });
    expect(list.body.backups[0].stored_bytes).toBeGreaterThan(0);
    expect(list.body.backups[0].stored_bytes).toBeLessThan(list.body.backups[0].size_bytes); // đã nén

    // Nội dung: dữ liệu kho dạng dòng như GET /api/data
    const got = await call(s.base, 'GET', `/api/backups/${today}`, undefined, admin);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toMatch(/^application\/json/);
    expect(got.body).toMatchObject({ app: 'KovaNano-TMS', kind: 'server-backup', day: today, materials: [], tx: [], settings: {} });
    expect(got.body.tanks).toHaveLength(38);
    expect(typeof got.body.createdAt).toBe('string');
    const snap = await call(s.base, 'GET', '/api/data', undefined, admin);
    expect(got.body.tanks).toEqual(snap.body.tanks);
    // ghi bản sao lưu không ghi nhật ký kho → các máy đang mở trang không phải tải lại
    expect(got.body.version).toBe(snap.body.version);
  });

  it('sao lưu ngay: thay bản của hôm nay bằng dữ liệu mới nhất; kiểm tra định kỳ không tạo thêm bản', async () => {
    const w = await call(s.base, 'POST', '/api/data/apply', plan({
      materials: { insert: [rows.material('m1', 'NL01')] },
      tx: { insert: [rows.tx('x1', 't101', { note: "Ghi chú có 'nháy' và \\ gạch" })] },
    }), admin);
    expect(w.status).toBe(200);
    const now = await call(s.base, 'POST', '/api/backups', undefined, admin);
    expect(now.status).toBe(201);
    expect(now.body.backup).toMatchObject({ day: today, materials: 1, tanks: 38, tx: 1, version: w.body.version });

    const backup = s.moduleRef.get(BackupService);
    expect(await backup.daily()).toBe(true);
    const list = await call(s.base, 'GET', '/api/backups', undefined, admin);
    expect(list.body.backups).toHaveLength(1);
    const got = await call(s.base, 'GET', `/api/backups/${today}`, undefined, admin);
    expect(got.body.materials[0]).toMatchObject({ id: 'm1', code: 'NL01', density: 1.05 });
    expect(got.body.tx[0]).toMatchObject({ id: 'x1', tank_id: 't101', qty_kg: 100, note: "Ghi chú có 'nháy' và \\ gạch" });
  });

  it('giữ đúng số bản mới nhất (BACKUP_KEEP), bỏ các bản cũ nhất', async () => {
    const day = (n: number) => vietnamDay(Date.now() - n * 864e5);
    for (const n of [9, 8, 7, 6, 5]) {
      await sql(s.url, "insert into kovanano_backups (day, data) values ($1, decode('00', 'hex'))", [day(n)]);
    }
    expect(await s.moduleRef.get(BackupService).daily()).toBe(true);
    const list = await call(s.base, 'GET', '/api/backups', undefined, admin);
    expect(list.body.backups.map((b: { day: string }) => b.day)).toEqual([today, day(5), day(6)]);
  });

  it('tổng dung lượng vượt BACKUP_MAX_MB: bỏ các bản cũ nhất, luôn giữ BACKUP_MIN_KEEP bản gần nhất', async () => {
    const { config } = await import('../src/config');
    const saved = { backupKeep: config.backupKeep, backupMaxMb: config.backupMaxMb, backupMinKeep: config.backupMinKeep };
    const day = (n: number) => vietnamDay(Date.now() - n * 864e5);
    const days = async () => (await sql<{ day: string }>(s.url, 'select day::text as day from kovanano_backups order by day desc')).map((r) => r.day);
    try {
      Object.assign(config, { backupKeep: 10, backupMaxMb: 1, backupMinKeep: 2 });
      await sql(s.url, 'delete from kovanano_backups where day <> $1', [today]);
      // 4 bản cũ, mỗi bản 400 KB: hôm nay + 2 bản gần nhất còn dưới 1 MB, thêm bản thứ 3 thì vượt
      for (const n of [4, 3, 2, 1]) {
        await sql(s.url, "insert into kovanano_backups (day, data) values ($1, decode(repeat('00', 409600), 'hex'))", [day(n)]);
      }
      expect(await s.moduleRef.get(BackupService).daily()).toBe(true);
      expect(await days()).toEqual([today, day(1), day(2)]);
      // giới hạn rất nhỏ: vẫn giữ đủ BACKUP_MIN_KEEP bản gần nhất
      Object.assign(config, { backupMaxMb: 0.01 });
      expect(await s.moduleRef.get(BackupService).daily()).toBe(true);
      expect(await days()).toEqual([today, day(1)]);
      // 0 = không giới hạn dung lượng
      Object.assign(config, { backupMaxMb: 0 });
      for (const n of [3, 2]) {
        await sql(s.url, "insert into kovanano_backups (day, data) values ($1, decode(repeat('00', 409600), 'hex'))", [day(n)]);
      }
      expect(await s.moduleRef.get(BackupService).daily()).toBe(true);
      expect(await days()).toEqual([today, day(1), day(2), day(3)]);
    } finally {
      Object.assign(config, saved);
    }
  });

  it('chỉ quản trị viên xem, tải, sao lưu; ngày sai dạng hoặc không có bản sao lưu', async () => {
    const op = await makeUser(s.base, admin, 'van.hanh', 'operator');
    const viewer = await makeUser(s.base, admin, 'chi.xem', 'viewer');
    for (const [method, path] of [['GET', '/api/backups'], ['POST', '/api/backups'], ['GET', `/api/backups/${today}`]]) {
      expect((await call(s.base, method, path, undefined, op.token)).status).toBe(403);
      expect((await call(s.base, method, path, undefined, viewer.token)).status).toBe(403);
      expect((await call(s.base, method, path)).status).toBe(401);
    }
    const bad = await call(s.base, 'GET', '/api/backups/2026-02-30', undefined, admin);
    expect(bad.status).toBe(400);
    expect(bad.body.detail).toMatch(/không hợp lệ/);
    const odd = await call(s.base, 'GET', "/api/backups/2026-12-01'%3B", undefined, admin);
    expect(odd.status).toBe(400);
    const none = await call(s.base, 'GET', '/api/backups/2001-01-01', undefined, admin);
    expect(none.status).toBe(404);
    expect(none.body.detail).toBe('Không có bản sao lưu ngày 01/01/2001.');
  });

  it('bảng sao lưu bật RLS, không có chính sách, không gắn trigger nhật ký', async () => {
    const [t] = await sql<{ relrowsecurity: boolean }>(s.url, "select relrowsecurity from pg_class where relname = 'kovanano_backups'");
    expect(t.relrowsecurity).toBe(true);
    expect(await sql(s.url, "select 1 from pg_policies where tablename = 'kovanano_backups'")).toHaveLength(0);
    expect(await sql(s.url, "select 1 from pg_trigger where tgrelid = 'public.kovanano_backups'::regclass and not tgisinternal")).toHaveLength(0);
  });
});
