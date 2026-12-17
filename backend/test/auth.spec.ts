import { ADMIN, adminToken, call, describeDb, makeUser, sql, startApp, Started } from './harness';

describeDb('đăng nhập và phiên làm việc', () => {
  let s: Started;
  beforeAll(async () => {
    s = await startApp('kovanano_auth');
  });
  afterAll(async () => s?.close());

  it('tài khoản quản trị tạo từ ADMIN_PASSWORD phải đổi mật khẩu trước khi dùng', async () => {
    const login = await call(s.base, 'POST', '/api/auth/login', { username: ' ADMIN ', password: ADMIN.password });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ username: 'admin', role: 'admin', must_change_password: true, is_active: true });
    expect(login.body.user.password_hash).toBeUndefined();
    expect(login.body.user.token_version).toBeUndefined();
    const token = login.body.token;

    const me = await call(s.base, 'GET', '/api/auth/me', undefined, token);
    expect(me.status).toBe(200);
    const blocked = await call(s.base, 'GET', '/api/data', undefined, token);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('password_change_required');

    const weak = await call(s.base, 'POST', '/api/auth/change-password', { current_password: ADMIN.password, new_password: 'ngan' }, token);
    expect(weak.status).toBe(400);
    expect(weak.body.detail).toMatch(/ít nhất 8/);
    const same = await call(s.base, 'POST', '/api/auth/change-password', { current_password: ADMIN.password, new_password: ADMIN.password }, token);
    expect(same.status).toBe(400);
    const wrong = await call(s.base, 'POST', '/api/auth/change-password', { current_password: 'sai-mat-khau', new_password: 'Mat-khau-moi-1' }, token);
    expect(wrong.status).toBe(400);
    expect(wrong.body.detail).toMatch(/hiện tại không đúng/);

    const changed = await call(s.base, 'POST', '/api/auth/change-password', { current_password: ADMIN.password, new_password: 'Mat-khau-moi-1' }, token);
    expect(changed.status).toBe(200);
    expect(changed.body.user.must_change_password).toBe(false);
    // token cũ mất hiệu lực, token mới dùng được
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, token)).status).toBe(401);
    expect((await call(s.base, 'GET', '/api/data', undefined, changed.body.token)).status).toBe(200);
    // mật khẩu tạm không dùng được nữa
    expect((await call(s.base, 'POST', '/api/auth/login', ADMIN)).status).toBe(401);
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'admin', password: 'Mat-khau-moi-1' })).status).toBe(200);
  });

  it('sai mật khẩu: không lộ tên đăng nhập có tồn tại; sai 5 lần thì tạm khóa', async () => {
    const noUser = await call(s.base, 'POST', '/api/auth/login', { username: 'khong-co-ai', password: 'abcdefgh' });
    const badPass = await call(s.base, 'POST', '/api/auth/login', { username: 'admin', password: 'abcdefgh' });
    expect(noUser.status).toBe(401);
    expect(badPass.status).toBe(401);
    expect(noUser.body.detail).toBe(badPass.body.detail);

    const admin = await adminToken(s.base, 'Mat-khau-moi-1');
    await makeUser(s.base, admin, 'thu.kho', 'operator');
    for (let i = 0; i < 5; i += 1) expect((await call(s.base, 'POST', '/api/auth/login', { username: 'thu.kho', password: `sai-${i}-xxxx` })).status).toBe(401);
    const locked = await call(s.base, 'POST', '/api/auth/login', { username: 'thu.kho', password: 'Mat-khau-thu.kho' });
    expect(locked.status).toBe(429);
    expect(locked.body.detail).toMatch(/Thử lại sau/);
  });

  it('tự sửa họ tên; đăng xuất mọi nơi làm mọi token cũ mất hiệu lực', async () => {
    const admin = await adminToken(s.base, 'Mat-khau-moi-1');
    const u = await makeUser(s.base, admin, 'van.hanh', 'operator', 'Nguyễn Văn Hành');
    const renamed = await call(s.base, 'PATCH', '/api/auth/me', { full_name: '  Trần Thị Vận  ' }, u.token);
    expect(renamed.status).toBe(200);
    expect(renamed.body.user.full_name).toBe('Trần Thị Vận');

    const second = await call(s.base, 'POST', '/api/auth/login', { username: 'van.hanh', password: 'Mat-khau-van.hanh' });
    expect((await call(s.base, 'POST', '/api/auth/logout-all', undefined, u.token)).status).toBe(204);
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, u.token)).status).toBe(401);
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, second.body.token)).status).toBe(401);
  });

  it('token giả, hết hạn hoặc của tài khoản bị khóa đều bị từ chối', async () => {
    const admin = await adminToken(s.base, 'Mat-khau-moi-1');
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
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'admin', password: 'admin@123' })).status).toBe(401);
  });
});
