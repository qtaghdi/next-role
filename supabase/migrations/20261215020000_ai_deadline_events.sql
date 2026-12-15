create table public.ai_deadline_subscriptions (
  id text primary key check (id ~ '^sub_[a-f0-9]{64}$'),
  connection_id uuid not null references public.ai_connections(id) on delete cascade,
  callback_url text not null,
  signing_secret text not null,
  expires_at timestamptz not null
);
create index ai_deadline_connection_idx on public.ai_deadline_subscriptions(connection_id);
create table public.ai_deadline_deliveries (
  subscription_id text not null references public.ai_deadline_subscriptions(id) on delete cascade,
  event_id text not null,
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (subscription_id,event_id)
);
alter table public.ai_deadline_subscriptions enable row level security;
alter table public.ai_deadline_deliveries enable row level security;
revoke all on public.ai_deadline_subscriptions, public.ai_deadline_deliveries from public, anon, authenticated, service_role;
grant select,delete on public.ai_deadline_subscriptions to service_role;
grant select(subscription_id,event_id), update(sent_at) on public.ai_deadline_deliveries to service_role;

create function public.ai_deadline_candidates(connection uuid, through_day date)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(d) order by d.deadline_cutoff,d.id), '[]'::jsonb)
  from (
    select id,company_name,title,deadline_on,deadline_at,deadline_cutoff
    from public.workspace_applications
    where owner_id=private.ai_owner(connection) and archived_at is null and active
      and submitted_on is null and submission_evidence is null
      and deadline_cutoff>now() and coalesce(deadline_on,(deadline_at at time zone 'Asia/Seoul')::date)<=through_day
    order by deadline_cutoff,id limit 25
  ) d;
$$;

create function public.ai_claim_deadline_event(subscription text, event_key text)
returns boolean language sql security definer set search_path='' as $$
  with claimed as (
    insert into public.ai_deadline_deliveries(subscription_id,event_id)
    select s.id,event_key from public.ai_deadline_subscriptions s
    where s.id=subscription and s.expires_at>now() and private.ai_owner(s.connection_id) is not null
    on conflict (subscription_id,event_id) do update set claimed_at=now()
    where ai_deadline_deliveries.sent_at is null and ai_deadline_deliveries.claimed_at<now()-interval '5 minutes'
    returning 1
  ) select exists(select 1 from claimed);
$$;

revoke all on function public.ai_deadline_candidates(uuid,date),public.ai_claim_deadline_event(text,text) from public, anon, authenticated;
grant execute on function public.ai_deadline_candidates(uuid,date),public.ai_claim_deadline_event(text,text) to service_role;

create function public.ai_save_deadline_subscription(subscription text, connection uuid, endpoint text, secret text, expiry timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
  if private.ai_owner(connection) is null then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(connection::text,1));
  delete from public.ai_deadline_subscriptions where connection_id=connection and expires_at<=now();
  if not exists(select 1 from public.ai_deadline_subscriptions where id=subscription and connection_id=connection)
      and (select count(*) from public.ai_deadline_subscriptions where connection_id=connection)>=4 then
    raise exception using errcode='54000',message='AI_SUBSCRIPTION_CAPACITY';
  end if;
  insert into public.ai_deadline_subscriptions as s(id,connection_id,callback_url,signing_secret,expires_at)
    values(subscription,connection,endpoint,secret,expiry)
    on conflict(id) do update set signing_secret=excluded.signing_secret, expires_at=excluded.expires_at
    where s.connection_id=excluded.connection_id;
end;
$$;

revoke all on function public.ai_save_deadline_subscription(text,uuid,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.ai_save_deadline_subscription(text,uuid,text,text,timestamptz) to service_role;
