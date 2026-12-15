begin;

create table public.kovanano_members (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table public.kovanano_workspace (
  id smallint primary key default 1 check (id = 1),
  revision bigint not null default 0 check (revision >= 0),
  snapshot jsonb,
  write_token uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  constraint valid_snapshot check (
    (revision = 0 and snapshot is null and write_token is null)
    or (revision > 0 and write_token is not null and coalesce(
      jsonb_typeof(snapshot) = 'object'
      and snapshot ->> 'app' = 'KovaNano-TMS'
      and snapshot -> 'schema' = '3'::jsonb
      and jsonb_typeof(snapshot -> 'settings') = 'object'
      and jsonb_typeof(snapshot -> 'materials') = 'array'
      and jsonb_typeof(snapshot -> 'tanks') = 'array'
      and jsonb_typeof(snapshot -> 'tx') = 'array', false
    ))
  )
);

alter table public.kovanano_members enable row level security;
alter table public.kovanano_workspace enable row level security;

revoke all on public.kovanano_members, public.kovanano_workspace from public, anon, authenticated;
grant select (user_id) on public.kovanano_members to authenticated;
grant select (id, revision, snapshot, write_token) on public.kovanano_workspace to authenticated;
grant update (revision, snapshot, write_token) on public.kovanano_workspace to authenticated;

create policy kovanano_read_membership on public.kovanano_members for select to authenticated
  using (user_id = (select auth.uid()));

create policy kovanano_read_workspace on public.kovanano_workspace for select to authenticated
  using (exists (select 1 from public.kovanano_members where user_id = (select auth.uid())));

create policy kovanano_update_workspace on public.kovanano_workspace for update to authenticated
  using (exists (select 1 from public.kovanano_members where user_id = (select auth.uid())))
  with check (exists (select 1 from public.kovanano_members where user_id = (select auth.uid())));

create function public.kovanano_stamp_workspace()
returns trigger
language plpgsql
security invoker set search_path = ''
as $$
begin
  if new.revision <> old.revision + 1 or new.write_token is not distinct from old.write_token then
    raise exception 'Mỗi lần lưu cần tăng đúng một phiên bản và có mã ghi mới.';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

revoke execute on function public.kovanano_stamp_workspace() from public, anon, authenticated;

create trigger kovanano_stamp_workspace
  before update of revision, snapshot, write_token on public.kovanano_workspace
  for each row execute function public.kovanano_stamp_workspace();

insert into public.kovanano_workspace (id) values (1);

commit;
