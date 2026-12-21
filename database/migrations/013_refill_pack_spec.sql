-- KovaNano — quy cách nạp theo mã bồn: VD bồn 101 nạp theo pallet, 1 pallet = 4 phuy × 200 kg = 800 kg; nguyên liệu về bằng tote
-- thì 1 tote = 1.000 kg.
-- Trang web lưu quy cách ở cột extra của bồn (dòng của mã, dùng chung cho mọi bồn của mã):
--   pack = { "type": "phuy" | "tote", "kg": khối lượng mỗi phuy / tote, "per": số phuy / tote trên một pallet (1–100) }
-- Phiếu Nạp nhập theo quy cách ghi unit = 'pallet' | 'phuy' | 'tote' và input = { "mode": "pack", "n": số đã nhập, "type", "kg",
-- "per" } (chép quy cách lúc nạp). qty_kg vẫn là số kg như mọi phiếu nên tồn kho và view kovanano_tank_stock không đổi cách tính.
--
-- Migration này:
--   1. view kovanano_refill_specs: quy cách nạp của từng mã bồn, để xem trong Supabase (cùng điều kiện hợp lệ với trang web)
--   2. điền quy cách của bồn 101 như xưởng báo: 1 pallet = 4 phuy × 200 kg; bồn 101 đã có quy cách hợp lệ thì giữ nguyên
--   3. chú thích cột extra (bồn), unit, input (giao dịch)
-- Không thêm, sửa hay xóa giao dịch nào.

create view public.kovanano_refill_specs with (security_invoker = true) as
select t.id as tank_id,
       t.code,
       p.type as pack_type,
       p.kg as kg_each,
       p.per::int as per_pallet,
       p.kg * p.per as pallet_kg,
       case when p.per > 1 then format('1 pallet = %s %s × %s kg = %s kg', p.per::int, p.type, f.kg, f.pallet)
            when p.type is not null then format('1 %s = %s kg', p.type, f.kg) end as spec
from public.kovanano_tanks t
-- Như C.packNorm (frontend/js/calc.js): loại phuy / tote, 0 < kg ≤ 100.000, per nguyên 1–100 (không ghi thì 1); sai thì để trống
left join lateral (
  select x.type, x.kg, x.per
  from (
    select t.extra #>> '{pack,type}' as type,
           case when jsonb_typeof(t.extra #> '{pack,kg}') = 'number' then (t.extra #>> '{pack,kg}')::numeric end as kg,
           case when coalesce(jsonb_typeof(t.extra #> '{pack,per}'), 'null') = 'null' or t.extra #>> '{pack,per}' = '' then 1
                when jsonb_typeof(t.extra #> '{pack,per}') = 'number' then (t.extra #>> '{pack,per}')::numeric end as per
    where jsonb_typeof(t.extra -> 'pack') = 'object'
  ) x
  where x.type in ('phuy', 'tote') and x.kg > 0 and x.kg <= 100000 and x.per between 1 and 100 and x.per = trunc(x.per)
) p on true
-- Số viết kiểu Việt Nam: 1.000 kg, 180,5 kg
cross join lateral (
  select translate(rtrim(to_char(p.kg, 'FM999,999,990.999'), '.'), ',.', '.,') as kg,
         translate(rtrim(to_char(p.kg * p.per, 'FM999,999,999,990.999'), '.'), ',.', '.,') as pallet
) f
order by t.code;

comment on view public.kovanano_refill_specs is
  'Quy cách nạp của từng mã bồn (chỉ để xem): pack_type phuy hoặc tote, kg_each kg mỗi phuy/tote, per_pallet số phuy/tote trên một pallet, pallet_kg kg một pallet, spec viết gọn; mã chưa khai báo để trống';

-- Khóa công khai (anon) và tài khoản Supabase (authenticated) không có quyền gì trên view mới (khi hai vai trò này có)
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('revoke all on public.kovanano_refill_specs from %I', r);
    end if;
  end loop;
end $$;

-- Bồn 101: 1 pallet = 4 phuy × 200 kg = 800 kg (chưa có quy cách, hoặc quy cách đang lưu không hợp lệ)
update public.kovanano_tanks t
   set extra = t.extra || jsonb_build_object('pack', '{"type": "phuy", "kg": 200, "per": 4}'::jsonb,
                                             'updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
  from public.kovanano_refill_specs s
 where s.tank_id = t.id and t.code = '101' and s.pack_type is null;

comment on column public.kovanano_tanks.extra is
  'Thông tin thêm của bồn do trang web ghi (JSON): models loại bồn, parts từng bồn của mã gồm nhiều bồn, group nhóm giám sát, kind loại, alert ngưỡng cảnh báo, active=false không dùng, noD chưa có đường kính, pack quy cách nạp {type: phuy|tote, kg: kg mỗi phuy/tote, per: số phuy/tote một pallet}';
comment on column public.kovanano_tx.unit is
  'Đơn vị đã nhập ở phiếu: kg, t (tấn), L; phiếu nạp theo quy cách: pallet, phuy, tote. Số kg luôn ở qty_kg';
comment on column public.kovanano_tx.input is
  'Số đã nhập ở phiếu: đo mức theo bảng {mode: sheet, V, D, hCm, density} hoặc cách cũ; nạp theo quy cách {mode: pack, n: số pallet/phuy/tote, type, kg, per}';

-- Tự kiểm tra: view tính được trên dữ liệu đang có và bồn 101 (nếu có) đã có quy cách — sai thì cả lô migration bị hủy
do $$
declare bad text;
begin
  perform count(s::text) from public.kovanano_refill_specs s;
  select string_agg(s.code, ', ') into bad from public.kovanano_refill_specs s where s.code = '101' and s.spec is null;
  if bad is not null then
    raise exception 'Bồn % chưa có quy cách nạp', bad;
  end if;
end $$;
