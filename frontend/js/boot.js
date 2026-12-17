/*
 * KovaNano — chạy trong <head> trước khi vẽ trang (không có script nội tuyến, để dùng được CSP chặt).
 * Áp dụng giao diện đã chọn trên máy này (mặc định: sáng, theo nhận diện KOVA) và tạo không gian tên KN.
 */
(function () {
  'use strict';
  try {
    document.documentElement.dataset.theme = localStorage.getItem('kovanano.theme') === 'dark' ? 'dark' : 'light';
  } catch (e) { /* trình duyệt chặn localStorage → giữ mặc định */ }
  const KN = (window.KN = window.KN || {});
  KN.pages = KN.pages || {};
})();
