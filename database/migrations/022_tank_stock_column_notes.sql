-- 022: ghi rõ cách tính các cột số của view kovanano_tank_stock (tồn kg, thể tích đang chứa, % thể tích, tỉ trọng) — ngày
-- 22/12/2026 xưởng nhờ kiểm tra lại cách tính phần trăm và số ký còn trong bồn. Đã so: view tính đúng như trang web (cột Tồn, Thể
-- tích, Mức ở Bồn chứa). Chỉ thêm chú thích cột để xem ngay trong Supabase; không đổi view, không đổi dòng dữ liệu nào.
-- (Tạo lại view sau này thì chép lại các chú thích này.)

comment on column public.kovanano_tank_stock.volume_m3 is
  'Thể tích bồn khi đầy (m³), theo kích thước đã lưu của bồn (bồn của mã gồm nhiều bồn: kích thước riêng của bồn đó)';
comment on column public.kovanano_tank_stock.balance_kg is
  'Tồn (kg), như cột Tồn trên trang web: khối lượng lần đo mức gần nhất, cộng các lần nạp, trừ các lần xuất, cộng hoặc trừ các lần điều chỉnh ghi sau lần đo đó. Chưa đo lần nào: cộng trừ mọi phiếu của bồn';
comment on column public.kovanano_tank_stock.balance_l is
  'Thể tích đang chứa (L) = balance_kg ÷ density, như cột Thể tích trên trang web';
comment on column public.kovanano_tank_stock.fill_pct is
  '% thể tích bồn, như cột Mức trên trang web = balance_l × 100 ÷ thể tích bồn (L), làm tròn 0,1. Tính theo thể tích nên đúng cả với bồn có đáy côn (bồn 2m3); trống khi bồn chưa có kích thước';
comment on column public.kovanano_tank_stock.density is
  'Tỉ trọng (g/cm³ = kg/L) nhập ở lần đo mức gần nhất của bồn; chưa đo lần nào thì 1';
comment on column public.kovanano_tank_stock.last_measure_kg is
  'Khối lượng (kg) đo được ở lần đo mức gần nhất (bảng đo: tấn × 1000); trống khi bồn chưa đo lần nào';
