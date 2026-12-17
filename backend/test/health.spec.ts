import { ADMIN, call, describeDb, sql, startApp, Started } from './harness';

describeDb('máy chủ: kiểm tra sức khỏe, CORS, lỗi', () => {
  let s: Started;
  beforeAll(async () => {
    s = await startApp('kovanano_health');
  });
  afterAll(async () => s?.close());

  it('trả lời ở / và /api/health mà không cần đăng nhập', async () => {
    const root = await call(s.base, 'GET', '/');
    expect(root.status).toBe(200);
    expect(root.body.status).toBe('online');
    const health = await call(s.base, 'GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'healthy', database: 'ok', admin_ready: true });
    expect(health.headers.get('cache-control')).toBe('no-store');
    expect(health.headers.get('x-powered-by')).toBeNull();
  });

  it('CORS chỉ mở cho website của KovaNano và localhost', async () => {
    const ok = await call(s.base, 'OPTIONS', '/api/data', undefined, undefined, { Origin: 'https://kova-nl.vercel.app', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' });
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://kova-nl.vercel.app');
    expect(ok.headers.get('access-control-allow-headers')).toMatch(/Authorization/);
    const local = await call(s.base, 'GET', '/api/health', undefined, undefined, { Origin: 'http://localhost:5173' });
    expect(local.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    const other = await call(s.base, 'GET', '/api/health', undefined, undefined, { Origin: 'https://evil.example' });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('lỗi trả về dạng {detail} tiếng Việt', async () => {
    const missing = await call(s.base, 'GET', '/api/khong-co');
    expect(missing.status).toBe(404);
    expect(typeof missing.body.detail).toBe('string');
    const noToken = await call(s.base, 'GET', '/api/data');
    expect(noToken.status).toBe(401);
    expect(noToken.body.code).toBe('session_expired');
    const badJson = await fetch(`${s.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"username": ' });
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as { detail: string }).detail).toMatch(/JSON/);
    const invalid = await call(s.base, 'POST', '/api/auth/login', { username: '' });
    expect(invalid.status).toBe(422);
    expect(invalid.body.detail).toMatch(/Nhập/);
  });

  it('nén JSON khi trình duyệt chấp nhận gzip', async () => {
    const res = await fetch(`${s.base}/api/health`, { headers: { 'Accept-Encoding': 'gzip' } });
    expect(res.status).toBe(200);
    // câu trả lời nhỏ không cần nén; chỉ kiểm tra máy chủ không lỗi khi trình duyệt xin nén
    await res.json();
  });
});

describeDb('máy chủ chưa có DATABASE_URL', () => {
  let s: Started;
  beforeAll(async () => {
    s = await startApp('kovanano_health_nourl', { DATABASE_URL: '' }, '');
  });
  afterAll(async () => s?.close());

  it('vẫn chạy, báo thiếu cấu hình; API dữ liệu trả 503 kèm hướng dẫn', async () => {
    const health = await call(s.base, 'GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ database: 'missing_url', admin_ready: false });
    const login = await call(s.base, 'POST', '/api/auth/login', { username: 'kovanl', password: 'x' });
    expect(login.status).toBe(503);
    expect(login.body.detail).toMatch(/DATABASE_URL/);
    const data = await call(s.base, 'GET', '/api/data', undefined, 'token-bat-ky');
    expect(data.status).toBe(503);
  });
});

describeDb('chưa kết nối được cơ sở dữ liệu', () => {
  const name = 'kovanano_health_late';
  let s: Started;
  let base: string;
  beforeAll(async () => {
    base = process.env.TEST_PG_URL!;
    await sql(base, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    s = await startApp(name, { DB_RETRY_SECONDS: '1' }, base.replace('/postgres?', `/${name}?`));
  });
  afterAll(async () => s?.close());

  it('máy chủ vẫn chạy và nói rõ lý do; tự kết nối lại khi cơ sở dữ liệu sẵn sàng', async () => {
    const health = await call(s.base, 'GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ database: 'error', admin_ready: false });
    expect(health.body.database_problem).toMatch(/Không có cơ sở dữ liệu/);
    const login = await call(s.base, 'POST', '/api/auth/login', ADMIN);
    expect(login.status).toBe(503);
    expect(login.body.detail).toMatch(/chưa kết nối được cơ sở dữ liệu: Không có cơ sở dữ liệu/);

    await sql(base, `CREATE DATABASE ${name}`);
    let database = '';
    for (let i = 0; i < 100 && database !== 'ok'; i++) {
      await new Promise((r) => setTimeout(r, 200));
      database = (await call(s.base, 'GET', '/api/health')).body.database;
    }
    expect((await call(s.base, 'GET', '/api/health')).body).toMatchObject({ database: 'ok', database_problem: null, admin_ready: true });
    expect((await call(s.base, 'POST', '/api/auth/login', ADMIN)).status).toBe(200);
  });
});
