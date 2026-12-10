alter table public.applications
  add column role text,
  add column region text,
  add column education text,
  add column experience text,
  add column notes text,
  add column tags text[] not null default '{}',
  add column annual_salary_min_krw integer check (annual_salary_min_krw >= 0),
  add column annual_salary_max_krw integer check (annual_salary_max_krw >= 0 and annual_salary_max_krw >= annual_salary_min_krw),
  add column rating integer check (rating between 1 and 5),
  add column submitted_on date,
  add column submission_evidence text check (submission_evidence = 'notion_explicit'),
  add column archived_at timestamptz,
  add column deadline_on date,
  add column deadline_at timestamptz,
  add constraint one_deadline check (num_nonnulls(deadline_on, deadline_at) <= 1),
  add constraint application_text_sizes check (char_length(role) <= 120 and char_length(region) <= 120 and char_length(education) <= 200 and char_length(experience) <= 200 and char_length(notes) <= 20000 and cardinality(tags) <= 25);
create type public.stage_kind as enum ('document','screening_call','coding_test','assignment','interview_1','interview_2','interview_3_plus','final_interview','offer_discussion','other');
create type public.stage_activity as enum ('planned','waiting','completed','canceled');
create type public.stage_result as enum ('pass','fail','no_show','withdrawn');
create type public.stage_format as enum ('video','onsite','phone','online','unknown');
create type public.application_disposition as enum ('none','withdrawn','offer_review','accepted','declined','closed');

create table public.stages (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, application_id uuid not null,
  kind public.stage_kind not null, attempt_no integer not null check (attempt_no > 0), label text,
  format public.stage_format not null default 'unknown', activity public.stage_activity not null default 'planned',
  result public.stage_result, decided_on date, planned_on date, starts_at timestamptz, ends_at timestamptz,
  venue text, join_url text check (join_url ~* '^https?://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$'), notes text,
  created_at timestamptz not null default now(),
  foreign key (owner_id,application_id) references public.applications(owner_id,id),
  unique (owner_id,application_id,id), unique (owner_id,application_id,kind,attempt_no),
  check (kind <> 'other' or length(btrim(label)) > 0 and label is not null),
  check (num_nonnulls(planned_on,starts_at) <= 1),
  check (ends_at is null or starts_at is not null and ends_at >= starts_at),
  check (result is null or activity = 'completed' or result = 'withdrawn' and activity = 'canceled'),
  check (decided_on is null or result is not null)
);
create table public.application_outcomes (
  owner_id uuid not null, application_id uuid primary key, decision text check (decision in ('pass','fail')),
  decision_on date, disposition public.application_disposition not null default 'none', disposition_on date, note text,
  foreign key (owner_id,application_id) references public.applications(owner_id,id),
  check (disposition not in ('offer_review','accepted','declined') or decision is not distinct from 'pass'),
  check (disposition <> 'withdrawn' or decision is null),
  check (decision <> 'fail' or disposition in ('none','closed')),
  check (decision_on is null or decision is not null),
  check (disposition_on is null or disposition_on >= decision_on)
);
create table public.interview_questions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, application_id uuid not null, stage_id uuid not null,
  kind text not null check (kind in ('expected','actual')),
  question text not null check (length(btrim(question)) between 1 and 3000), answer text, reflection text,
  created_at timestamptz not null default now(),
  foreign key (owner_id,application_id,stage_id) references public.stages(owner_id,application_id,id)
);
alter table public.checklist_items drop constraint checklist_items_section_check;
alter table public.checklist_items drop constraint checklist_items_owner_id_application_id_position_key;
alter table public.checklist_items
  add column stage_id uuid,
  add foreign key (owner_id,application_id,stage_id) references public.stages(owner_id,application_id,id),
  add check (section in ('application','prepare','reflect')),
  add check ((section = 'application') = (stage_id is null));
create index checklist_application_idx on public.checklist_items(owner_id,application_id,section,position);
create index interview_stage_idx on public.interview_questions(owner_id,application_id,stage_id,created_at);

do $$
declare t text;
begin
  foreach t in array array['stages','application_outcomes','interview_questions'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('grant select, insert, update, delete on public.%I to next_role_writer',t);
    execute format('create policy member_read on public.%I for select to authenticated using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))',t);
    execute format('create policy writer_access on public.%I for all to next_role_writer using (owner_id = (select private.request_user_id()) and (select private.is_app_owner())) with check (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))',t);
  end loop;
end $$;
grant update on public.companies, public.applications, public.checklist_items to next_role_writer;
grant delete on public.checklist_items to next_role_writer;

create function public.workspace_change(operation text, application_id uuid, expected_revision integer, payload jsonb default '{}')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.request_user_id();
  a public.applications%rowtype;
  stage public.stages%rowtype;
  key uuid;
  val text;
  rev integer;
  is_interview boolean;
begin
  if uid is null or not private.is_app_owner() then raise exception using errcode='42501', message='ACCESS_DENIED'; end if;
  select * into a from public.applications where id = application_id and owner_id = uid for update;
  if not found then raise exception using errcode='P0002', message='NOT_FOUND'; end if;
  if a.revision is distinct from expected_revision then raise exception using errcode='40001', message='REVISION_CONFLICT'; end if;
  if operation = 'edit' then
    val := nullif(btrim(payload->>'company_name'),'');
    if val is null then raise exception using errcode='22023', message='INVALID_INPUT'; end if;
    if val is distinct from (select name from public.companies where id=a.company_id and owner_id=uid) then
      insert into public.companies(owner_id,name) values (uid,val) returning id into key;
    else key := a.company_id;
    end if;
    update public.applications set company_id=key,
      title=nullif(btrim(payload->>'title'),''), posting_url=nullif(btrim(payload->>'posting_url'),''),
      role=nullif(btrim(payload->>'role'),''), region=nullif(btrim(payload->>'region'),''),
      education=nullif(btrim(payload->>'education'),''), experience=nullif(btrim(payload->>'experience'),''),
      notes=nullif(btrim(payload->>'notes'),''), annual_salary_min_krw=(payload->>'annual_salary_min_krw')::integer,
      annual_salary_max_krw=(payload->>'annual_salary_max_krw')::integer, rating=(payload->>'rating')::integer,
      intent=coalesce(payload->>'intent','reviewing'), deadline_on=(payload->>'deadline_on')::date,
      deadline_at=(payload->>'deadline_at')::timestamptz,
      tags=array(select distinct btrim(label) from jsonb_array_elements_text(coalesce(payload->'tags','[]')) as t(label) where char_length(btrim(label)) between 1 and 40)
      where id=a.id and owner_id=uid;
  elsif operation = 'set_archive' then
    update public.applications set archived_at=case when (payload->>'archived')::boolean then now() else null end where id=a.id and owner_id=uid;
  elsif operation = 'record_submission' then
    if payload->>'submitted_on' is null then raise exception using errcode='22023', message='INVALID_INPUT'; end if;
    update public.applications set submitted_on=(payload->>'submitted_on')::date where id=a.id and owner_id=uid;
  elsif operation = 'set_outcome' then
    if a.submitted_on is null and a.submission_evidence is null then raise exception using errcode='22023', message='SUBMISSION_REQUIRED'; end if;
    insert into public.application_outcomes(owner_id,application_id,decision,decision_on,disposition,disposition_on,note)
      values(uid,a.id,payload->>'decision',(payload->>'decision_on')::date,coalesce(payload->>'disposition','none')::public.application_disposition,
        (payload->>'disposition_on')::date,nullif(btrim(payload->>'note'),''))
      on conflict on constraint application_outcomes_pkey do update set decision=excluded.decision,decision_on=excluded.decision_on,
        disposition=excluded.disposition,disposition_on=excluded.disposition_on,note=excluded.note;
  elsif operation in ('save_stage','cancel_stage') then
    if a.submitted_on is null and a.submission_evidence is null then raise exception using errcode='22023', message='SUBMISSION_REQUIRED'; end if;
    key := (payload->>'id')::uuid;
    if key is not null then
      select * into stage from public.stages where id=key and owner_id=uid and stages.application_id=a.id;
      if not found then raise exception using errcode='P0002', message='NOT_FOUND'; end if;
    end if;
    if operation = 'cancel_stage' then
      update public.stages set activity='canceled',result=null,decided_on=null where id=key and owner_id=uid and stages.application_id=a.id and result is null;
      if not found then raise exception using errcode='22023', message='STAGE_ALREADY_DECIDED'; end if;
    else
      if key is null then
        insert into public.stages(owner_id,application_id,kind,attempt_no,label)
          select uid,a.id,(payload->>'kind')::public.stage_kind,coalesce(max(attempt_no),0)+1,nullif(btrim(payload->>'label'),'')
          from public.stages where owner_id=uid and stages.application_id=a.id and kind=(payload->>'kind')::public.stage_kind
          returning * into stage;
        is_interview := stage.kind in ('interview_1','interview_2','interview_3_plus','final_interview');
        if is_interview then
          insert into public.checklist_items(owner_id,application_id,stage_id,section,label,position)
            values(uid,a.id,stage.id,'prepare','예상 질문 정리',0),(uid,a.id,stage.id,'prepare','면접 장소 또는 접속 확인',1),
                  (uid,a.id,stage.id,'reflect','실제 질문과 답변 복기',0);
        end if;
      end if;
      update public.stages set label=nullif(btrim(payload->>'label'),''),
        format=coalesce(payload->>'format','unknown')::public.stage_format,activity=coalesce(payload->>'activity','planned')::public.stage_activity,
        result=(payload->>'result')::public.stage_result,decided_on=(payload->>'decided_on')::date,planned_on=(payload->>'planned_on')::date,
        starts_at=(payload->>'starts_at')::timestamptz,ends_at=(payload->>'ends_at')::timestamptz,venue=nullif(btrim(payload->>'venue'),''),
        join_url=nullif(btrim(payload->>'join_url'),''),
        notes=nullif(btrim(payload->>'notes'),'')
        where id=stage.id and owner_id=uid and stages.application_id=a.id;
    end if;
  elsif operation in ('save_checklist','remove_checklist') then
    key := (payload->>'id')::uuid;
    if key is not null then
      if operation = 'remove_checklist' then
        delete from public.checklist_items where id=key and checklist_items.application_id=a.id and owner_id=uid;
      else
        update public.checklist_items set label=coalesce(nullif(btrim(payload->>'label'),''),label),
          checked=coalesce((payload->>'checked')::boolean,checked),updated_at=now(),revision=revision+1
        where id=key and checklist_items.application_id=a.id and owner_id=uid;
      end if;
      if not found then raise exception using errcode='P0002', message='NOT_FOUND'; end if;
    elsif operation = 'save_checklist' then
      insert into public.checklist_items(owner_id,application_id,stage_id,section,label,position)
        select uid,a.id,(payload->>'stage_id')::uuid,coalesce(payload->>'section','application'),btrim(payload->>'label'),coalesce(max(position),-1)+1
        from public.checklist_items where checklist_items.application_id=a.id and owner_id=uid;
    else raise exception using errcode='22023', message='INVALID_INPUT';
    end if;
  elsif operation in ('save_question','remove_question') then
    key := (payload->>'id')::uuid;
    if operation = 'remove_question' then
      delete from public.interview_questions where id=key and interview_questions.application_id=a.id and owner_id=uid;
      if not found then raise exception using errcode='P0002', message='NOT_FOUND'; end if;
    elsif key is not null then
      update public.interview_questions set kind=payload->>'kind',question=btrim(payload->>'question'),
        answer=nullif(btrim(payload->>'answer'),''),reflection=nullif(btrim(payload->>'reflection'),'')
        where id=key and interview_questions.application_id=a.id and owner_id=uid;
      if not found then raise exception using errcode='P0002', message='NOT_FOUND'; end if;
    else
      select * into stage from public.stages where id=(payload->>'stage_id')::uuid and stages.application_id=a.id and owner_id=uid;
      if not found or stage.kind not in ('interview_1','interview_2','interview_3_plus','final_interview') then
        raise exception using errcode='22023', message='INTERVIEW_REQUIRED';
      end if;
      insert into public.interview_questions(owner_id,application_id,stage_id,kind,question,answer,reflection)
        values(uid,a.id,stage.id,payload->>'kind',btrim(payload->>'question'),nullif(btrim(payload->>'answer'),''),nullif(btrim(payload->>'reflection'),''));
    end if;
  else raise exception using errcode='22023', message='UNKNOWN_OPERATION';
  end if;
  update public.applications set revision=revision+1,updated_at=now() where id=a.id and owner_id=uid returning revision into rev;
  return rev;
end $$;
grant create on schema public to next_role_writer;
alter function public.workspace_change(text,uuid,integer,jsonb) owner to next_role_writer;
revoke create on schema public from next_role_writer;
revoke all on function public.workspace_change(text,uuid,integer,jsonb) from public, anon, authenticated;
grant execute on function public.workspace_change(text,uuid,integer,jsonb) to authenticated;

create view public.workspace_applications with (security_invoker=true) as
select a.*, c.name as company_name,
  case
    when o.disposition in ('accepted','declined','offer_review','withdrawn') then o.disposition::text
    when o.decision is not null then 'final_' || o.decision
    when o.disposition='closed' then 'closed'
    when exists(select 1 from public.stages s where s.application_id=a.id and s.owner_id=a.owner_id and s.activity='waiting') then 'waiting'
    when exists(select 1 from public.stages s where s.application_id=a.id and s.owner_id=a.owner_id and s.activity='planned') then 'in_progress'
    when d.result='pass' then d.kind::text || '_pass'
    when a.submitted_on is not null or a.submission_evidence is not null then 'submitted'
    else a.intent end as status,
  (o.decision is null and coalesce(o.disposition::text,'none') not in ('accepted','declined','offer_review','withdrawn','closed')) as active,
  coalesce(a.deadline_at, (a.deadline_on + 1)::timestamp at time zone 'Asia/Seoul') as deadline_cutoff,
  case when n.id is not null and o.decision is null and a.archived_at is null
       and coalesce(o.disposition::text,'none') not in ('accepted','declined','offer_review','withdrawn','closed')
       then jsonb_build_object('kind',n.kind,'label',n.label,'planned_on',n.planned_on,'starts_at',n.starts_at,'activity',n.activity) end as next_stage
from public.applications a join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)
left join public.application_outcomes o on (o.owner_id,o.application_id)=(a.owner_id,a.id)
left join lateral (
  select s.kind,s.result from public.stages s where s.owner_id=a.owner_id and s.application_id=a.id and s.result in ('pass','fail')
  order by s.decided_on desc nulls last,s.created_at desc,s.id desc limit 1
) d on true
left join lateral (
  select s.* from public.stages s where s.owner_id=a.owner_id and s.application_id=a.id
    and s.result is null and (s.activity='waiting' or s.activity='planned' and (
      coalesce(s.starts_at, (s.planned_on + 1)::timestamp at time zone 'Asia/Seoul') > now()
      or s.starts_at is null and s.planned_on is null))
  order by case when (s.starts_at>now() or s.planned_on >= (now() at time zone 'Asia/Seoul')::date) then 0
    when s.activity='waiting' then 1 else 2 end,
    coalesce(s.starts_at,s.planned_on::timestamp at time zone 'Asia/Seoul') nulls last,s.created_at,s.id limit 1
) n on true;
revoke all on public.workspace_applications from public, anon, authenticated;
grant select on public.workspace_applications to authenticated;

create function public.workspace_list(search text default null, include_archived boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) - 'owner_id' order by r.created_at desc,r.id desc),'[]')
  from (select v.* from public.workspace_applications v
    where (v.archived_at is not null) = include_archived
      and (nullif(btrim(search),'') is null or strpos(lower(concat_ws(' ',v.company_name,v.title,v.region,v.role)),lower(btrim(search))) > 0)
    order by v.created_at desc,v.id desc limit 500) r;
$$;

create function public.workspace_detail(target_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select (to_jsonb(a)-'owner_id') || jsonb_build_object(
    'checklist', coalesce((select jsonb_agg(to_jsonb(i)-'owner_id' order by i.position,i.id) from public.checklist_items i where (i.owner_id,i.application_id)=(a.owner_id,a.id)),'[]'),
    'stages', coalesce((select jsonb_agg(to_jsonb(s)-'owner_id' order by coalesce(s.starts_at,s.planned_on::timestamp at time zone 'Asia/Seoul') nulls last,s.created_at,s.id) from public.stages s where (s.owner_id,s.application_id)=(a.owner_id,a.id)),'[]'),
    'questions', coalesce((select jsonb_agg(to_jsonb(q)-'owner_id' order by q.created_at,q.id) from public.interview_questions q where (q.owner_id,q.application_id)=(a.owner_id,a.id)),'[]'),
    'outcome',(select to_jsonb(o)-'owner_id' from public.application_outcomes o where (o.owner_id,o.application_id)=(a.owner_id,a.id)))
  from public.workspace_applications a where a.id=target_id;
$$;

create function public.workspace_agenda(monday date)
returns jsonb language sql stable security invoker set search_path='' as $$
with active as (select * from public.workspace_applications where archived_at is null and active),
events as (
  select a.id application_id,a.company_name,a.title,'deadline' kind,null::text label,
    coalesce(a.deadline_on,(a.deadline_at at time zone 'Asia/Seoul')::date) event_on,a.deadline_at starts_at
  from active a where a.submitted_on is null and a.submission_evidence is null and a.deadline_cutoff is not null
  union all
  select a.id,a.company_name,a.title,s.kind::text,s.label,coalesce(s.planned_on,(s.starts_at at time zone 'Asia/Seoul')::date),s.starts_at
  from active a join public.stages s on (s.owner_id,s.application_id)=(a.owner_id,a.id)
  where s.activity <> 'canceled'
)
select jsonb_build_object(
  'events', coalesce((select jsonb_agg(to_jsonb(e) order by event_on,starts_at nulls first,company_name)
    from events e where event_on >= monday and event_on < monday+7),'[]'),
  'upcoming',coalesce((select jsonb_agg(to_jsonb(u) order by u.deadline_cutoff,u.application_id) from (
      select a.id application_id,a.company_name,a.title,a.deadline_cutoff,a.deadline_on,a.deadline_at from active a
      where a.submitted_on is null and a.submission_evidence is null and a.deadline_cutoff>now()
      order by a.deadline_cutoff,a.id limit 8) u),'[]'));
$$;

create function public.workspace_insights(from_date date default null,to_date date default null)
returns jsonb language sql stable security invoker set search_path='' as $$
with candidates as (select id,owner_id,submitted_on from public.applications where submitted_on is not null or submission_evidence is not null),
cohort as (select * from candidates where (from_date is null or submitted_on>=from_date) and (to_date is null or submitted_on<=to_date)),
overall as (
  select count(*) filter(where o.decision='pass') passed,count(*) filter(where o.decision='fail') failed,
    count(*) filter(where o.decision is null and o.disposition='withdrawn') excluded,
    count(*) filter(where o.decision is null and coalesce(o.disposition::text,'none')<>'withdrawn') pending
  from cohort c left join public.application_outcomes o on (o.owner_id,o.application_id)=(c.owner_id,c.id)
),
last_stages as (
  select distinct on (s.application_id,s.kind) s.kind,s.result,s.activity
  from cohort c join public.stages s on (s.owner_id,s.application_id)=(c.owner_id,c.id)
  order by s.application_id,s.kind,coalesce(s.result in ('pass','fail'),false) desc,s.attempt_no desc
),
stages as (
  select k.kind,count(*) filter(where s.result='pass') passed,count(*) filter(where s.result='fail') failed,
    count(*) filter(where s.result in ('no_show','withdrawn') or s.activity='canceled') excluded,
    count(*) filter(where s.kind is not null and s.result is null and s.activity<>'canceled') pending
  from unnest(enum_range(null::public.stage_kind)) k(kind) left join last_stages s on s.kind=k.kind group by k.kind
)
select jsonb_build_object('overall',(select to_jsonb(o) from overall o),
  'stages',(select jsonb_agg(to_jsonb(s) order by s.kind) from stages s),
  'missing_dates',(select count(*) from candidates where submitted_on is null and (from_date is not null or to_date is not null)));
$$;
revoke all on function public.workspace_list(text,boolean),public.workspace_detail(uuid),public.workspace_agenda(date),public.workspace_insights(date,date)
from public, anon, authenticated;
grant execute on function public.workspace_list(text,boolean),public.workspace_detail(uuid),public.workspace_agenda(date),public.workspace_insights(date,date)
to authenticated;
