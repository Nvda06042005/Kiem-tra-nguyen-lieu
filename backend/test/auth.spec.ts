import { ADMIN, adminToken, call, describeDb, makeUser, sql, startApp, Started } from './harness';

describeDb('đăng nhập và phiên làm việc', () => {
  let s: Started;
  beforeAll(async () => {
    s = await startApp('kovanano_auth');
  });
  afterAll(async () => s?.close());

  it('tài khoản quản trị tạo từ ADMIN_USERNAME / ADMIN_PASSWORD dùng được ngay; tên đăng nhập không phân biệt hoa/thường', async () => {
    const login = await call(s.base, 'POST', '/api/auth/login', { username: ' KovaNL ', password: ADMIN.password });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ username: 'kovanl', role: 'admin', must_change_password: false, is_active: true });
    expect(login.body.user.password_hash).toBeUndefined();
    expect(login.body.user.token_version).toBeUndefined();
    expect((await call(s.base, 'GET', '/api/data', undefined, login.body.token)).status).toBe(200);
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'kovanl', password: ADMIN.password })).status).toBe(200);
    // mật khẩu phân biệt hoa/thường
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'kovanl', password: ADMIN.password.toUpperCase() })).status).toBe(401);
  });

  it('tài khoản có mật khẩu tạm phải đổi mật khẩu trước khi dùng; mật khẩu mới ít nhất 6 ký tự', async () => {
    const admin = await adminToken(s.base);
    expect((await call(s.base, 'POST', '/api/users', { username: 'ca.dem', full_name: 'Ca đêm', role: 'operator', password: 'Tam-thoi-1' }, admin)).status).toBe(201);
    const login = await call(s.base, 'POST', '/api/auth/login', { username: 'ca.dem', password: 'Tam-thoi-1' });
    expect(login.status).toBe(200);
    expect(login.body.user.must_change_password).toBe(true);
    const token = login.body.token;

    const me = await call(s.base, 'GET', '/api/auth/me', undefined, token);
    expect(me.status).toBe(200);
    const blocked = await call(s.base, 'GET', '/api/data', undefined, token);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('password_change_required');

    const weak = await call(s.base, 'POST', '/api/auth/change-password', { current_password: 'Tam-thoi-1', new_password: 'kho26' }, token);
    expect(weak.status).toBe(400);
    expect(weak.body.detail).toMatch(/ít nhất 6/);
    const same = await call(s.base, 'POST', '/api/auth/change-password', { current_password: 'Tam-thoi-1', new_password: 'Tam-thoi-1' }, token);
    expect(same.status).toBe(400);
    const wrong = await call(s.base, 'POST', '/api/auth/change-password', { current_password: 'sai-mat-khau', new_password: 'kho-26' }, token);
    expect(wrong.status).toBe(400);
    expect(wrong.body.detail).toMatch(/hiện tại không đúng/);

    const changed = await call(s.base, 'POST', '/api/auth/change-password', { current_password: 'Tam-thoi-1', new_password: 'kho-26' }, token);
    expect(changed.status).toBe(200);
    expect(changed.body.user.must_change_password).toBe(false);
    // token cũ mất hiệu lực, token mới dùng được
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, token)).status).toBe(401);
    expect((await call(s.base, 'GET', '/api/data', undefined, changed.body.token)).status).toBe(200);
    // mật khẩu tạm không dùng được nữa
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'ca.dem', password: 'Tam-thoi-1' })).status).toBe(401);
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'ca.dem', password: 'kho-26' })).status).toBe(200);
  });

  it('sai mật khẩu: không lộ tên đăng nhập có tồn tại; sai 5 lần thì tạm khóa', async () => {
    const noUser = await call(s.base, 'POST', '/api/auth/login', { username: 'khong-co-ai', password: 'abcdefgh' });
    const badPass = await call(s.base, 'POST', '/api/auth/login', { username: 'kovanl', password: 'abcdefgh' });
    expect(noUser.status).toBe(401);
    expect(badPass.status).toBe(401);
    expect(noUser.body.detail).toBe(badPass.body.detail);

    const admin = await adminToken(s.base);
    await makeUser(s.base, admin, 'thu.kho', 'operator');
    for (let i = 0; i < 5; i += 1) expect((await call(s.base, 'POST', '/api/auth/login', { username: 'thu.kho', password: `sai-${i}-xxxx` })).status).toBe(401);
    const locked = await call(s.base, 'POST', '/api/auth/login', { username: 'thu.kho', password: 'Mat-khau-thu.kho' });
    expect(locked.status).toBe(429);
    expect(locked.body.detail).toMatch(/Thử lại sau/);
  });

  it('tự sửa họ tên; đăng xuất mọi nơi làm mọi token cũ mất hiệu lực', async () => {
    const admin = await adminToken(s.base);
    const u = await makeUser(s.base, admin, 'van.hanh', 'operator', 'Nguyễn Văn Hành');
    const renamed = await call(s.base, 'PATCH', '/api/auth/me', { full_name: '  Trần Thị Vận  ' }, u.token);
    expect(renamed.status).toBe(200);
    expect(renamed.body.user.full_name).toBe('Trần Thị Vận');

    const second = await call(s.base, 'POST', '/api/auth/login', { username: 'van.hanh', password: 'Mat-khau-van.hanh' });
    expect((await call(s.base, 'POST', '/api/auth/logout-all', undefined, u.token)).status).toBe(204);
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, u.token)).status).toBe(401);
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, second.body.token)).status).toBe(401);
  });

  it('đổi vai trò, khóa tài khoản qua API có hiệu lực ngay cả khi phiên vừa được kiểm tra (máy chủ nhớ phiên 30 giây)', async () => {
    const admin = await adminToken(s.base);
    const u = await makeUser(s.base, admin, 'nho.phien', 'operator');
    expect((await call(s.base, 'GET', '/api/data', undefined, u.token)).status).toBe(200);
    expect((await call(s.base, 'POST', '/api/data/apply', { tx: { insert: [] } }, u.token)).status).toBe(200);
    expect((await call(s.base, 'PATCH', `/api/users/${u.id}`, { role: 'viewer' }, admin)).status).toBe(200);
    expect((await call(s.base, 'POST', '/api/data/apply', { tx: { insert: [] } }, u.token)).status).toBe(403);
    expect((await call(s.base, 'PATCH', `/api/users/${u.id}`, { is_active: false }, admin)).status).toBe(200);
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, u.token)).status).toBe(401);
  });

  it('token giả, hết hạn hoặc của tài khoản bị khóa đều bị từ chối', async () => {
    const admin = await adminToken(s.base);
    const u = await makeUser(s.base, admin, 'tam.thoi', 'viewer');
    expect((await call(s.base, 'GET', '/api/data', undefined, u.token + 'x')).status).toBe(401);
    expect((await call(s.base, 'GET', '/api/data', undefined, 'abc.def.ghi')).status).toBe(401);
    await sql(s.url, "update kovanano_users set is_active = false where username = 'tam.thoi'");
    expect((await call(s.base, 'GET', '/api/data', undefined, u.token)).status).toBe(401);
    const login = await call(s.base, 'POST', '/api/auth/login', { username: 'tam.thoi', password: 'Mat-khau-tam.thoi' });
    expect(login.status).toBe(403);
    expect(login.body.detail).toMatch(/bị khóa/);
  });
});

describeDb('chưa đặt ADMIN_PASSWORD', () => {
  let s: Started;
  beforeAll(async () => {
    s = await startApp('kovanano_auth_noadmin', { ADMIN_PASSWORD: '' });
  });
  afterAll(async () => s?.close());

  it('không tạo tài khoản quản trị mặc định; trang đăng nhập biết để hướng dẫn', async () => {
    const health = await call(s.base, 'GET', '/api/health');
    expect(health.body).toMatchObject({ database: 'ok', admin_ready: false });
    expect(await sql(s.url, 'select 1 from kovanano_users')).toHaveLength(0);
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'kovanl', password: 'admin@123' })).status).toBe(401);
  });
});

describeDb('ADMIN_PASSWORD quá ngắn', () => {
  let s: Started;
  beforeAll(async () => {
    s = await startApp('kovanano_auth_shortadmin', { ADMIN_PASSWORD: 'abc12' });
  });
  afterAll(async () => s?.close());

  it('không tạo tài khoản quản trị với mật khẩu dưới 6 ký tự', async () => {
    const health = await call(s.base, 'GET', '/api/health');
    expect(health.body).toMatchObject({ database: 'ok', admin_ready: false });
    expect(await sql(s.url, 'select 1 from kovanano_users')).toHaveLength(0);
  });
});
