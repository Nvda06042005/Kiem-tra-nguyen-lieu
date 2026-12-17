# React Bits dùng trong KovaNano

Copyright (c) 2026 David Haz. Giữ thông báo MIT + Commons Clause tại [LICENSE.md](LICENSE.md).

- Metallic Paint: `js/paint-fx.js` chuyển sang JavaScript thuần từ
  [component TypeScript chính thức](https://github.com/DavidHDev/react-bits/blob/main/src/ts-default/Animations/MetallicPaint/MetallicPaint.tsx)
  (theo bản đã chỉnh trong dự án DATN-2026). Dùng để vẽ dải sơn bóng nhiều màu dọc mép dưới thanh trên, có vệt bóng chạy
  chậm trên mặt sơn.
- Đã thêm chế độ "sơn màu" (giữ màu từng dải, vệt bóng trắng chạy trên mặt sơn thay vì màu kim loại) và vẽ nhiều lớp
  trong một canvas. Hiệu ứng chỉ để trang trí: máy không có WebGL2 thì không hiện; bật "giảm chuyển động" hoặc máy vẽ
  bằng CPU (không có card đồ họa) thì chỉ vẽ một khung tĩnh.
