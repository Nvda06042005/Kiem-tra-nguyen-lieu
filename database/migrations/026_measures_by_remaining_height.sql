-- 026: bảng Đo mức tính theo phần còn lại trong bồn — cách tính xưởng chốt ngày 22/12/2026 ("đo từ trên cao đụng mực chất lỏng á.
-- Ví dụ từ trên cao đo xuống đụng mực chất lỏng là cao 180 cm mà bồn đó cao tổng là 2.1 thì phần còn trống đã là 180cm rồi thì còn lại
-- bao nhiêu nè. Hiện tại đang sai công thức tính rồi"); xưởng chọn "Tính lại phiếu cũ".
--   phần còn lại (cm) = chiều cao bồn × 100 − h          (h: chiều cao phần đo được, từ miệng bồn xuống mặt chất lỏng)
--   khối lượng (tấn)  = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng
-- thay cho công thức Excel cũ V × tỉ trọng − 3,14 × r × r × (h ÷ 100) × tỉ trọng (kèm phần đáy côn của 3667f51 / migration 023). Trang
-- web tính như vậy từ bản này (frontend/js/calc.js: sheetMass). Hai cách chỉ ra cùng số khi thể tích V đúng bằng 3,14 × r² × chiều cao
-- bồn; bồn 2,1 m³ đường kính 1,274 m cao 1,85 m chứa tới 2,357 m³ khi đầy tới miệng nên mỗi số đo ra nhiều hơn cách cũ 0,257 m³ × tỉ
-- trọng (VD đo 100 cm, tỉ trọng 1: 825,885 → 1.082,997 kg; đo 160 cm: 72,426 → 318,529 kg).
-- Migration này:
--   1. Tính lại mọi phiếu Đo mức bằng bảng (input.mode = sheet) theo số ghi trong phiếu (đường kính D, số đo hCm, tỉ trọng) và chiều cao
--      bồn (input.H của phiếu; phiếu ghi trước khi bảng có ô chiều cao bồn: chiều cao bồn hiện tại, như cột height_m của view
--      kovanano_tank_stock): khối lượng (measured_kg), thể tích còn (volume_l), mức tính từ đáy (height_mm = phần còn lại × 10). Đo tới
--      hoặc sâu hơn đáy bồn: 0. Không đổi: phiếu đã đúng số, phiếu của bồn chưa có chiều cao, phiếu nhập kiểu khác, phiếu nạp / xuất /
--      điều chỉnh, phiếu của mã gồm nhiều bồn không ghi là của bồn nào (từ 017 không còn), cột input của phiếu. Mỗi dòng sửa có trong
--      kovanano_audit (lấy lại được).
--   2. Sửa chú thích các cột cho đúng cách tính mới.

-- Mọi phiếu trước khi sửa (để kiểm tra phiếu khác không đổi)
create temp table kn_26_rows as
  select x.id, md5(row(x.*)::text) as h from public.kovanano_tx x;

-- Phiếu đo bằng bảng, kèm chiều cao bồn (cm) dùng để tính
create temp table kn_26_sheet as
with m as (
  select x.id, x.tank_id, x.ts, x.measured_kg, x.volume_l, x.height_mm, x.extra,
         (x.input ->> 'D')::float8 as d, (x.input ->> 'hCm')::float8 as h,
         case when jsonb_typeof(x.input -> 'H') = 'number' and (x.input ->> 'H')::float8 > 0 then (x.input ->> 'H')::float8 end as slip_h,
         coalesce(nullif(x.density, 0)::float8, nullif(x.input ->> 'density', '')::float8, 1) as den
  from public.kovanano_tx x
  where x.type = 'measure' and x.input ->> 'mode' = 'sheet'
    and jsonb_typeof(x.input -> 'D') = 'number' and jsonb_typeof(x.input -> 'hCm') = 'number'
)
-- Bồn ghi phiếu (mã gồm nhiều bồn: bồn số extra.part) và chiều cao bồn như trang web đang dùng
select m.*, s.name, coalesce(m.slip_h, nullif(s.height_m, 0)::float8) * 100 as deep
from m
left join public.kovanano_tank_stock s
  on s.tank_id = m.tank_id || case when s.part is null then '' else '~' || coalesce(m.extra ->> 'part', '') end;

-- Phiếu cần tính lại và số mới
create temp table kn_26_fix as
select u.id, u.name, u.ts, u.h, u.deep, u.measured_kg as old_kg,
       round((k.m3 * u.den * 1000)::numeric, 3) as new_kg,
       round((k.m3 * 1000)::numeric, 3) as new_l,
       round((l.left_cm * 10)::numeric, 3) as new_mm
from pg_temp.kn_26_sheet u
cross join lateral (select case when u.h >= u.deep - 1e-9 then 0::float8 else u.deep - u.h end as left_cm) l  -- phần còn lại (cm)
cross join lateral (select 3.14::float8 * (u.d / 2) * (u.d / 2) * (l.left_cm / 100) as m3) k                     -- π = 3,14 như bảng đo
where u.name is not null and u.deep > 0 and u.d > 0 and u.h >= 0
  and (round((k.m3 * u.den * 1000)::numeric, 3) is distinct from u.measured_kg
       or round((k.m3 * 1000)::numeric, 3) is distinct from u.volume_l
       or round((l.left_cm * 10)::numeric, 3) is distinct from u.height_mm);

update public.kovanano_tx x
set measured_kg = f.new_kg, volume_l = f.new_l, height_mm = f.new_mm
from pg_temp.kn_26_fix f
where x.id = f.id;

comment on column public.kovanano_tx.input is
  'Số đã nhập ở phiếu: đo mức theo bảng {mode: sheet, V thể tích bồn m³ (chỉ để tính %), D đường kính m, H chiều cao bồn m (phiếu từ 22/12/2026; phiếu cũ hơn không có thì dùng chiều cao của bồn), hCm số đo cm — từ miệng bồn xuống mặt chất lỏng, không giới hạn, density}: phần còn lại = H × 100 − hCm (0 khi đo tới hoặc sâu hơn đáy bồn), measured_kg = 3,14 × (D ÷ 2)² × (phần còn lại ÷ 100) × density × 1000; hoặc cách cũ; phiếu nạp có chọn số phuy/tote {mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}, cân thực tế ở qty_kg có thể khác n × kg; phiếu cũ theo pallet (unit = pallet): n là số pallet, per số phuy/tote một pallet';
comment on column public.kovanano_tx.measured_kg is
  'Khối lượng đo được (kg). Bảng Đo mức (input.mode = sheet): 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng × 1000, phần còn lại = chiều cao bồn × 100 − số đo hCm (cm), 0 khi đo tới hoặc sâu hơn đáy bồn — cách tính xưởng chốt ngày 22/12/2026, phiếu cũ đã tính lại (migration 026)';
comment on column public.kovanano_tx.volume_l is
  'Thể tích còn trong bồn (L) lúc đo / sau phiếu; bảng Đo mức: 3,14 × r × r × (phần còn lại ÷ 100) × 1000';
comment on column public.kovanano_tx.height_mm is
  'Mức chất lỏng tính từ đáy bồn (mm) lúc đo; bảng Đo mức: phần còn lại × 10 = (chiều cao bồn × 100 − hCm) × 10';
comment on column public.kovanano_tank_stock.fill_pct is
  '% thể tích bồn, như cột Mức trên trang web = balance_l × 100 ÷ thể tích bồn (L), làm tròn 0,1; trống khi bồn chưa có kích thước. Có thể hơn 100 khi đo bằng bảng ra nhiều hơn thể tích bồn (VD bồn 2,1 m³ đường kính 1,274 m cao 1,85 m đầy tới miệng chứa 2,357 m³)';
comment on column public.kovanano_tank_stock.last_measure_kg is
  'Khối lượng (kg) đo được ở lần đo mức gần nhất (bảng đo: 3,14 × r × r × (chiều cao bồn − số đo) × tỉ trọng, tấn × 1000); trống khi bồn chưa đo lần nào';

-- Tự kiểm tra: phiếu đã tính lại đúng số mới; mọi phiếu khác giữ nguyên, không thêm, không mất phiếu nào; chú thích đã đổi
do $$
declare
  bad int;
  list text;
  skipped int;
  note text := col_description('public.kovanano_tx'::regclass,
    (select attnum from pg_attribute where attrelid = 'public.kovanano_tx'::regclass and attname = 'measured_kg'));
begin
  select count(*) into bad
  from pg_temp.kn_26_fix f
  left join public.kovanano_tx x on x.id = f.id
  where x.id is null or x.measured_kg is distinct from f.new_kg or x.volume_l is distinct from f.new_l
     or x.height_mm is distinct from f.new_mm or x.measured_kg < 0 or x.height_mm < 0;
  if bad > 0 then
    raise exception '026: % phiếu chưa đúng số mới', bad;
  end if;
  select count(*) into bad
  from (
    select b.id
    from pg_temp.kn_26_rows b
    left join public.kovanano_tx x on x.id = b.id
    where not exists (select 1 from pg_temp.kn_26_fix f where f.id = b.id) and (x.id is null or md5(row(x.*)::text) <> b.h)
    union all
    select x.id from public.kovanano_tx x where not exists (select 1 from pg_temp.kn_26_rows b where b.id = x.id)
  ) z;
  if bad > 0 then
    raise exception '026: % phiếu khác bị đổi', bad;
  end if;
  if coalesce(note, '') not like '%phần còn lại = chiều cao bồn × 100 − số đo hCm%' then
    raise exception '026: chưa ghi được chú thích cột measured_kg';
  end if;
  select count(*) into skipped from pg_temp.kn_26_sheet u where u.name is null or not (u.deep > 0);
  select string_agg(f.name || ' ' || to_char(f.ts at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI') || ' đo ' || f.h || ' cm: '
                    || coalesce(f.old_kg::text, '—') || ' → ' || f.new_kg || ' kg', '; ' order by f.name, f.ts)
    into list
  from pg_temp.kn_26_fix f;
  raise notice '026: tính lại % phiếu Đo mức theo phần còn lại%; % phiếu đo bằng bảng chưa có chiều cao bồn nên giữ số cũ',
    (select count(*) from pg_temp.kn_26_fix), coalesce(': ' || list, ''), skipped;
end $$;

drop table pg_temp.kn_26_rows, pg_temp.kn_26_sheet, pg_temp.kn_26_fix;
