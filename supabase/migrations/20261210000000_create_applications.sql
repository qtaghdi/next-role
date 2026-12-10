create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.app_owners (
  singleton boolean primary key default true check (singleton),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade
);

create function private.is_app_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.app_owners where auth_user_id = auth.uid());
$$;
-- The application writer must not depend on grants to the managed auth schema.
create function private.request_user_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select auth.uid(); $$;
revoke all on function private.request_user_id() from public, anon, authenticated;
grant execute on function private.request_user_id() to authenticated;

revoke all on function private.is_app_owner() from public, anon, authenticated;
grant execute on function private.is_app_owner() to authenticated;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision >= 1),
  unique(owner_id, id)
);
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users,
  company_id uuid not null,
  title text check (char_length(btrim(title)) between 1 and 160),
  posting_url text check (char_length(posting_url) <= 2048 and posting_url ~* '^https?://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$'),
  intent text not null default 'reviewing' check (intent in ('reviewing','planned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision >= 1),
  unique(owner_id, id),
  foreign key (owner_id, company_id) references public.companies(owner_id,id)
);
create index applications_owner_created_idx on public.applications(owner_id, created_at desc, id desc);
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users,
  application_id uuid not null,
  section text not null default 'application' check (section = 'application'),
  label text not null check (char_length(btrim(label)) between 1 and 160),
  checked boolean not null default false,
  position integer not null check (position >= 0),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision >= 1),
  foreign key (owner_id, application_id) references public.applications(owner_id,id),
  unique (owner_id, application_id, position)
);
create table private.mutation_requests (
  owner_id uuid not null references auth.users,
  request_id uuid not null,
  input jsonb not null,
  result_id uuid not null,
  primary key(owner_id, request_id),
  foreign key(owner_id, result_id) references public.applications(owner_id,id)
);

alter table public.companies enable row level security;
alter table public.applications enable row level security;
alter table public.checklist_items enable row level security;
revoke all on public.companies, public.applications, public.checklist_items from public, anon, authenticated;
grant select on public.companies, public.applications, public.checklist_items to authenticated;

create policy company_read on public.companies for select to authenticated
  using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()));
create policy application_read on public.applications for select to authenticated
  using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()));
create policy checklist_read on public.checklist_items for select to authenticated
  using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()));

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'next_role_writer') then
    create role next_role_writer nologin noinherit nobypassrls;
  end if;
end $$;
grant next_role_writer to postgres;
grant usage on schema public, private to next_role_writer;
grant execute on function private.request_user_id(), private.is_app_owner() to next_role_writer;
grant select, insert on public.companies, public.applications, public.checklist_items, private.mutation_requests to next_role_writer;
create policy company_write on public.companies for all to next_role_writer
  using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))
  with check (owner_id = (select private.request_user_id()) and (select private.is_app_owner()));
create policy application_write on public.applications for all to next_role_writer
  using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))
  with check (owner_id = (select private.request_user_id()) and (select private.is_app_owner()));
create policy checklist_write on public.checklist_items for all to next_role_writer
  using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))
  with check (owner_id = (select private.request_user_id()) and (select private.is_app_owner()));

create function public.application_create(
  request_id uuid, company_name text, title text default null, posting_url text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  user_id uuid := private.request_user_id();
  normalized_name text := btrim(company_name);
  normalized_title text := nullif(btrim(title), '');
  normalized_url text := nullif(btrim(posting_url), '');
  normalized_input jsonb;
  prior private.mutation_requests%rowtype;
  new_company uuid;
  new_application uuid;
begin
  if user_id is null or not private.is_app_owner() then
    raise exception using errcode = '42501', message = 'ACCESS_DENIED';
  end if;
  if request_id is null or normalized_name is null or char_length(normalized_name) not between 1 and 120
     or char_length(normalized_title) > 160 or char_length(normalized_url) > 2048
     or normalized_url !~* '^https?://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;

  normalized_input := jsonb_build_object('companyName',normalized_name,'title',normalized_title,'postingUrl',normalized_url);
  perform pg_advisory_xact_lock(hashtextextended(user_id::text || '/' || request_id::text, 0));
  select mr.* into prior from private.mutation_requests mr
    where mr.owner_id = user_id and mr.request_id = application_create.request_id;
  if found then
    if prior.input is distinct from normalized_input then
      raise exception using errcode = '22023', message = 'REQUEST_ID_REUSED';
    end if;
    return prior.result_id;
  end if;

  insert into public.companies(owner_id, name) values (user_id, normalized_name) returning id into new_company;
  insert into public.applications(owner_id, company_id, title, posting_url)
    values (user_id, new_company, normalized_title, normalized_url) returning id into new_application;
  insert into public.checklist_items(owner_id, application_id, label, position)
    values (user_id,new_application,'공고 요건 확인',0),
           (user_id,new_application,'제출 자료 준비',1),
           (user_id,new_application,'지원 완료 여부 기록',2);
  insert into private.mutation_requests(owner_id,request_id,input,result_id)
    values (user_id,application_create.request_id,normalized_input,new_application);
  return new_application;
end;
$$;
grant create on schema public to next_role_writer;
alter function public.application_create(uuid,text,text,text) owner to next_role_writer;
revoke create on schema public from next_role_writer;
revoke all on function public.application_create(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.application_create(uuid,text,text,text) to authenticated;

create function public.application_list() returns table (
  id uuid, company_name text, title text, posting_url text, created_at timestamptz, revision integer
)
language sql stable security invoker set search_path = ''
as $$
  select a.id,c.name,a.title,a.posting_url,a.created_at,a.revision
  from public.applications a join public.companies c on (c.owner_id,c.id) = (a.owner_id,a.company_id)
  where (select private.is_app_owner())
  order by a.created_at desc,a.id desc limit 100;
$$;
create function public.application_get(application_id uuid) returns table (
  id uuid, company_name text, title text, posting_url text, created_at timestamptz, revision integer, checklist jsonb
)
language sql stable security invoker set search_path = ''
as $$
  select a.id,c.name,a.title,a.posting_url,a.created_at,a.revision,
     coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'label',i.label,'checked',i.checked) order by i.position)
       from public.checklist_items i where (i.owner_id,i.application_id) = (a.owner_id,a.id)), '[]'::jsonb)
  from public.applications a join public.companies c on (c.owner_id,c.id) = (a.owner_id,a.company_id)
  where a.id = application_get.application_id and (select private.is_app_owner());
$$;
-- This boolean RPC provides a generic access-denied screen without exposing the owner row.
create function public.application_access() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_app_owner(); $$;
revoke all on function public.application_list(), public.application_get(uuid), public.application_access() from public, anon, authenticated;
grant execute on function public.application_list(), public.application_get(uuid), public.application_access() to authenticated;
-- Invoker RPCs resolve the private predicate without exposing the schema through PostgREST.
grant usage on schema private to authenticated;
