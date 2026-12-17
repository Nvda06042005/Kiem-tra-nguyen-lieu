-- KovaNano — từ bản này chỉ máy chủ API (NestJS trên Render) đọc/ghi cơ sở dữ liệu; trình duyệt không gọi thẳng Supabase nữa.
-- Gỡ phần của bản cũ dùng Supabase trực tiếp:
--   * kho JSON đầu tiên (kovanano_workspace) và bảng thành viên Supabase Auth (kovanano_members)
--   * chính sách RLS cho tài khoản Supabase, quyền của vai trò anon/authenticated, kênh Realtime
--   * khóa ngoại tới auth.users (người sửa/người tạo nay là tài khoản trong kovanano_users)
-- RLS vẫn bật trên mọi bảng và không có chính sách nào: khóa công khai của Supabase không đọc/ghi được gì.
-- Các phần riêng của Supabase (auth.users, anon, authenticated, supabase_realtime) chỉ được động tới khi có.

drop table if exists public.kovanano_workspace cascade;
drop function if exists public.kovanano_stamp_workspace() cascade;

-- Chính sách RLS của bản đăng nhập Supabase (dựa vào kovanano_members)
do $$
declare p record;
begin
  for p in
    select tablename, policyname from pg_catalog.pg_policies
    where schemaname = 'public' and tablename like 'kovanano\_%'
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

drop table if exists public.kovanano_members cascade;

-- Khóa ngoại tới auth.users (Supabase Auth)
do $$
declare c record;
begin
  if to_regclass('auth.users') is null then return; end if;
  for c in
    select cl.relname, con.conname
    from pg_catalog.pg_constraint con
    join pg_catalog.pg_class cl on cl.oid = con.conrelid
    join pg_catalog.pg_namespace n on n.oid = cl.relnamespace
    where con.contype = 'f' and con.confrelid = 'auth.users'::regclass
      and n.nspname = 'public' and cl.relname like 'kovanano\_%'
  loop
    execute format('alter table public.%I drop constraint %I', c.relname, c.conname);
  end loop;
end $$;

-- Người tạo giao dịch: tài khoản đang thao tác trên máy chủ API (trước đây là auth.uid() của Supabase)
alter table public.kovanano_tx alter column created_by set default public.kovanano_actor();

alter table public.kovanano_materials enable row level security;
alter table public.kovanano_tanks     enable row level security;
alter table public.kovanano_tx        enable row level security;
alter table public.kovanano_settings  enable row level security;
alter table public.kovanano_audit     enable row level security;
alter table public.kovanano_users     enable row level security;

-- Bỏ quyền của khóa công khai (anon) và tài khoản Supabase (authenticated) trên mọi bảng, view, sequence, hàm của KovaNano;
-- bảng/hàm tạo sau này cũng không tự cấp cho hai vai trò này nữa.
do $$
declare r text; o record;
begin
  for o in
    select p.oid::regprocedure as sig
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'kovanano\_%'
  loop
    execute format('revoke all on function %s from public', o.sig);
  end loop;

  foreach r in array array['anon', 'authenticated'] loop
    if not exists (select 1 from pg_catalog.pg_roles where rolname = r) then continue; end if;
    for o in
      select c.relname, c.relkind
      from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname like 'kovanano\_%' and c.relkind in ('r', 'p', 'v', 'm', 'S')
    loop
      if o.relkind = 'S' then
        execute format('revoke all on sequence public.%I from %I', o.relname, r);
      else
        execute format('revoke all on public.%I from %I', o.relname, r);
      end if;
    end loop;
    for o in
      select p.oid::regprocedure as sig
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'kovanano\_%'
    loop
      execute format('revoke all on function %s from %I', o.sig, r);
    end loop;
    execute format('alter default privileges in schema public revoke all on tables from %I', r);
    execute format('alter default privileges in schema public revoke all on sequences from %I', r);
    execute format('alter default privileges in schema public revoke all on functions from %I', r);
  end loop;
end $$;

-- Realtime của Supabase không còn dùng (máy chủ API tự gửi thay đổi tới các máy)
do $$
declare t record;
begin
  if not exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then return; end if;
  for t in
    select tablename from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename like 'kovanano\_%'
  loop
    begin
      execute format('alter publication supabase_realtime drop table public.%I', t.tablename);
    exception when insufficient_privilege then
      -- không đủ quyền sửa kênh Realtime: bỏ qua (RLS không có chính sách nên Realtime cũng không gửi được dòng nào)
      raise notice 'Giữ % trong supabase_realtime (không đủ quyền)', t.tablename;
    end;
  end loop;
end $$;
