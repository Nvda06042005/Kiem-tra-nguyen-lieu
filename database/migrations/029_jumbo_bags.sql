-- 029: bao jumbo — yêu cầu ngày 25/12/2026 ("THÊM CÁCH ĐO NGUYÊN LIỆU LÀ JUMBO"; xưởng chọn cả ba: nạp theo bao jumbo, loại chứa mới
-- Jumbo, đo mức bằng đếm bao). Trang web (frontend/js/calc.js, forms.js):
--   - loại bồn mới "jumbo" (extra.models; hình Jumbo, ô Loại = Jumbo — extra.kind 'jumbo'): hàng để nguyên trong bao jumbo, theo dõi
--     như một bồn. Không có thể tích, chiều cao, đường kính chuẩn: xưởng tự nhập thể tích (sức chứa, để tính %), không cần đường kính,
--     chiều cao.
--   - quy cách nạp mới "bao jumbo": extra.pack = {"type": "jumbo", "kg": kg mỗi bao} — xưởng tự nhập kg, không có số điền sẵn; phiếu
--     Nạp chọn được số bao (input = {"mode": "pack", "n", "type": "jumbo", "kg"}) như phuy, tote.
--   - đo mức bồn Jumbo bằng đếm bao: measured_kg = số bao nguyên × kg mỗi bao + kg bao đang dùng dở; phiếu ghi
--     input = {"mode": "bags", "n": số bao nguyên, "kg": kg mỗi bao, "rest": kg bao dở}, density = tỉ trọng đang có của bồn.
--
-- Migration này:
--   1. view kovanano_refill_specs nhận quy cách bao jumbo (trước đây chỉ phuy, tote) — cùng các cột, viết "1 bao jumbo = 1.000 kg"
--   2. view kovanano_tank_stock nhận loại bồn jumbo: cột size ghi "Jumbo" (trước đây loại lạ nên để trống); cùng các cột, cùng cách tính
--      với 019 — chỉ thêm jumbo vào danh sách loại bồn
--   3. chú thích cột extra (bồn), input, unit (phiếu), cột size và hai view
-- Không thêm, sửa hay xóa dòng dữ liệu nào (chưa có bồn hay phiếu nào là jumbo). create or replace view giữ nguyên quyền và chú thích
-- các cột đã có.

-- 1. Quy cách nạp: phuy, tote, bao jumbo — như C.packNorm (frontend/js/calc.js): 0 < kg ≤ 100.000; sai thì để trống
create or replace view public.kovanano_refill_specs with (security_invoker = true) as
select t.id as tank_id,
       t.code,
       p.type as pack_type,
       p.kg as kg_each,
       case when p.type is not null then format('1 %s = %s kg', w.word, f.kg) end as spec,
       case when p.type is not null then format('Khối lượng nạp = số %s × %s kg', w.word, f.kg) end as formula
from public.kovanano_tanks t
left join lateral (
  select x.type, x.kg
  from (
    select t.extra #>> '{pack,type}' as type,
           case when jsonb_typeof(t.extra #> '{pack,kg}') = 'number' then (t.extra #>> '{pack,kg}')::numeric end as kg
    where jsonb_typeof(t.extra -> 'pack') = 'object'
  ) x
  where x.type in ('phuy', 'tote', 'jumbo') and x.kg > 0 and x.kg <= 100000
) p on true
-- Tên loại viết trong câu (như C.packWord): phuy, tote, bao jumbo
cross join lateral (select case p.type when 'jumbo' then 'bao jumbo' else p.type end as word) w
-- Số viết kiểu Việt Nam: 1.000 kg, 180,5 kg
cross join lateral (
  select translate(rtrim(to_char(p.kg, 'FM999,999,990.999'), '.'), ',.', '.,') as kg
) f
order by t.code;

comment on view public.kovanano_refill_specs is
  'Quy cách nạp của từng mã bồn (chỉ để xem; khai báo, sửa ở trang Quy cách nạp trong menu Sổ kho của trang web): pack_type phuy, tote hoặc jumbo (bao jumbo, từ 25/12/2026), kg_each kg mỗi phuy/tote/bao (bao jumbo: xưởng tự nhập), spec viết gọn (VD 1 bao jumbo = 1.000 kg), formula cách tính khối lượng nạp (số phuy/tote/bao × kg_each); mã chưa khai báo để trống';

-- 2. Tồn kho từng bồn: thêm loại jumbo. Cách tính giống frontend/js/calc.js; backend/test/stock-view.spec.ts so từng số của view với
-- trang web (cả bồn Jumbo). Giải thích từng bước: xem 010, 018, 019.
create or replace view public.kovanano_tank_stock with (security_invoker = true) as
with
-- Loại bồn của xưởng: thể tích (L) và chiều cao từ miệng bồn tới đáy (mm; null = chưa có số đo). Jumbo (bao jumbo, từ 029): không
-- có thể tích chuẩn — thể tích là số xưởng tự nhập cho từng bồn
std(model, type_l, type_h) as (
  values ('2m3', 2100::float8, 1850::float8), ('6m3', 6000, 2100), ('7m3', 7200, 2500), ('14m3', 14000, 4940), ('20m3', 20000, 4400),
         ('35m3', 35000, null), ('50m3', 50000, 5800), ('75m3', 75000, null), ('tote', 1000, null), ('phuy', 200, null), ('jumbo', null, null)
),
-- Mỗi mã bồn. own: đã lưu phần riêng của từng bồn (extra.parts) · ref_mm: chiều cao bồn đã khai báo (0 = chưa có)
code as (
  select t.id, t.code, t.extra, t.ref_height_mm::float8 as ref_mm,
         t.geometry || jsonb_build_object('shape', t.shape) as geo,
         case when jsonb_typeof(t.extra -> 'models') = 'array' then t.extra -> 'models' else '[]'::jsonb end as models,
         case when jsonb_typeof(t.extra -> 'parts') = 'array' then jsonb_array_length(t.extra -> 'parts') > 1 else false end as own
  from public.kovanano_tanks t
),
-- Mỗi bồn của mã, theo thứ tự thêm vào. many: mã gồm nhiều bồn.
-- model: loại bồn ("2m3", "tote", "phuy", "jumbo", hoặc cỡ tự gõ "10m3", "2.5m3"); null = chưa chọn
slot as (
  select c.*, coalesce(s.i, 1) as i, coalesce(s.part, '{}'::jsonb) as part, s.model, count(*) over (partition by c.id) > 1 as many
  from code c
  left join lateral (
    select row_number() over (order by e.i)::int as i, case when c.own then e.v end as part, m.model
    from jsonb_array_elements(case when c.own then c.extra -> 'parts' else c.models end) with ordinality as e(v, i)
    cross join lateral (
      select substring(case when c.own then c.models ->> (e.i - 1)::int else e.v #>> '{}' end
                       from '^(?:tote|phuy|jumbo|(?=[0.]*[1-9])[0-9]{1,4}(?:[.][0-9]{1,2})?m3)$') as model
    ) m
    where c.own or m.model is not null
  ) s on true
),
-- Thể tích (L): geo_l theo kích thước đã lưu (của riêng bồn, không có thì của cả mã), type_l theo loại bồn, cap_l số đã nhập
-- geo_d: đường kính (mm) trong kích thước đã lưu; extra.noD = true là chưa ai nhập, số trong đó chỉ là số tạm → null
size as (
  select s.id, s.code, s.extra, s.own, s.many, s.i, s.part, s.model, s.ref_mm, d.type_h, x.own_geo, x.geo ->> 'shape' as shape,
         case when v.mm3 > 0 then v.mm3 / 1e6 end as geo_l,
         case when g.d > 0 and x.geo ->> 'shape' in ('vcyl', 'hcyl') and s.extra -> 'noD' is distinct from 'true'::jsonb then g.d end as geo_d,
         coalesce(d.type_l, case when s.model like '%m3' then left(s.model, -2)::float8 * 1000 end) as type_l,
         jsonb_path_query_first(s.part, '$.capL ? (@ > 0)')::float8 as cap_l
  from slot s
  left join std d on d.model = s.model
  cross join lateral (select coalesce(jsonb_typeof(s.part -> 'geo') = 'object', false)) o(own_geo)
  cross join lateral (select o.own_geo, s.geo || case when o.own_geo then s.part -> 'geo' else '{}'::jsonb end as geo) x
  cross join lateral (
    select coalesce(max(e.value::float8) filter (where e.key = 'D'), 0) as d,
           coalesce(max(e.value::float8) filter (where e.key = 'H'), 0) as h,
           coalesce(max(e.value::float8) filter (where e.key = 'L'), 0) as l,
           coalesce(max(e.value::float8) filter (where e.key = 'W'), 0) as w,
           coalesce(max(e.value::float8) filter (where e.key = 'coneH'), 0) as cone_h,
           coalesce(max(e.value::float8) filter (where e.key = 'coneD'), 0) as cone_d,
           coalesce(max(e.value::float8) filter (where e.key = 'dishZ'), 0) as dish_z,
           coalesce(max(e.value::float8) filter (where e.key = 'headZ'), 0) as head_z
    from jsonb_each(x.geo) e
    where jsonb_typeof(e.value) = 'number'
  ) g
  cross join lateral (select g.cone_d / nullif(g.d, 0)) c(r)
  cross join lateral (
    -- Bồn trụ: π/4 · D² · chiều dài trụ, đáy và đầu bồn quy ra chiều dài trụ có cùng thể tích
    select case x.geo ->> 'shape'
      when 'vcyl' then pi() / 4 * g.d * g.d * (g.h + case x.geo ->> 'bottom'
        when 'cone' then g.cone_h * (1 + c.r + c.r * c.r) / 3
        when 'ellip21' then g.d / 6
        when 'hemi' then g.d / 3
        when 'dish' then g.dish_z * 2 / 3
        else 0 end)
      when 'hcyl' then pi() / 4 * g.d * g.d * (g.l + case x.geo ->> 'heads'
        when 'ellip21' then g.d / 3
        when 'hemi' then g.d * 2 / 3
        when 'tori' then g.d * 0.30939 * 2 / 3
        when 'custom' then g.head_z * 4 / 3
        else 0 end)
      when 'rect' then g.l * g.w * g.h
      when 'table' then 1e6 * (
        select max((e.v ->> 1)::float8)
        from jsonb_array_elements(case when jsonb_typeof(x.geo -> 'table') = 'array' then x.geo -> 'table' else '[]'::jsonb end) e(v)
        where jsonb_typeof(e.v -> 1) = 'number')
    end as mm3
  ) v
),
-- Mã 2 bồn chưa có parts: kích thước chung đang lưu là của bồn có thể tích danh định gần nhất, lệch tới 20%
owner as (
  select distinct on (o.id) o.id, o.i
  from (
    select z.id, z.i, abs(z.geo_l - z.type_l) / z.type_l as off, abs(z.geo_l - sum(z.type_l) over w) / sum(z.type_l) over w as off_all
    from size z
    where z.many and not z.own and z.shape = 'vcyl'
    window w as (partition by z.id)
  ) o
  where o.off <= 0.2 and o.off <= o.off_all
  order by o.id, o.off, o.i
),
-- n: số của bồn trong mã (phiếu ghi ở extra.part) · label: tên theo cỡ ("6m3", "Tote"), nhiều bồn cùng tên thì thêm "số 1", "số 2"
unit as (
  select z.*, o.id is not null as is_owner, n.n, t.label as size_label,
         case when z.many and not z.own_geo then coalesce(z.cap_l, case when o.id is not null then z.geo_l end, z.type_l) else z.geo_l end as litres,
         -- Đường kính (mm): chỉ số người dùng đã nhập, chưa nhập thì trống (không suy ra từ thể tích, chiều cao)
         case when z.own_geo or not z.many or o.id is not null then z.geo_d else jsonb_path_query_first(z.part, '$.D ? (@ > 0)')::float8 end as dia_mm,
         -- Chiều cao bồn trụ đứng (mm): số đã khai báo (của riêng bồn, hoặc của mã), chưa có thì theo loại bồn
         case when (z.many and not z.own_geo) or z.shape = 'vcyl' then coalesce(
           case when z.own then jsonb_path_query_first(z.part, '$.H ? (@ > 0)')::float8
                when not z.many or o.id is not null then nullif(greatest(z.ref_mm, 0), 0) end, z.type_h) end as height_mm,
         t.label || case when count(*) over (partition by z.id, t.label) > 1
           then ' số ' || coalesce(jsonb_path_query_first(z.part, '$.no ? (@ > 0)')::int, row_number() over (partition by z.id, t.label order by z.i))
           else '' end as label
  from size z
  left join owner o on o.id = z.id and o.i = z.i
  cross join lateral (
    select coalesce(jsonb_path_query_first(case when z.many then z.part else jsonb_build_object('n', z.extra -> 'partNo') end, '$.n ? (@ > 0)')::int, z.i)
  ) n(n)
  cross join lateral (select case when z.own_geo then z.geo_l else z.cap_l end) k(l)
  cross join lateral (
    -- Chưa chọn loại: theo thể tích; đúng thể tích của một bồn có sẵn thì mang tên bồn đó (2,1 m³ là 2m3)
    select coalesce(
      case z.model when 'tote' then 'Tote' when 'phuy' then 'Phuy' when 'jumbo' then 'Jumbo' else replace(z.model, '.', ',') end,
      (select d.model from std d where d.model like '%m3' and d.type_l = m.m3 * 1000),
      replace(m.m3::text, '.', ',') || 'm3',
      'Bồn')
    from (select case when k.l < 1000 then 100 else 10 end::float8) r(k)
    cross join lateral (select floor(k.l / 1000 * r.k + 0.5) / r.k) m(m3)
  ) t(label)
),
-- Phiếu không ghi là của bồn nào thì tính cho bồn này
base as (
  select u.id, coalesce(max(u.n) filter (where to_jsonb(u.n) = u.extra -> 'basePart'), max(u.n) filter (where u.is_owner), max(u.n) filter (where u.i = 1)) as n
  from unit u
  group by u.id
),
-- Phiếu cũ của 117, 125 (ghi lúc cả mã còn chung một sổ) gọi bồn bằng tên lúc đó: tên → số của bồn
old_name as (
  select c.id, e.key as name, e.value::int as n
  from code c
  cross join lateral jsonb_each(case when jsonb_typeof(c.extra -> 'oldNames') = 'object' then c.extra -> 'oldNames' else '{}'::jsonb end) e
  where jsonb_typeof(e.value) = 'number'
  union all
  select u.id, u.label, u.n
  from unit u
  where u.many and coalesce(jsonb_typeof(u.extra -> 'oldNames') <> 'object', true)
    and not exists (select 1 from unit v where v.id = u.id and v.part ? 'n')
),
-- Mỗi phiếu thuộc đúng một bồn; phiếu đo cũ ghi cả hai bồn (input.parts) thì tách thành hai
slip as (
  select x.tank_id, x.id, x.type, x.ts, x.created_ms, x.qty_kg, x.density, coalesce(p.n, m.n, o.n, b.n) as n,
         greatest(case when m.found > 1 then m.kg else x.measured_kg end, 0) as measured_kg
  from public.kovanano_tx x
  join base b on b.id = x.tank_id
  cross join lateral (select jsonb_path_query_first(x.extra, '$.part ? (@ > 0)')::int) p(n)
  left join lateral (
    select d.n, jsonb_path_query_first(e.v, '$.kg ? (@ > 0)')::numeric as kg, count(*) over () as found
    from jsonb_array_elements(case when jsonb_typeof(x.input -> 'parts') = 'array' then x.input -> 'parts' else '[]'::jsonb end) e(v)
    join old_name d on d.id = x.tank_id and d.name = e.v ->> 'name'
    where x.type = 'measure' and p.n is null
  ) m on true
  left join old_name o on o.id = x.tank_id and o.name = x.extra ->> 'use' and p.n is null and m.n is null
),
last_measure as (
  select distinct on (s.tank_id, s.n) s.*
  from slip s
  where s.type = 'measure'
  order by s.tank_id, s.n, s.ts desc, s.created_ms desc, s.id desc
),
stock as (
  select s.tank_id, s.n, count(*) as slips, max(s.ts) filter (where s.type = 'refill') as last_refill_at,
         coalesce(max(l.measured_kg), 0) + coalesce(
           sum(case s.type when 'refill' then abs(s.qty_kg) when 'usage' then -abs(s.qty_kg) else s.qty_kg end)
             filter (where s.type <> 'measure' and (l.id is null or (s.ts, s.created_ms, s.id) > (l.ts, l.created_ms, l.id))), 0) as kg,
         coalesce((array_agg(s.density order by s.ts desc, s.created_ms desc, s.id desc) filter (where s.type = 'measure' and s.density > 0))[1], 1) as density
  from slip s
  left join last_measure l on l.tank_id = s.tank_id and l.n = s.n
  group by s.tank_id, s.n
)
select u.id || case when u.many then '~' || u.n else '' end as tank_id,
       u.code,
       case when u.many then u.n end as part,
       u.code || case when u.many then ' (' || u.label || ')' else '' end as name,
       case when u.model is not null then u.size_label end as size,
       u.extra -> 'active' is distinct from 'false'::jsonb
         and (u.part -> 'off' is distinct from 'true'::jsonb or bool_and(u.part -> 'off' is not distinct from 'true'::jsonb) over (partition by u.id)) as in_use,
       round(u.litres::numeric / 1000, 3) as volume_m3,
       round(u.dia_mm::numeric / 1000, 3) as diameter_m,
       round(u.height_mm::numeric / 1000, 3) as height_m,
       round(coalesce(k.kg, 0), 3) as balance_kg,
       round(coalesce(k.kg / k.density, 0), 3) as balance_l,
       round((coalesce(k.kg / k.density, 0) * 100 / u.litres)::numeric, 1) as fill_pct,
       coalesce(k.density, 1) as density,
       l.measured_kg as last_measure_kg,
       l.ts at time zone 'Asia/Ho_Chi_Minh' as last_measure_vn,
       k.last_refill_at at time zone 'Asia/Ho_Chi_Minh' as last_refill_vn,
       coalesce(k.slips, 0) as slips
from unit u
left join stock k on k.tank_id = u.id and k.n = u.n
left join last_measure l on l.tank_id = u.id and l.n = u.n
order by u.code, u.i;

comment on view public.kovanano_tank_stock is
  'Tồn kho hiện tại của từng bồn, số liệu như trên trang web (chỉ để xem). part: số của bồn trong mã gồm nhiều bồn; size: loại bồn (2m3, 14m3, Tote, Phuy, Jumbo…; trống = chưa chọn); in_use: đang dùng; diameter_m: đường kính xưởng đã nhập (trống = chưa có); height_m: chiều cao bồn từ miệng tới đáy (trống = chưa có); *_vn: giờ Việt Nam; slips: số phiếu của bồn';
comment on column public.kovanano_tank_stock.size is
  'Loại bồn: 2m3, 6m3, 7m3, 14m3, 20m3, 35m3, 50m3, 75m3, Tote, Phuy, Jumbo (hàng để nguyên trong bao jumbo, đo mức bằng đếm bao; thể tích xưởng tự nhập) hoặc cỡ tự nhập (VD 10m3) — giống dòng nhỏ dưới mã bồn ở bảng Bồn chứa trên trang web (bồn pasti trang web ghi thêm tên gọi, VD "P5 · 14m3"); mã gồm nhiều bồn: loại của từng bồn. Trống = chưa chọn loại bồn (trang web ghi "chưa chọn loại bồn"; chọn ở nút Sửa của bồn)';

-- 3. Chú thích cột của bảng
comment on column public.kovanano_tanks.extra is
  'Thông tin thêm của bồn do trang web ghi (JSON): models loại bồn (2m3 … 75m3, tote, phuy, jumbo, cỡ tự nhập VD 10m3), parts từng bồn của mã gồm nhiều bồn {n số của bồn, capL thể tích (L), D đường kính (mm, không có = chưa nhập), H chiều cao bồn (mm), kind, off, alert}, group nhóm giám sát, kind loại (liquid, powder, tote, drum, jumbo), alert ngưỡng cảnh báo, active=false không dùng, noD=true chưa có đường kính, pack quy cách nạp {type: phuy|tote|jumbo, kg: kg mỗi phuy/tote/bao jumbo}';
comment on column public.kovanano_tx.unit is
  'Đơn vị của số lượng đã nhập ở phiếu: kg, t (tấn), L; phiếu cũ nhập theo quy cách nạp: phuy, tote, pallet. Số kg luôn ở qty_kg (phiếu nạp chọn số phuy/tote/bao jumbo ghi số đó ở input)';
comment on column public.kovanano_tx.input is
  'Số đã nhập ở phiếu: đo mức theo bảng {mode: sheet, V thể tích bồn m³ (chỉ để tính %), D đường kính m, H chiều cao bồn m — D, H là số đang lưu ở bồn: sửa đường kính / chiều cao bồn thì phiếu đo của bồn được tính lại theo số mới (từ 23/12/2026, migration 028), hCm số đo cm — từ miệng bồn xuống mặt chất lỏng, không giới hạn, density}: phần còn lại = H × 100 − hCm (0 khi đo tới hoặc sâu hơn đáy bồn), measured_kg = 3,14 × (D ÷ 2)² × (phần còn lại ÷ 100) × density × 1000; đo mức bồn Jumbo bằng đếm bao {mode: bags, n số bao nguyên, kg kg mỗi bao, rest kg bao đang dùng dở}: measured_kg = n × kg + rest (từ 25/12/2026, migration 029); hoặc cách cũ; phiếu nạp có chọn số phuy/tote/bao jumbo {mode: pack, n: số phuy/tote/bao, type: phuy|tote|jumbo, kg: kg mỗi phuy/tote/bao lúc nạp}, cân thực tế ở qty_kg có thể khác n × kg; phiếu cũ theo pallet (unit = pallet): n là số pallet, per số phuy/tote một pallet';

-- Tự kiểm tra — sai thì cả lô migration bị hủy, máy chủ giữ bản đang chạy:
--   hai view tính được trên dữ liệu đang có, vẫn chạy với quyền của người xem; một bồn Jumbo thử (rồi hủy) hiện size = Jumbo, quy cách
--   bao jumbo hiện đúng câu; chú thích mới đã ghi, chú thích cũ của các cột view (022, 026, 027) vẫn còn
do $$
declare
  v text;
  probe_size text;
  probe_spec text;
  missing text;
begin
  perform count(s::text) from public.kovanano_refill_specs s;
  perform count(s::text) from public.kovanano_tank_stock s;
  foreach v in array array['kovanano_refill_specs', 'kovanano_tank_stock'] loop
    if not exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relname = v and 'security_invoker=true' = any (c.reloptions)) then
      raise exception '029: view % phải chạy với quyền của người xem (security_invoker)', v;
    end if;
  end loop;

  -- Bồn thử: thêm trong khối con rồi hủy ngay (không để lại dòng nào, nhật ký cũng hủy theo)
  begin
    insert into public.kovanano_tanks (id, code, name, shape, geometry, extra)
    values ('kn029_probe', '__kn029_probe__', 'Bồn thử 029', 'vcyl', '{"D": 2154, "H": 2744.6, "bottom": "flat"}'::jsonb,
            '{"models": ["jumbo"], "noD": true, "pack": {"type": "jumbo", "kg": 1000}}'::jsonb);
    select s.size into probe_size from public.kovanano_tank_stock s where s.tank_id = 'kn029_probe';
    select r.spec into probe_spec from public.kovanano_refill_specs r where r.tank_id = 'kn029_probe';
    raise exception using errcode = 'P0001', message = 'kn029_rollback';
  exception when raise_exception then
    if sqlerrm <> 'kn029_rollback' then raise; end if;
  end;
  if probe_size is distinct from 'Jumbo' then
    raise exception '029: bồn Jumbo phải có size = Jumbo trong kovanano_tank_stock (đang ra %)', coalesce(probe_size, 'trống');
  end if;
  if probe_spec is distinct from '1 bao jumbo = 1.000 kg' then
    raise exception '029: quy cách bao jumbo phải viết "1 bao jumbo = 1.000 kg" (đang ra %)', coalesce(probe_spec, 'trống');
  end if;
  if exists (select 1 from public.kovanano_tanks where id = 'kn029_probe') then
    raise exception '029: bồn thử chưa được hủy';
  end if;

  if coalesce(obj_description('public.kovanano_refill_specs'::regclass, 'pg_class'), '') not like '%bao jumbo%'
     or coalesce(col_description('public.kovanano_tank_stock'::regclass,
          (select attnum from pg_attribute where attrelid = 'public.kovanano_tank_stock'::regclass and attname = 'size')), '') not like '%Jumbo%'
     or coalesce(col_description('public.kovanano_tx'::regclass,
          (select attnum from pg_attribute where attrelid = 'public.kovanano_tx'::regclass and attname = 'input')), '') not like '%mode: bags%'
     or coalesce(col_description('public.kovanano_tanks'::regclass,
          (select attnum from pg_attribute where attrelid = 'public.kovanano_tanks'::regclass and attname = 'extra')), '') not like '%phuy|tote|jumbo%' then
    raise exception '029: chưa ghi được chú thích mới';
  end if;
  -- Chú thích các cột của view tồn kho (022, 026, 027) phải còn nguyên sau create or replace
  select string_agg(a.attname, ', ') into missing
  from pg_attribute a
  where a.attrelid = 'public.kovanano_tank_stock'::regclass and a.attnum > 0 and not a.attisdropped
    and a.attname in ('volume_m3', 'balance_kg', 'balance_l', 'fill_pct', 'density', 'last_measure_kg', 'size')
    and col_description(a.attrelid, a.attnum) is null;
  if missing is not null then
    raise exception '029: mất chú thích cột của kovanano_tank_stock: %', missing;
  end if;
  raise notice '029: bao jumbo — kovanano_tank_stock ghi size Jumbo, kovanano_refill_specs nhận quy cách bao jumbo, chú thích đã cập nhật';
end $$;
