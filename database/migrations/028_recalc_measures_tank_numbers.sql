-- 028: tính lại mọi phiếu Đo mức bằng bảng theo đường kính, chiều cao ĐANG LƯU Ở BỒN — yêu cầu ngày 23/12/2026 ("giờ cái bồn tui
-- thêm đầy đủ số rồi giờ cập nhật công thức lại đi"): xưởng đã nhập đủ đường kính, chiều cao các bồn ở trang web.
--   phần còn lại (cm) = chiều cao bồn × 100 − h          (h: chiều cao phần đo được, từ miệng bồn xuống mặt chất lỏng)
--   khối lượng (tấn)  = 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng          (như migration 026; frontend/js/calc.js: sheetMass)
-- Khác 026: 026 tính theo đường kính ghi trong phiếu và bỏ qua phiếu của bồn lúc đó chưa có chiều cao; bản này lấy đường kính, chiều
-- cao đang lưu ở bồn (cột diameter_m, height_m của view kovanano_tank_stock — đúng số trang web dùng) nên phiếu của bồn mới nhập chiều
-- cao, phiếu ghi trước khi xưởng sửa đường kính / chiều cao đều ra số theo số mới. Từ bản này trang web cũng tự tính lại phiếu đo cũ
-- của bồn mỗi khi sửa đường kính / chiều cao bồn, ghi cùng lần lưu bồn (calc.js: sheetRecalc).
-- Migration này:
--   1. Phiếu Đo mức bằng bảng (input.mode = sheet) của bồn có đủ đường kính và chiều cao (số đang lưu ở bồn; bồn chưa có số nào thì
--      số ghi trong phiếu): tính lại measured_kg, volume_l, height_mm (= phần còn lại × 10) theo số đo hCm và tỉ trọng của phiếu, ghi
--      đường kính, chiều cao đã dùng vào input.D, input.H. View làm tròn tới mm: số trong phiếu lệch số của bồn không quá 0,5 mm thì
--      giữ số trong phiếu. Không đổi: phiếu đã đúng số, phiếu của bồn chưa đủ số, phiếu nhập kiểu khác, phiếu nạp / xuất / điều chỉnh,
--      phiếu của mã gồm nhiều bồn không ghi là của bồn nào (từ 017 không còn). Mỗi dòng sửa có trong kovanano_audit (lấy lại được).
--   2. Sửa chú thích cột input, measured_kg của kovanano_tx.

-- Mọi phiếu trước khi sửa (để kiểm tra phiếu khác không đổi)
create temp table kn_28_rows as
  select x.id, md5(row(x.*)::text) as h from public.kovanano_tx x;

-- Phiếu đo bằng bảng, kèm đường kính, chiều cao đang lưu ở bồn của phiếu (mã gồm nhiều bồn: bồn số extra.part)
create temp table kn_28_sheet as
with m as (
  select x.id, x.tank_id, x.ts, x.measured_kg, x.volume_l, x.height_mm, x.extra,
         (x.input ->> 'hCm')::float8 as h,
         case when jsonb_typeof(x.input -> 'D') = 'number' and (x.input ->> 'D')::float8 > 0 then (x.input ->> 'D')::float8 end as slip_d,
         case when jsonb_typeof(x.input -> 'H') = 'number' and (x.input ->> 'H')::float8 > 0 then (x.input ->> 'H')::float8 end as slip_h,
         coalesce(nullif(x.density, 0)::float8, nullif(x.input ->> 'density', '')::float8, 1) as den
  from public.kovanano_tx x
  where x.type = 'measure' and x.input ->> 'mode' = 'sheet' and jsonb_typeof(x.input -> 'hCm') = 'number'
    and jsonb_typeof(x.input -> 'parts') is distinct from 'array'
)
select m.*, s.name, nullif(s.diameter_m, 0)::float8 as tank_d, nullif(s.height_m, 0)::float8 as tank_h
from m
left join public.kovanano_tank_stock s
  on s.tank_id = m.tank_id || case when s.part is null then '' else '~' || coalesce(m.extra ->> 'part', '') end;

-- Số dùng để tính: của bồn (lệch số trong phiếu không quá 0,5 mm thì giữ số trong phiếu); bồn chưa có thì số trong phiếu
create temp table kn_28_use as
select u.*,
       case when u.tank_d is null then u.slip_d
            when u.slip_d is not null and abs(u.slip_d - u.tank_d) <= 0.0005 + 1e-9 then u.slip_d
            else u.tank_d end as d_used,
       case when u.tank_h is null then u.slip_h
            when u.slip_h is not null and abs(u.slip_h - u.tank_h) <= 0.0005 + 1e-9 then u.slip_h
            else u.tank_h end as h_used
from pg_temp.kn_28_sheet u;

-- Phiếu cần tính lại và số mới
create temp table kn_28_fix as
select u.id, u.name, u.ts, u.h, u.d_used, u.h_used, u.slip_d, u.slip_h, u.measured_kg as old_kg,
       round((k.m3 * u.den * 1000)::numeric, 3) as new_kg,
       round((k.m3 * 1000)::numeric, 3) as new_l,
       round((l.left_cm * 10)::numeric, 3) as new_mm
from pg_temp.kn_28_use u
cross join lateral (select case when u.h >= u.h_used * 100 - 1e-9 then 0::float8 else u.h_used * 100 - u.h end as left_cm) l  -- phần còn lại (cm)
cross join lateral (select 3.14::float8 * (u.d_used / 2) * (u.d_used / 2) * (l.left_cm / 100) as m3) k                       -- π = 3,14 như bảng đo
where u.name is not null and u.d_used > 0 and u.h_used > 0 and u.h >= 0
  and (round((k.m3 * u.den * 1000)::numeric, 3) is distinct from u.measured_kg
       or round((k.m3 * 1000)::numeric, 3) is distinct from u.volume_l
       or round((l.left_cm * 10)::numeric, 3) is distinct from u.height_mm
       or u.slip_d is distinct from u.d_used
       or u.slip_h is distinct from u.h_used);

update public.kovanano_tx x
set measured_kg = f.new_kg, volume_l = f.new_l, height_mm = f.new_mm,
    input = x.input || jsonb_build_object('D', f.d_used, 'H', f.h_used)
from pg_temp.kn_28_fix f
where x.id = f.id;

comment on column public.kovanano_tx.input is
  'Số đã nhập ở phiếu: đo mức theo bảng {mode: sheet, V thể tích bồn m³ (chỉ để tính %), D đường kính m, H chiều cao bồn m — D, H là số đang lưu ở bồn: sửa đường kính / chiều cao bồn thì phiếu đo của bồn được tính lại theo số mới (từ 23/12/2026, migration 028), hCm số đo cm — từ miệng bồn xuống mặt chất lỏng, không giới hạn, density}: phần còn lại = H × 100 − hCm (0 khi đo tới hoặc sâu hơn đáy bồn), measured_kg = 3,14 × (D ÷ 2)² × (phần còn lại ÷ 100) × density × 1000; hoặc cách cũ; phiếu nạp có chọn số phuy/tote {mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}, cân thực tế ở qty_kg có thể khác n × kg; phiếu cũ theo pallet (unit = pallet): n là số pallet, per số phuy/tote một pallet';
comment on column public.kovanano_tx.measured_kg is
  'Khối lượng đo được (kg). Bảng Đo mức (input.mode = sheet): 3,14 × r × r × (phần còn lại ÷ 100) × tỉ trọng × 1000, phần còn lại = chiều cao bồn × 100 − số đo hCm (cm), 0 khi đo tới hoặc sâu hơn đáy bồn — cách tính xưởng chốt ngày 22/12/2026; đường kính, chiều cao là số đang lưu ở bồn (phiếu cũ tính lại ngày 23/12/2026, migration 028; sửa kích thước bồn thì trang web tính lại phiếu đo của bồn đó)';

-- Tự kiểm tra: phiếu đã tính lại đúng số mới; mọi phiếu khác giữ nguyên, không thêm, không mất phiếu nào; chú thích đã đổi
do $$
declare
  bad int;
  list text;
  skipped int;
  note text := col_description('public.kovanano_tx'::regclass,
    (select attnum from pg_attribute where attrelid = 'public.kovanano_tx'::regclass and attname = 'input'));
begin
  select count(*) into bad
  from pg_temp.kn_28_fix f
  left join public.kovanano_tx x on x.id = f.id
  where x.id is null or x.measured_kg is distinct from f.new_kg or x.volume_l is distinct from f.new_l
     or x.height_mm is distinct from f.new_mm or x.measured_kg < 0 or x.height_mm < 0
     or (x.input ->> 'D')::float8 is distinct from f.d_used or (x.input ->> 'H')::float8 is distinct from f.h_used
     or x.input ->> 'mode' is distinct from 'sheet';
  if bad > 0 then
    raise exception '028: % phiếu chưa đúng số mới', bad;
  end if;
  select count(*) into bad
  from (
    select b.id
    from pg_temp.kn_28_rows b
    left join public.kovanano_tx x on x.id = b.id
    where not exists (select 1 from pg_temp.kn_28_fix f where f.id = b.id) and (x.id is null or md5(row(x.*)::text) <> b.h)
    union all
    select x.id from public.kovanano_tx x where not exists (select 1 from pg_temp.kn_28_rows b where b.id = x.id)
  ) z;
  if bad > 0 then
    raise exception '028: % phiếu khác bị đổi', bad;
  end if;
  if coalesce(note, '') not like '%D, H là số đang lưu ở bồn%' then
    raise exception '028: chưa ghi được chú thích cột input';
  end if;
  select count(*) into skipped from pg_temp.kn_28_use u where u.name is null or not (u.d_used > 0 and u.h_used > 0);
  select string_agg(f.name || ' ' || to_char(f.ts at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI') || ' đo ' || f.h || ' cm (Ø '
                    || f.d_used || ' m, cao ' || f.h_used || ' m): ' || coalesce(f.old_kg::text, '—') || ' → ' || f.new_kg || ' kg',
                    '; ' order by f.name, f.ts)
    into list
  from pg_temp.kn_28_fix f;
  raise notice '028: tính lại % phiếu Đo mức theo đường kính, chiều cao đang lưu ở bồn%; % phiếu đo bằng bảng của bồn chưa đủ đường kính, chiều cao nên giữ nguyên',
    (select count(*) from pg_temp.kn_28_fix), coalesce(': ' || list, ''), skipped;
end $$;

drop table pg_temp.kn_28_rows, pg_temp.kn_28_sheet, pg_temp.kn_28_use, pg_temp.kn_28_fix;
