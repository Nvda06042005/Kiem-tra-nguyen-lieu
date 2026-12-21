-- KovaNano — đường kính bồn do xưởng tự nhập: bồn nào chưa ai nhập thì đúng là chưa có dữ liệu (yêu cầu ngày 21/12/2026).
--
-- Lúc tạo (005, 006) bồn nào cũng mang số tạm đường kính 1,2 m để ra được thể tích. 012 đã bỏ số tạm đó ở bồn từ 6 m³ trở lên nhưng
-- còn để lại cho bồn 2m3, tote và bồn chưa chọn loại, nên trang web hiện 1,2 m như số thật dù không ai nhập.
--
-- Migration này:
--   1. tạo lại view kovanano_tank_stock: thêm cột diameter_m (đường kính đã nhập, trống = chưa có)
--   2. đường kính 1,2 m mà nhật ký kovanano_audit không có lần nào người dùng nhập → chưa có đường kính: extra.noD = true; bồn của mã
--      gồm nhiều bồn thì bỏ D ở extra.parts[]. Đường kính đã nhập trên trang web giữ nguyên, kể cả khi số nhập đúng là 1,2 m
--   3. chú thích cột geometry, extra
-- Không đổi thể tích, chiều cao của bồn nào (tự kiểm tra ở cuối); không thêm, sửa hay xóa phiếu nào.

-- Thể tích, chiều cao từng bồn trước khi đổi, để so lại ở cuối
create temporary table kn_before on commit drop as
  select tank_id, name, volume_m3, height_m from public.kovanano_tank_stock;

drop view public.kovanano_tank_stock;

-- Cách tính giống frontend/js/calc.js (tankUnits, tankHeight, txSplitter, replay); backend/test/stock-view.spec.ts so từng số của
-- view với trang web — đổi cách tính ở trang web thì viết migration mới cho view. Giải thích từng bước: xem 010, 018.
create view public.kovanano_tank_stock with (security_invoker = true) as
with
-- Loại bồn của xưởng: thể tích (L) và chiều cao từ miệng bồn tới đáy (mm; null = chưa có số đo)
std(model, type_l, type_h) as (
  values ('2m3', 2100::float8, 1850::float8), ('6m3', 6000, 2100), ('7m3', 7200, 2500), ('14m3', 14000, 4940), ('20m3', 20000, 4400),
         ('35m3', 35000, null), ('50m3', 50000, 5800), ('75m3', 75000, null), ('tote', 1000, null), ('phuy', 200, null)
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
-- model: loại bồn ("2m3", "tote", "phuy", hoặc cỡ tự gõ "10m3", "2.5m3"); null = chưa chọn
slot as (
  select c.*, coalesce(s.i, 1) as i, coalesce(s.part, '{}'::jsonb) as part, s.model, count(*) over (partition by c.id) > 1 as many
  from code c
  left join lateral (
    select row_number() over (order by e.i)::int as i, case when c.own then e.v end as part, m.model
    from jsonb_array_elements(case when c.own then c.extra -> 'parts' else c.models end) with ordinality as e(v, i)
    cross join lateral (
      select substring(case when c.own then c.models ->> (e.i - 1)::int else e.v #>> '{}' end
                       from '^(?:tote|phuy|(?=[0.]*[1-9])[0-9]{1,4}(?:[.][0-9]{1,2})?m3)$') as model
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
      case z.model when 'tote' then 'Tote' when 'phuy' then 'Phuy' else replace(z.model, '.', ',') end,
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
  'Tồn kho hiện tại của từng bồn, số liệu như trên trang web (chỉ để xem). part: số của bồn trong mã gồm nhiều bồn; in_use: đang dùng; diameter_m: đường kính xưởng đã nhập (trống = chưa có); height_m: chiều cao bồn từ miệng tới đáy (trống = chưa có); *_vn: giờ Việt Nam; slips: số phiếu của bồn';

-- View tạo lại nên khóa lại như trước: khóa công khai (anon) và tài khoản Supabase (authenticated) không có quyền gì (khi hai vai
-- trò này có)
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('revoke all on public.kovanano_tank_stock from %I', r);
    end if;
  end loop;
end $$;

with
-- Dòng bồn trụ đứng đang lưu (src = 0) và mọi lần người dùng ghi bồn đó trên trang web (nhật ký có actor), kể từ lần cuối dòng được
-- thêm vào; thêm bồn mà để nguyên kích thước mặc định 1,2 × 1,5 m thì không tính là đã nhập
img(row_id, src, side, r) as (
  select t.id, 0::bigint, 'now', to_jsonb(t)
  from public.kovanano_tanks t
  where t.shape = 'vcyl'
  union all
  select a.row_id, a.id, s.side, s.r
  from public.kovanano_audit a
  cross join lateral (values ('old', a.old_row), ('new', a.new_row)) s(side, r)
  where a.table_name = 'kovanano_tanks' and a.actor is not null and a.new_row is not null and s.r is not null
    and not (a.op = 'INSERT' and a.new_row -> 'geometry' @> '{"D": 1200, "H": 1500}')
    and a.id >= coalesce((select max(i.id) from public.kovanano_audit i where i.table_name = a.table_name and i.row_id = a.row_id and i.op = 'INSERT'), 0)
),
-- Đường kính d (mm, null = chưa có) của từng bồn trong mỗi dòng đó. n: số của bồn trong mã, không đổi khi thêm / xóa bồn khác; mã chỉ
-- có một bồn: extra.partNo, không có thì 1. Mã 2 bồn chưa lưu riêng từng bồn (117, 125): kích thước chung tính cho cả hai
dia(row_id, src, side, own, n, d) as (
  select i.row_id, i.src, i.side, o.own, p.n, p.d
  from img i
  cross join lateral (select case when jsonb_typeof(i.r #> '{extra,parts}') = 'array' then jsonb_array_length(i.r #> '{extra,parts}') > 1 else false end) o(own)
  cross join lateral (select case when jsonb_typeof(i.r #> '{extra,models}') = 'array' then jsonb_array_length(i.r #> '{extra,models}') else 0 end) m(k)
  cross join lateral (
    select coalesce(jsonb_path_query_first(e.v, '$.n ? (@ > 0)')::int, e.i::int), jsonb_path_query_first(e.v, '$.D ? (@ > 0)')::float8
    from jsonb_array_elements(case when o.own then i.r #> '{extra,parts}' else '[]'::jsonb end) with ordinality e(v, i)
    union all
    select case when m.k > 1 then x.n else coalesce(jsonb_path_query_first(i.r, '$.extra.partNo ? (@ > 0)')::int, 1) end,
           case when i.r #> '{extra,noD}' is distinct from 'true'::jsonb then jsonb_path_query_first(i.r, '$.geometry.D ? (@ > 0)')::float8 end
    from generate_series(1, greatest(m.k, 1)) x(n)
    where not o.own
  ) p(n, d)
),
-- Bồn đang ghi 1,2 m mà không có lần nào người dùng đổi đường kính của bồn đó thành 1,2 m
blank as (
  select c.row_id, bool_or(c.own) as own, array_agg(c.n) as ns
  from dia c
  where c.side = 'now' and c.d = 1200
    and not exists (
      select 1
      from dia w
      left join dia b on b.row_id = w.row_id and b.src = w.src and b.side = 'old' and b.n = w.n
      where w.row_id = c.row_id and w.side = 'new' and w.n = c.n and w.d = 1200 and b.d is distinct from 1200
    )
  group by c.row_id
)
update public.kovanano_tanks t
   set extra = t.extra || jsonb_build_object('updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
               || case when b.own then jsonb_build_object('parts', (
                    select jsonb_agg(case when coalesce(jsonb_path_query_first(e.v, '$.n ? (@ > 0)')::int, e.i::int) = any (b.ns) then e.v - 'D' else e.v end order by e.i)
                    from jsonb_array_elements(t.extra -> 'parts') with ordinality e(v, i)))
                  else '{"noD": true}'::jsonb end
  from blank b
 where t.id = b.row_id;

comment on column public.kovanano_tanks.geometry is
  'Kích thước trong lòng bồn (mm): D đường kính, H chiều cao thân bồn tính ra từ thể tích và đường kính (chiều cao đo thật ở cột ref_height_mm)… Khi extra.noD = true thì bồn CHƯA CÓ đường kính: D và H ở đây chỉ là số tạm để ra đúng thể tích, không phải số đo. Mã gồm nhiều bồn: kích thước từng bồn ở extra.parts. Xem nhanh ở view kovanano_tank_stock';
comment on column public.kovanano_tanks.extra is
  'Thông tin thêm của bồn do trang web ghi (JSON): models loại bồn, parts từng bồn của mã gồm nhiều bồn {n số của bồn, capL thể tích (L), D đường kính (mm, không có = chưa nhập), H chiều cao bồn (mm), kind, off, alert}, group nhóm giám sát, kind loại, alert ngưỡng cảnh báo, active=false không dùng, noD=true chưa có đường kính, pack quy cách nạp {type: phuy|tote, kg: kg mỗi phuy/tote}';

-- Tự kiểm tra: thể tích, chiều cao của từng bồn y như trước; bồn trụ đứng chưa có ai sửa trên trang web thì không còn ghi 1,2 m;
-- view vẫn chạy với quyền của người xem — sai thì cả lô migration bị hủy, máy chủ giữ bản đang chạy
do $$
declare bad text;
begin
  select string_agg(b.name, ', ') into bad
  from pg_temp.kn_before b
  left join public.kovanano_tank_stock v on v.tank_id = b.tank_id
  where v.tank_id is null or v.volume_m3 is distinct from b.volume_m3 or v.height_m is distinct from b.height_m;
  if bad is not null then
    raise exception 'Thể tích, chiều cao của bồn bị đổi: %', bad;
  end if;
  select string_agg(v.name, ', ') into bad
  from public.kovanano_tank_stock v
  join public.kovanano_tanks t on t.id = split_part(v.tank_id, '~', 1)
  where t.shape = 'vcyl' and v.diameter_m = 1.2 and not jsonb_path_exists(t.extra, '$.parts[*].geo')
    and not exists (select 1 from public.kovanano_audit a where a.table_name = 'kovanano_tanks' and a.row_id = t.id and a.actor is not null);
  if bad is not null then
    raise exception 'Bồn chưa ai nhập đường kính mà còn ghi 1,2 m: %', bad;
  end if;
  if not exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relname = 'kovanano_tank_stock' and 'security_invoker=true' = any (c.reloptions)) then
    raise exception 'View kovanano_tank_stock phải chạy với quyền của người xem (security_invoker)';
  end if;
end $$;
