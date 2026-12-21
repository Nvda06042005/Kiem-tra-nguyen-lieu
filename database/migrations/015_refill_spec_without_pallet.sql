-- KovaNano — quy cách nạp bỏ pallet (xưởng yêu cầu 21/12/2026): chỉ còn hàng về bằng phuy hay tote và số kg mỗi phuy / tote.
--   khối lượng nạp (kg) = số phuy / tote × kg mỗi phuy / tote
--
-- Migration này:
--   1. bỏ "per" (số phuy / tote một pallet) trong extra.pack của các mã bồn, VD bồn 101:
--        {"type": "phuy", "kg": 200, "per": 4}  →  {"type": "phuy", "kg": 200}
--      (giá trị cũ còn trong nhật ký kovanano_audit)
--   2. tạo lại view kovanano_refill_specs không còn cột per_pallet, pallet_kg (bớt cột thì phải bỏ view cũ rồi tạo lại)
--   3. chú thích cột extra (bồn), unit, input (giao dịch)
-- Không thêm, sửa hay xóa giao dịch nào: phiếu đã ghi theo pallet giữ nguyên (unit = 'pallet', input có per); trang web đọc ra
-- số phuy / tote (VD 2 pallet → 8 phuy × 200 kg).

update public.kovanano_tanks
   set extra = jsonb_set(extra, '{pack}', (extra -> 'pack') - 'per')
               || jsonb_build_object('updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
 where jsonb_typeof(extra -> 'pack') = 'object' and extra -> 'pack' ? 'per';

drop view public.kovanano_refill_specs;
create view public.kovanano_refill_specs with (security_invoker = true) as
select t.id as tank_id,
       t.code,
       p.type as pack_type,
       p.kg as kg_each,
       case when p.type is not null then format('1 %s = %s kg', p.type, f.kg) end as spec,
       case when p.type is not null then format('Khối lượng nạp = số %s × %s kg', p.type, f.kg) end as formula
from public.kovanano_tanks t
-- Như C.packNorm (frontend/js/calc.js): loại phuy / tote, 0 < kg ≤ 100.000; sai thì để trống
left join lateral (
  select x.type, x.kg
  from (
    select t.extra #>> '{pack,type}' as type,
           case when jsonb_typeof(t.extra #> '{pack,kg}') = 'number' then (t.extra #>> '{pack,kg}')::numeric end as kg
    where jsonb_typeof(t.extra -> 'pack') = 'object'
  ) x
  where x.type in ('phuy', 'tote') and x.kg > 0 and x.kg <= 100000
) p on true
-- Số viết kiểu Việt Nam: 1.000 kg, 180,5 kg
cross join lateral (
  select translate(rtrim(to_char(p.kg, 'FM999,999,990.999'), '.'), ',.', '.,') as kg
) f
order by t.code;

comment on view public.kovanano_refill_specs is
  'Quy cách nạp của từng mã bồn (chỉ để xem; khai báo, sửa ở trang Quy cách nạp trong menu Sổ kho của trang web): pack_type phuy hoặc tote, kg_each kg mỗi phuy/tote, spec viết gọn, formula cách tính khối lượng nạp (số phuy/tote × kg_each); mã chưa khai báo để trống';

-- View tạo lại nên khóa lại như trước: khóa công khai (anon) và tài khoản Supabase (authenticated) không có quyền gì (khi hai vai
-- trò này có)
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('revoke all on public.kovanano_refill_specs from %I', r);
    end if;
  end loop;
end $$;

comment on column public.kovanano_tanks.extra is
  'Thông tin thêm của bồn do trang web ghi (JSON): models loại bồn, parts từng bồn của mã gồm nhiều bồn, group nhóm giám sát, kind loại, alert ngưỡng cảnh báo, active=false không dùng, noD chưa có đường kính, pack quy cách nạp {type: phuy|tote, kg: kg mỗi phuy/tote}';
comment on column public.kovanano_tx.unit is
  'Đơn vị đã nhập ở phiếu: kg, t (tấn), L; phiếu nạp theo quy cách: phuy, tote (phiếu cũ: pallet). Số kg luôn ở qty_kg';
comment on column public.kovanano_tx.input is
  'Số đã nhập ở phiếu: đo mức theo bảng {mode: sheet, V, D, hCm, density} hoặc cách cũ; nạp theo quy cách {mode: pack, n: số phuy/tote, type, kg}; phiếu cũ theo pallet: n là số pallet, per số phuy/tote một pallet';

-- Tự kiểm tra: view tính được trên dữ liệu đang có và vẫn chạy với quyền của người xem — sai thì hủy cả lô, máy chủ giữ bản cũ
do $$
begin
  perform count(s::text) from public.kovanano_refill_specs s;
  if not exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relname = 'kovanano_refill_specs' and 'security_invoker=true' = any (c.reloptions)) then
    raise exception 'View kovanano_refill_specs phải chạy với quyền của người xem (security_invoker)';
  end if;
end $$;
