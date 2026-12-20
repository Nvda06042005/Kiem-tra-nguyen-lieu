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
  const windowEvents = new Map();
  const documentEvents = new Map();
  const intervals = new Map();
  const context = vm.createContext({
    AbortController, Date, setTimeout, clearTimeout, console,
    setInterval: (fn, ms) => { intervals.set(ms, fn); return ms; },
    clearInterval: (id) => intervals.delete(id),
    navigator: { onLine: true },
    document: { hidden: false, addEventListener: (event, fn) => documentEvents.set(event, fn) },
    addEventListener: (event, fn) => windowEvents.set(event, fn),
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
  return { api: context.KN.api, calls, windowEvents, documentEvents, intervals, page: context.document };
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

test('Quay lại tab đăng nhập gọi API ngay và gộp hai sự kiện cùng lúc', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const { api, calls, windowEvents, documentEvents } = browser(() => json(200, { database: 'ok' }));
  await api.init();
  await flush();
  t.mock.timers.tick(16 * 60_000);

  windowEvents.get('focus')();
  documentEvents.get('visibilitychange')();
  await flush();
  assert.deepEqual(calls, ['GET /api/health', 'GET /api/health']);
});

test('Thao tác lại trong tab gọi ngay kênh cập nhật đang chờ thử lại', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const { api, calls, documentEvents } = browser((route) => route === '/api/auth/me'
    ? json(200, { user: { username: 'operator' } }) : response(503, 'Unavailable'), 'saved');
  await api.init();
  const stop = api.adapter.watch(() => {}, () => {}, () => 0);
  try {
    await flush();
    assert.equal(api.state.live, 'down');
    documentEvents.get('pointerdown')();
    assert.deepEqual(calls, ['GET /api/auth/me', 'GET /api/events', 'GET /api/events']);
    await flush();
  } finally {
    stop();
  }
});

test('Tab đang hiển thị giữ Render thức trong giờ Việt Nam đã chọn', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T20:59:00Z') });
  const { api, calls, intervals, page } = browser((route) => route === '/api/auth/me'
    ? json(200, { user: { username: 'operator' } }) : json(200, { database: 'ok' }), 'saved');
  await api.init();
  const heartbeat = intervals.get(10 * 60_000);

  heartbeat(); // 03:59 theo giờ Việt Nam
  assert.deepEqual(calls, ['GET /api/auth/me']);
  t.mock.timers.tick(60_000);
  page.hidden = true;
  heartbeat();
  assert.deepEqual(calls, ['GET /api/auth/me']);
  page.hidden = false;
  heartbeat(); // 04:00 theo giờ Việt Nam
  await flush();
  assert.deepEqual(calls, ['GET /api/auth/me', 'GET /api/health']);
  t.mock.timers.tick(20 * 60 * 60_000);
  heartbeat(); // 00:00 ngày hôm sau
  assert.deepEqual(calls, ['GET /api/auth/me', 'GET /api/health']);
});

test('Kênh sự kiện ngắt thì kiểm tra phiên bản và chỉ tải bù khi có dữ liệu mới', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let serverVersion = 4;
  let displayedVersion = serverVersion;
  let reloads = 0;
  const { api, calls, intervals, page } = browser((route) => {
    if (route === '/api/auth/me') return json(200, { user: { username: 'operator' } });
    if (route === '/api/data/version') return json(200, { version: serverVersion });
    return response(503, 'Unavailable');
  }, 'saved');
  await api.init();
  const stop = api.adapter.watch(() => {}, async () => {
    reloads++;
    displayedVersion = serverVersion;
  }, () => displayedVersion);
  try {
    await flush();
    const check = intervals.get(15_000);
    await check();
    assert.equal(reloads, 0);
    serverVersion++;
    page.hidden = true;
    await check();
    assert.equal(calls.filter((call) => call === 'GET /api/data/version').length, 1);
    page.hidden = false;
    await check();
    assert.equal(reloads, 1);
    assert.equal(displayedVersion, serverVersion);
    await check();
    assert.equal(reloads, 1);
  } finally {
    stop();
  }
  assert.equal(intervals.has(15_000), false);
});
