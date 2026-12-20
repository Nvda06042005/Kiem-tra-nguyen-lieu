-- KovaNano — dung tích theo đúng loại bồn cho những bồn chưa ai nhập kích thước.
-- Khi tạo (005, 006) bồn nào cũng mang chung số tạm đường kính 1,2 m × cao 1,5 m = 1,696 m³, nên bồn 2m3, 6m3, 7m3, 14m3, tote,
-- phuy trên trang đều hiện cùng một dung tích và % tính theo số tạm đó. Nay bồn nào còn để nguyên 1,696 m³ thì lấy theo loại bồn
-- đã gán: 2m3 = 2 m³, 6m3 = 6 m³, 7m3 = 7 m³, 14m3 = 14 m³, 20m3 = 20 m³, tote = 1 m³, phuy = 0,2 m³ — như khi bấm hình bồn ở form.
--
-- Giữ nguyên:
--   * bồn có thể tích khác 1,696 m³ (đã nhập số đo thật); bồn chưa chọn loại (113, 115, 122); mã gồm nhiều bồn (mỗi bồn đã tính riêng)
--   * bồn đang có tồn nhiều hơn cỡ bồn (VD mã phuy thật ra gồm nhiều phuy): để người dùng tự chọn lại
--   * đường kính đã nhập. Số tạm 1,2 m thì để lại cho bồn 2 m³ và tote (hợp với cỡ đó); bồn cỡ khác không thể là 1,2 m nên coi như
--     chưa có đường kính (extra.noD = true), nhập ở phiếu Đo mức hoặc nút Sửa
-- Không thêm, sửa hay xóa giao dịch nào. Số cũ vẫn còn trong nhật ký kovanano_audit.

with todo as (
  select t.id, s.m3,
         case when t.extra -> 'noD' is distinct from 'true'::jsonb and (not t.geometry @> '{"D": 1200}' or s.m3 between 1 and 2)
              then (t.geometry ->> 'D')::float8 end as d -- null = chưa có đường kính
  from public.kovanano_tanks t
  join public.kovanano_tank_stock v on v.tank_id = t.id -- bồn của mã nhiều bồn có tank_id "t117~1" nên không khớp t.id
  join (values ('2m3', 2.0), ('6m3', 6), ('7m3', 7), ('14m3', 14), ('20m3', 20), ('Tote', 1), ('Phuy', 0.2)) s(size, m3) on s.size = v.size
  where t.shape = 'vcyl' and coalesce(t.geometry ->> 'bottom', 'flat') = 'flat'
    and v.volume_m3 = 1.696 and v.balance_l <= s.m3 * 1000
)
update public.kovanano_tanks t
   set geometry = t.geometry || jsonb_build_object('D', g.d, 'H', round((n.m3 * 1e9 / (pi() / 4 * g.d * g.d))::numeric, 2)),
       extra = (t.extra - 'noD') || case when n.d is null then '{"noD": true}'::jsonb else '{}'::jsonb end
               || jsonb_build_object('updatedAt', (floor(extract(epoch from now()) * 1000))::bigint)
  from todo n
  cross join lateral (select coalesce(n.d, round(1000 * cbrt(n.m3::float8)))) g(d) -- số tạm để ra đúng dung tích, không hiển thị
 where t.id = n.id;

-- Tự kiểm tra: không còn bồn nào đã có loại mà vẫn mang số tạm; còn thì cả lô migration bị hủy, máy chủ giữ bản đang chạy
do $$
declare rest text;
begin
  select string_agg(v.name, ', ') into rest
  from public.kovanano_tank_stock v
  join public.kovanano_tanks t on t.id = v.tank_id
  where t.shape = 'vcyl' and coalesce(t.geometry ->> 'bottom', 'flat') = 'flat'
    and v.size in ('2m3', '6m3', '7m3', '14m3', '20m3') and v.volume_m3 = 1.696 and v.balance_l <= 2000;
  if rest is not null then
    raise exception 'Bồn vẫn còn dung tích tạm 1,696 m³: %', rest;
  end if;
end $$;
