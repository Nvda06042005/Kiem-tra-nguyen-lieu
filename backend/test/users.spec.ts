import { adminToken, call, describeDb, makeUser, startApp, Started } from './harness';

describeDb('quản lý tài khoản (quản trị viên)', () => {
  let s: Started;
  let admin: string;
  beforeAll(async () => {
    s = await startApp('kovanano_users');
    admin = await adminToken(s.base);
  });
  afterAll(async () => s?.close());

  it('tạo tài khoản: chuẩn hóa tên đăng nhập, kiểm tra trùng và mật khẩu; người mới phải đổi mật khẩu tạm', async () => {
    const created = await call(s.base, 'POST', '/api/users', { username: '  Ca.Sang ', full_name: 'Ca sáng', role: 'operator', password: 'Tam-thoi-123' }, admin);
    expect(created.status).toBe(201);
    expect(created.body.user).toMatchObject({ username: 'ca.sang', full_name: 'Ca sáng', role: 'operator', must_change_password: true });
    const dup = await call(s.base, 'POST', '/api/users', { username: 'ca.sang', full_name: 'X', role: 'viewer', password: 'Tam-thoi-123' }, admin);
    expect(dup.status).toBe(409);
    const badName = await call(s.base, 'POST', '/api/users', { username: 'Tên có dấu', full_name: 'X', role: 'viewer', password: 'Tam-thoi-123' }, admin);
    expect(badName.status).toBe(422);
    expect(badName.body.detail).toMatch(/Tên đăng nhập/);
    const badRole = await call(s.base, 'POST', '/api/users', { username: 'ai.do', full_name: 'X', role: 'root', password: 'Tam-thoi-123' }, admin);
    expect(badRole.status).toBe(422);
    const weak = await call(s.base, 'POST', '/api/users', { username: 'ai.do', full_name: 'X', role: 'viewer', password: '12345' }, admin);
    expect(weak.status).toBe(400);
    expect(weak.body.detail).toMatch(/ít nhất 6/);
    const sameAsName = await call(s.base, 'POST', '/api/users', { username: 'ai.do.day', full_name: 'X', role: 'viewer', password: 'ai.do.day' }, admin);
    expect(sameAsName.status).toBe(400);

    const login = await call(s.base, 'POST', '/api/auth/login', { username: 'ca.sang', password: 'Tam-thoi-123' });
    expect(login.body.user.must_change_password).toBe(true);
    expect((await call(s.base, 'GET', '/api/data', undefined, login.body.token)).status).toBe(403);

    const list = await call(s.base, 'GET', '/api/users', undefined, admin);
    expect(list.status).toBe(200);
    expect(list.body.users.map((u: { username: string }) => u.username)).toEqual(expect.arrayContaining(['kovanl', 'ca.sang']));
    expect(list.body.users[0].password_hash).toBeUndefined();
  });

  it('chỉ quản trị viên quản lý tài khoản', async () => {
    const op = await makeUser(s.base, admin, 'op.mot', 'operator');
    const viewer = await makeUser(s.base, admin, 'xem.mot', 'viewer');
    for (const token of [op.token, viewer.token]) {
      const r = await call(s.base, 'GET', '/api/users', undefined, token);
      expect(r.status).toBe(403);
      expect(r.body.detail).toMatch(/quản trị viên/);
      expect((await call(s.base, 'POST', '/api/users', { username: 'x.y.z', full_name: 'X', role: 'admin', password: 'Tam-thoi-123' }, token)).status).toBe(403);
    }
  });

  it('sửa, khóa, đặt lại mật khẩu, xóa tài khoản', async () => {
    const u = await makeUser(s.base, admin, 'doi.ca', 'operator');
    const patched = await call(s.base, 'PATCH', `/api/users/${u.id}`, { full_name: 'Đổi ca', role: 'viewer' }, admin);
    expect(patched.status).toBe(200);
    expect(patched.body.user).toMatchObject({ full_name: 'Đổi ca', role: 'viewer' });
    // đổi vai trò có hiệu lực ngay với phiên đang mở
    const apply = await call(s.base, 'POST', '/api/data/apply', { tx: { insert: [] } }, u.token);
    expect(apply.status).toBe(403);

    const locked = await call(s.base, 'PATCH', `/api/users/${u.id}`, { is_active: false }, admin);
    expect(locked.body.user.is_active).toBe(false);
    expect((await call(s.base, 'GET', '/api/auth/me', undefined, u.token)).status).toBe(401);
    await call(s.base, 'PATCH', `/api/users/${u.id}`, { is_active: true }, admin);

    const reset = await call(s.base, 'POST', `/api/users/${u.id}/password`, { password: 'Cap-lai-2026' }, admin);
    expect(reset.status).toBe(200);
    expect(reset.body.user.must_change_password).toBe(true);
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'doi.ca', password: 'Mat-khau-doi.ca' })).status).toBe(401);
    expect((await call(s.base, 'POST', '/api/auth/login', { username: 'doi.ca', password: 'Cap-lai-2026' })).status).toBe(200);

    expect((await call(s.base, 'DELETE', `/api/users/${u.id}`, undefined, admin)).status).toBe(204);
    expect((await call(s.base, 'PATCH', `/api/users/${u.id}`, { full_name: 'X' }, admin)).status).toBe(404);
    expect((await call(s.base, 'PATCH', '/api/users/khong-phai-uuid', { full_name: 'X' }, admin)).status).toBe(404);
  });

  it('không tự khóa/xóa/hạ quyền mình và không bỏ quản trị viên cuối cùng', async () => {
    const me = (await call(s.base, 'GET', '/api/auth/me', undefined, admin)).body.user;
    expect((await call(s.base, 'PATCH', `/api/users/${me.id}`, { is_active: false }, admin)).status).toBe(403);
    expect((await call(s.base, 'PATCH', `/api/users/${me.id}`, { role: 'viewer' }, admin)).status).toBe(403);
    expect((await call(s.base, 'DELETE', `/api/users/${me.id}`, undefined, admin)).status).toBe(403);
    expect((await call(s.base, 'POST', `/api/users/${me.id}/password`, { password: 'Tu-dat-lai-1' }, admin)).status).toBe(400);

    const second = await makeUser(s.base, admin, 'quan.tri.hai', 'admin');
    // quản trị viên thứ hai hạ quyền / xóa quản trị viên đầu tiên được, nhưng không bỏ được chính mình là người cuối cùng
    expect((await call(s.base, 'PATCH', `/api/users/${me.id}`, { role: 'operator' }, second.token)).status).toBe(200);
    const last = await call(s.base, 'PATCH', `/api/users/${second.id}`, { role: 'viewer' }, second.token);
    expect(last.status).toBe(403);
    expect((await call(s.base, 'PATCH', `/api/users/${me.id}`, { role: 'admin' }, second.token)).status).toBe(200);
  });
});
