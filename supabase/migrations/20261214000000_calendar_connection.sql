-- Calendar credentials and OAuth state are server-only and excluded from workspace backups.
create table public.calendar_connections (
  owner_id uuid primary key references private.app_owners(auth_user_id) on delete cascade,
  google_subject text not null,
  google_email text not null,
  calendar_id text not null,
  encrypted_token text not null,
  last_synced_at timestamptz,
  sync_failed boolean not null default false,
  cleanup_failed boolean not null default false
);

create table public.calendar_oauth_attempts (
  owner_id uuid primary key references private.app_owners(auth_user_id) on delete cascade,
  state_hash text unique not null,
  verifier text not null,
  expires_at timestamptz not null
);

create table public.calendar_sync_leases (
  owner_id uuid primary key references private.app_owners(auth_user_id) on delete cascade,
  lease_id uuid not null,
  expires_at timestamptz not null
);

alter table public.calendar_connections enable row level security;
alter table public.calendar_oauth_attempts enable row level security;
alter table public.calendar_sync_leases enable row level security;

revoke all on public.calendar_connections, public.calendar_oauth_attempts, public.calendar_sync_leases from public, anon, authenticated;
grant select, insert, update, delete on public.calendar_connections, public.calendar_oauth_attempts, public.calendar_sync_leases to service_role;

create function public.acquire_calendar_sync_lease(target_owner uuid, lease_key uuid)
returns boolean language sql volatile security invoker set search_path='' as $$
  with acquired as (
    insert into public.calendar_sync_leases as l(owner_id,lease_id,expires_at)
    values (target_owner,lease_key,now()+interval '2 minutes')
    on conflict (owner_id) do update set lease_id=excluded.lease_id,expires_at=excluded.expires_at
    where l.expires_at < now()
    returning 1
  )
  select exists(select 1 from acquired);
$$;

revoke all on function public.acquire_calendar_sync_lease(uuid,uuid) from public, anon, authenticated;
grant execute on function public.acquire_calendar_sync_lease(uuid,uuid) to service_role;
