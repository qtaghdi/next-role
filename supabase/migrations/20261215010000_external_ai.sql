create function private.schedule_for(owner uuid, range_start date, range_end date)
returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if range_start is null or range_end is null or range_end <= range_start or range_end - range_start > 42 then
    raise exception using errcode='22023',message='INVALID_SCHEDULE_RANGE';
  end if;
  return (
    with active as (select * from public.workspace_applications where owner_id = owner and archived_at is null and active),
    events as (
      select a.id event_id,a.id application_id,a.company_name,a.title,'deadline' kind,null::text label,
        coalesce(a.deadline_on,(a.deadline_at at time zone 'Asia/Seoul')::date) event_on,a.deadline_at starts_at,null::timestamptz ends_at
      from active a where a.submitted_on is null and a.submission_evidence is null and a.deadline_cutoff is not null
      union all
      select s.id,a.id,a.company_name,a.title,s.kind::text,s.label,
        coalesce(s.planned_on,(s.starts_at at time zone 'Asia/Seoul')::date),s.starts_at,s.ends_at
      from active a join public.stages s on (s.owner_id,s.application_id)=(a.owner_id,a.id)
      where s.activity <> 'canceled'
    )
    select jsonb_build_object(
      'events',coalesce((select jsonb_agg(to_jsonb(e) order by event_on,starts_at nulls first,company_name,event_id)
        from events e where event_on >= range_start and event_on < range_end),'[]'),
      'upcoming',coalesce((select jsonb_agg(to_jsonb(u) order by u.deadline_cutoff,u.application_id) from (
        select a.id application_id,a.company_name,a.title,a.deadline_cutoff,a.deadline_on,a.deadline_at from active a
        where a.submitted_on is null and a.submission_evidence is null and a.deadline_cutoff>now()
        order by a.deadline_cutoff,a.id limit 8) u),'[]'))
  );
end $$;

revoke all on function private.schedule_for(uuid,date,date) from public, anon, authenticated;

-- Keep the owner filter inside the shared schedule query for both callers.
create or replace function public.workspace_schedule(range_start date, range_end date)
returns jsonb language sql stable security definer set search_path='' as $$
  select private.schedule_for(case when private.is_app_owner() then auth.uid() end, range_start, range_end);
$$;

create table public.ai_connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  client_id text not null check (char_length(client_id) between 1 and 128)
);
create table public.ai_credentials (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  connection_id uuid not null references public.ai_connections(id) on delete cascade,
  kind text not null check (kind in ('code','access','refresh')),
  expires_at timestamptz not null,
  challenge text
);
create index ai_credentials_connection_idx on public.ai_credentials(connection_id);
create table public.ai_drafts (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.ai_connections(id) on delete cascade,
  fields jsonb not null,
  fingerprint text not null,
  expires_at timestamptz not null default now() + interval '7 days',
  unique (connection_id, fingerprint)
);
alter table public.ai_connections enable row level security;
alter table public.ai_credentials enable row level security;
alter table public.ai_drafts enable row level security;
revoke all on public.ai_connections, public.ai_credentials, public.ai_drafts from public, anon, authenticated, service_role;
grant select, insert on public.ai_connections to service_role;
grant select, insert, delete on public.ai_credentials to service_role;

create function private.ai_owner(connection uuid)
returns uuid language sql stable set search_path='' as $$
  select c.owner_id from public.ai_connections c
  join private.app_owners a on a.auth_user_id=c.owner_id where c.id=connection;
$$;
revoke all on function private.ai_owner(uuid) from public, anon, authenticated;

create function public.ai_application_summaries(connection uuid, keyword text)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(result)), '[]'::jsonb)
  from (
    select id, company_name, title, status, deadline_on, deadline_at
    from public.workspace_applications
    where owner_id=private.ai_owner(connection) and archived_at is null
      and char_length(coalesce(keyword,'')) <= 120
      and strpos(lower(concat_ws(' ',company_name,title,role,region)),lower(btrim(coalesce(keyword,'')))) > 0
    order by created_at desc,id desc limit 25
  ) result;
$$;

create function public.ai_schedule(connection uuid, range_start date, range_end date)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('events', coalesce(jsonb_agg(e.value order by e.position) filter (where e.position<=50), '[]'::jsonb), 'truncated',count(*)>50)
  from jsonb_array_elements(private.schedule_for(private.ai_owner(connection),range_start,range_end)->'events')
    with ordinality as e(value,position)
  where e.position<=51;
$$;

create function public.ai_save_draft(connection uuid, draft_fields jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  draft_id uuid;
  fingerprint_value text := encode(sha256(convert_to(draft_fields::text,'UTF8')),'hex');
begin
  if private.ai_owner(connection) is null then raise insufficient_privilege; end if;
  if jsonb_typeof(draft_fields) is distinct from 'object' or octet_length(draft_fields::text)>4096 then
    raise exception using errcode='22023',message='INVALID_AI_DRAFT';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(connection::text,0));
  delete from public.ai_drafts where connection_id=connection and expires_at <= now();
  select id into draft_id from public.ai_drafts where connection_id=connection and fingerprint=fingerprint_value;
  if found then return draft_id; end if;
  if (select count(*) from public.ai_drafts where connection_id=connection) >= 50 then
    raise exception using errcode='54000',message='AI_DRAFT_CAPACITY';
  end if;
  insert into public.ai_drafts(connection_id,fields,fingerprint)
    values(connection,draft_fields,fingerprint_value) returning id into draft_id;
  return draft_id;
end;
$$;

create function public.workspace_ai_draft(draft_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('version',1,'applications',jsonb_build_array(
    jsonb_build_object('source_id',d.id,'fields',d.fields)))
  from public.ai_drafts d join public.ai_connections c on c.id=d.connection_id
  where d.id=draft_id and c.owner_id=auth.uid() and private.is_app_owner() and d.expires_at>now();
$$;

create function public.workspace_ai_connected()
returns boolean language sql stable security definer set search_path='' as $$
  select private.is_app_owner() and exists(select 1 from public.ai_connections where owner_id=auth.uid());
$$;

create function public.workspace_ai_disconnect()
returns void language sql security definer set search_path='' as $$
  delete from public.ai_connections where owner_id=auth.uid() and private.is_app_owner();
$$;

revoke all on function public.ai_application_summaries(uuid,text), public.ai_schedule(uuid,date,date),
  public.ai_save_draft(uuid,jsonb), public.workspace_ai_draft(uuid),
  public.workspace_ai_connected(), public.workspace_ai_disconnect() from public, anon, authenticated, service_role;
grant execute on function public.ai_application_summaries(uuid,text), public.ai_schedule(uuid,date,date),
  public.ai_save_draft(uuid,jsonb) to service_role;
grant execute on function public.workspace_ai_draft(uuid), public.workspace_ai_connected(),
  public.workspace_ai_disconnect() to authenticated;
