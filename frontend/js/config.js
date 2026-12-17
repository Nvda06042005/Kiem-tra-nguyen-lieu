/*
 * KovaNano — Địa chỉ máy chủ API (backend NestJS trên Render, dữ liệu ở PostgreSQL trên Supabase).
 * Render cấp địa chỉ khác thì sửa PRODUCTION_API ở đây và connect-src trong vercel.json.
 */
(function () {
  'use strict';
  const KN = (window.KN = window.KN || {});
  const PRODUCTION_API = 'https://kova-nl-api.onrender.com';
  const LOCAL_API = 'http://localhost:8000';

  let apiBase = PRODUCTION_API;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    // Chạy thử trên máy: backend ở cổng 8000. Muốn dùng cổng khác (chỉ có tác dụng trên localhost):
    //   localStorage.setItem('kovanano.devApi', 'http://localhost:8123')
    let dev = null;
    try { dev = localStorage.getItem('kovanano.devApi'); } catch { /* bỏ qua */ }
    apiBase = dev && /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(dev) ? dev : LOCAL_API;
  }

  // Mật khẩu ít nhất bao nhiêu ký tự (khớp MIN_PASSWORD_LENGTH trong backend/src/auth/passwords.ts)
  KN.config = Object.freeze({ apiBase, PRODUCTION_API, minPassword: 6 });
})();
