create table private.application_import_sources (
  owner_id uuid not null,
  source_id uuid not null,
  application_id uuid not null,
  fingerprint text not null,
  primary key (owner_id, source_id),
  unique (owner_id, application_id),
  foreign key (owner_id, application_id) references public.applications(owner_id, id) on delete cascade
);
alter table private.application_import_sources enable row level security;
revoke all on private.application_import_sources from public, anon, authenticated;
grant select, insert, update on private.application_import_sources to next_role_writer;
create policy import_source_owner on private.application_import_sources for all to next_role_writer
  using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))
  with check (owner_id = (select private.request_user_id()) and (select private.is_app_owner()));

create function public.workspace_application_import(
  entries jsonb, expected_preview text default null, selected_ids uuid[] default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid := private.request_user_id();
  item jsonb;
  related jsonb;
  source uuid;
  previous private.application_import_sources%rowtype;
  app public.applications%rowtype;
  current_name text;
  candidate_ids uuid[];
  match_count integer;
  candidate uuid;
  fingerprint text;
  reviewed text;
  plan jsonb := '[]';
  decision jsonb;
  result jsonb := '[]';
  kind text;
  reason text;
  before_fields jsonb;
  incoming jsonb;
  patch jsonb;
  existing_fields jsonb;
  app_id uuid;
  rev integer;
  position integer;
  allowed_fields constant text[] := array['company_name','title','posting_url','role','region','education','experience',
    'notes','intent','deadline_on','deadline_at','tags','annual_salary_min_krw','annual_salary_max_krw','rating','submitted_on'];
begin
  if uid is null or not private.is_app_owner() then
    raise exception using errcode='42501', message='ACCESS_DENIED';
  end if;
  if jsonb_typeof(entries) is distinct from 'array' or pg_column_size(entries) > 1048576 then
    raise exception using errcode='22023', message='INVALID_IMPORT';
  end if;
  if jsonb_array_length(entries) not between 1 and 50 or (expected_preview is null) <> (selected_ids is null) then
    raise exception using errcode='22023', message='INVALID_IMPORT';
  end if;
  -- Serialize preview rechecks against writes from the regular create/edit flows too.
  if selected_ids is not null then
    if cardinality(selected_ids) not between 1 and 50 then raise exception using errcode='22023', message='INVALID_IMPORT'; end if;
    lock table public.applications in share row exclusive mode;
  end if;
  if (select count(distinct (e->>'source_id')::uuid) from jsonb_array_elements(entries) e) <> jsonb_array_length(entries) then
    raise exception using errcode='22023', message='DUPLICATE_SOURCE';
  end if;

  for item in select value from jsonb_array_elements(entries) loop
    source := (item->>'source_id')::uuid;
    incoming := item->'fields';
    if jsonb_typeof(incoming) is distinct from 'object' then raise exception using errcode='22023', message='INVALID_IMPORT'; end if;
    if not (coalesce(char_length(btrim(incoming->>'company_name')),0) between 1 and 120)
       or (item->>'submission_evidence' is not null and item->>'submission_evidence' <> 'notion_explicit')
       or exists (select from jsonb_object_keys(incoming) k where not (k = any(allowed_fields)))
       or exists (select from jsonb_object_keys(item) k where k not in ('source_id','fields','checklist','stages','submission_evidence','outcome'))
       or jsonb_typeof(coalesce(item->'checklist','[]')) <> 'array' or jsonb_typeof(coalesce(item->'stages','[]')) <> 'array'
       or (item ? 'outcome' and jsonb_typeof(item->'outcome') <> 'object') then
      raise exception using errcode='22023', message='INVALID_IMPORT';
    end if;
    if jsonb_array_length(coalesce(item->'checklist','[]')) > 80 or jsonb_array_length(coalesce(item->'stages','[]')) > 30
       or num_nonnulls(incoming->>'deadline_on',incoming->>'deadline_at') > 1
       or (incoming->>'posting_url' is not null and incoming->>'posting_url' !~* '^https?://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$') then
      raise exception using errcode='22023', message='INVALID_IMPORT';
    end if;
    fingerprint := encode(sha256(convert_to(item::text,'UTF8')),'hex');
    select * into previous from private.application_import_sources p where p.owner_id=uid and p.source_id=source;
    -- Candidate match uses explicit URL; matching companies without a URL need review.
    select array_agg(a.id order by a.id) into candidate_ids
    from public.applications a join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)
    where a.owner_id=uid and (
      (a.posting_url is not null and rtrim(a.posting_url,'/')=rtrim(incoming->>'posting_url','/'))
      or ((a.posting_url is null or incoming->>'posting_url' is null)
          and lower(btrim(c.name))=lower(btrim(incoming->>'company_name')))
    );
    match_count := coalesce(cardinality(candidate_ids),0);
    candidate := coalesce(previous.application_id,candidate_ids[1]);
    select a.* into app from public.applications a where a.owner_id=uid and a.id=candidate;
    select name into current_name from public.companies c where c.owner_id=uid and c.id=app.company_id;
    before_fields := to_jsonb(app) || jsonb_build_object('company_name',current_name);
    incoming := jsonb_strip_nulls(incoming);
    if incoming->>'deadline_at' is not null then
      incoming := incoming || jsonb_build_object('deadline_at',(incoming->>'deadline_at')::timestamptz);
    end if;
    if incoming ? 'deadline_on' then incoming := incoming || '{"deadline_at":null}'; end if;
    if incoming ? 'deadline_at' and incoming->>'deadline_at' is not null then incoming := incoming || '{"deadline_on":null}'; end if;
    select coalesce(jsonb_object_agg(f.key,f.value),'{}') into patch
      from jsonb_each(incoming) f where coalesce(before_fields->f.key,'null'::jsonb) is distinct from f.value;
    reason := null;
    if previous.fingerprint=fingerprint then
      kind := 'duplicate'; reason := 'already_imported'; patch := '{}';
    elsif exists (select from jsonb_array_elements(entries) e where e->>'source_id' <> item->>'source_id' and
        (rtrim(e->'fields'->>'posting_url','/')=rtrim(incoming->>'posting_url','/')
        or ((e->'fields'->>'posting_url' is null or incoming->>'posting_url' is null)
            and lower(btrim(e->'fields'->>'company_name'))=lower(btrim(incoming->>'company_name'))))) then
      kind := 'review'; reason := 'batch_duplicate';
    elsif match_count > 1 or (previous.application_id is not null and match_count=1 and candidate_ids[1]<>candidate) then
      kind := 'review'; reason := 'ambiguous';
    elsif candidate is null then
      kind := 'create';
    elsif app.archived_at is not null then
      kind := 'review'; reason := 'archived';
    elsif previous.application_id is null and
       (app.posting_url is null or incoming->>'posting_url' is null
         or exists(select from private.application_import_sources p where p.owner_id=uid and p.application_id=candidate)) then
      kind := 'review'; reason := 'ambiguous';
    elsif patch='{}' then
      kind := 'duplicate'; reason := 'same_fields';
    else
      kind := 'update';
    end if;

    plan := plan || jsonb_build_array(jsonb_build_object(
      'source_id',source,'application_id',candidate,'status',kind,'reason',reason,'revision',app.revision,
      'company_name', incoming->>'company_name',
      'changes',coalesce((select jsonb_agg(jsonb_build_object('field',k,'before',before_fields->k,'after',patch->k) order by k)
                         from jsonb_object_keys(patch) k),'[]'),
      'checklist_count',jsonb_array_length(coalesce(item->'checklist','[]')),
      'stage_count',jsonb_array_length(coalesce(item->'stages','[]')),
      'has_outcome',item ? 'outcome','submission_evidence',item->>'submission_evidence'));
  end loop;
  reviewed := encode(sha256(convert_to(jsonb_build_array(entries,plan)::text,'UTF8')),'hex');
  if selected_ids is null then return jsonb_build_object('preview',reviewed,'rows',plan); end if;
  if reviewed is distinct from expected_preview then raise exception using errcode='40001', message='IMPORT_REVIEW_CHANGED'; end if;
  if (select count(*) from jsonb_array_elements(plan) d
      where (d->>'source_id')::uuid=any(selected_ids) and d->>'status' in ('create','update')) <> cardinality(selected_ids)
     or exists (select 1 from jsonb_array_elements(plan) d
      where d->>'status'='update' and (d->>'source_id')::uuid=any(selected_ids)
      group by d->>'application_id' having count(*) > 1) then
    raise exception using errcode='22023', message='INVALID_SELECTION';
  end if;

  for decision in select value from jsonb_array_elements(plan) loop
    source := (decision->>'source_id')::uuid;
    if not (source=any(selected_ids)) then continue; end if;
    select e into strict item from jsonb_array_elements(entries) e where (e->>'source_id')::uuid=source;
    select coalesce(jsonb_object_agg(c->>'field',c->'after'),'{}')
      into incoming from jsonb_array_elements(decision->'changes') c;
    existing_fields := '{}'::jsonb;
    if decision->>'status'='create' then
      app_id := public.application_create(gen_random_uuid(),incoming->>'company_name',incoming->>'title',incoming->>'posting_url');
      rev := 1;
      if item->>'submission_evidence'='notion_explicit' then
        update public.applications set submission_evidence='notion_explicit' where id=app_id and owner_id=uid;
      end if;
      if item ? 'checklist' then
        -- Only replace default rows created in this transaction, never an existing checklist.
        delete from public.checklist_items where owner_id=uid and application_id=app_id;
        position := 0;
        for related in select value from jsonb_array_elements(item->'checklist') loop
          insert into public.checklist_items(owner_id,application_id,section,label,checked,position)
          values (uid,app_id,'application',btrim(related->>'label'),coalesce((related->>'checked')::boolean,false),position);
          position := position + 1;
        end loop;
      end if;
    else
      app_id := (decision->>'application_id')::uuid;
      rev := (decision->>'revision')::integer;
      select to_jsonb(a) || jsonb_build_object('company_name',c.name) into existing_fields
      from public.applications a join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)
      where a.id=app_id and a.owner_id=uid;
    end if;
    rev := public.workspace_edit_application(app_id,rev,existing_fields || incoming,(incoming->>'submitted_on')::date,'[]');
    if decision->>'status'='create' then
      for related in select value from jsonb_array_elements(coalesce(item->'stages','[]')) loop
        rev := public.workspace_change('save_stage',app_id,rev,related - 'id');
      end loop;
      if item ? 'outcome' then
        rev := public.workspace_change('set_outcome',app_id,rev,item->'outcome');
      end if;
    end if;
    insert into private.application_import_sources(owner_id,source_id,application_id,fingerprint)
      values(uid,source,app_id,encode(sha256(convert_to(item::text,'UTF8')),'hex'))
      on conflict (owner_id,source_id) do update set fingerprint=excluded.fingerprint;
    result := result || jsonb_build_array(jsonb_build_object('source_id',source,'application_id',app_id,'status',decision->>'status'));
  end loop;
  return jsonb_build_object('applied',result);
end $$;

grant create on schema public to next_role_writer;
alter function public.workspace_application_import(jsonb,text,uuid[]) owner to next_role_writer;
revoke create on schema public from next_role_writer;
grant execute on function public.workspace_edit_application(uuid,integer,jsonb,date,jsonb) to next_role_writer;
revoke all on function public.workspace_application_import(jsonb,text,uuid[]) from public, anon, authenticated;
grant execute on function public.workspace_application_import(jsonb,text,uuid[]) to authenticated;
