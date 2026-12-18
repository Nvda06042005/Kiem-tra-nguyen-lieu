const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../js/api.js'), 'utf8');
const base = 'https://kova-nl-api.onrender.com';
const response = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
const json = (status, data) => response(status, JSON.stringify(data));
const flush = () => new Promise((resolve) => setImmediate(resolve));

function browser(handle, savedToken) {
  const storage = new Map(savedToken ? [['kovanano.session', JSON.stringify({ token: savedToken })]] : []);
  const calls = [];
  const context = vm.createContext({
    AbortController, Date, setTimeout, clearTimeout, console,
    navigator: { onLine: true }, document: { addEventListener() {} }, addEventListener() {},
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    KN: { config: { apiBase: base, PRODUCTION_API: base }, store: { close() {}, async open() {} } },
    async fetch(url, opts) {
      const route = new URL(url).pathname;
      calls.push(`${opts.method || 'GET'} ${route}`);
      return handle(route, opts);
    },
  });
  vm.runInContext('window = globalThis', context);
  vm.runInContext(script, context);
  return { api: context.KN.api, calls };
}

test('Mở form gọi máy chủ ngay, bỏ qua trang HTML khởi động rồi chỉ gửi đăng nhập một lần', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let ready = false;
  const { api, calls } = browser((route) => route === '/api/health'
    ? ready ? json(200, { database: 'ok' }) : response(200, '<html>Application loading</html>')
    : json(200, { token: 'signed-in', user: { username: 'operator' } }));

  await api.init();
  assert.equal(api.state.phase, 'login');
  const login = api.login('operator', 'test-password');
  await flush();
  assert.deepEqual(calls, ['GET /api/health']);

  ready = true;
  t.mock.timers.tick(3_000);
  await login;
  assert.deepEqual(calls, ['GET /api/health', 'GET /api/health', 'POST /api/auth/login']);
  assert.equal(api.state.phase, 'online');
});

test('Máy đã đăng nhập tự thử lại khi cổng Render chưa sẵn sàng', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let ready = false;
  const { api, calls } = browser(() => ready ? json(200, { user: { username: 'operator' } }) : response(503, '<html>Unavailable</html>'), 'saved');
  const connect = api.init();
  await flush();
  assert.equal(api.state.phase, 'connecting');

  ready = true;
  t.mock.timers.tick(3_000);
  await connect;
  assert.deepEqual(calls, ['GET /api/auth/me', 'GET /api/auth/me']);
  assert.equal(api.state.phase, 'online');
});

test('Lỗi mạng khi gửi thông tin đăng nhập không tự gửi lại POST', async () => {
  const { api, calls } = browser((route) => {
    if (route === '/api/auth/login') throw new TypeError('network');
    return json(200, { database: 'ok' });
  });
  await api.init();
  await assert.rejects(api.login('operator', 'test-password'), { kind: 'network' });
  assert.deepEqual(calls, ['GET /api/health', 'POST /api/auth/login', 'GET /api/health']);
});
