/*
 * KovaNano — chạy trong <head> trước khi vẽ trang (không có script nội tuyến, để dùng được CSP chặt).
 * Áp dụng giao diện sáng/tối đã chọn trên máy này (mặc định: tối, kiểu phòng điều khiển) và tạo không gian tên KN.
 */
(function () {
  'use strict';
  try {
    document.documentElement.dataset.theme = localStorage.getItem('kovanano.ui-theme') === 'light' ? 'light' : 'dark';
  } catch (e) { /* trình duyệt chặn localStorage → giữ mặc định */ }
  const KN = (window.KN = window.KN || {});
  KN.pages = KN.pages || {};
})();
