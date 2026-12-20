-- KovaNano — view kovanano_tank_stock: tồn kho hiện tại của TỪNG BỒN, số liệu như trên trang web.
-- Bản cũ (002) tính gộp cả mã nên sai với mã gồm nhiều bồn (117, 125 và các mã đã bấm "Thêm bồn"), và quy đổi lít theo
-- nguyên liệu trong khi trang web nay theo tỉ trọng của lần đo gần nhất.
-- View chỉ để xem trong Supabase (Table Editor hoặc SQL Editor): select * from public.kovanano_tank_stock;
-- Không đổi dòng dữ liệu nào; trang web và máy chủ API không đọc view này.
--
-- Cách tính giống frontend/js/calc.js (tankUnits, txSplitter, replay); backend/test/stock-view.spec.ts so từng số của view với
-- trang web — đổi cách tính ở trang web thì viết migration mới cho view.
--   * các bồn của mã: extra.parts; mã chưa có parts (117, 125 lúc mới tạo) thì mỗi loại trong extra.models là một bồn
--   * phiếu của bồn nào: extra.part; không ghi thì của bồn extra.basePart; phiếu cũ của 117, 125 theo tên bồn ghi trong phiếu
--   * tồn = lần đo gần nhất + nạp − xuất ± điều chỉnh sau lần đo đó; tỉ trọng theo lần đo gần nhất (chưa đo: 1 kg/L)

drop view if exists public.kovanano_tank_stock;

create view public.kovanano_tank_stock with (security_invoker = true) as
with
-- Mỗi mã bồn. own: đã lưu phần riêng của từng bồn (extra.parts)
code as (
  select t.id, t.code, t.extra,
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
size as (
  select s.id, s.code, s.extra, s.own, s.many, s.i, s.part, s.model, x.own_geo, x.geo ->> 'shape' as shape,
         case when v.mm3 > 0 then v.mm3 / 1e6 end as geo_l,
         case s.model when 'tote' then 1000 when 'phuy' then 200 else left(s.model, -2)::float8 * 1000 end as type_l,
         jsonb_path_query_first(s.part, '$.capL ? (@ > 0)')::float8 as cap_l
  from slot s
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
    select coalesce(
      case z.model when 'tote' then 'Tote' when 'phuy' then 'Phuy' else replace(z.model, '.', ',') end,
      replace((floor(k.l / 1000 * r.k + 0.5) / r.k)::text, '.', ',') || 'm3',
      'Bồn')
    from (select case when k.l < 1000 then 100 else 10 end::float8) r(k)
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
  'Tồn kho hiện tại của từng bồn, số liệu như trên trang web (chỉ để xem). part: số của bồn trong mã gồm nhiều bồn; in_use: đang dùng; *_vn: giờ Việt Nam; slips: số phiếu của bồn';

-- Chú thích của bảng sao lưu theo đúng thời hạn đang giữ (007 ghi 30 ngày)
comment on table public.kovanano_backups is
  'Sao lưu tự động mỗi ngày (JSON nén gzip) do máy chủ API tạo; giữ 365 bản gần nhất (khoảng 1 năm), tối đa 250 MB';

-- Khóa công khai (anon) và tài khoản Supabase (authenticated) không có quyền gì trên view mới (khi hai vai trò này có)
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('revoke all on public.kovanano_tank_stock from %I', r);
    end if;
  end loop;
end $$;

-- Tính thử mọi cột trên dữ liệu đang có: có lỗi thì cả lô migration bị hủy, máy chủ giữ bản đang chạy
do $$
begin
  perform count(s::text) from public.kovanano_tank_stock s;
end $$;
