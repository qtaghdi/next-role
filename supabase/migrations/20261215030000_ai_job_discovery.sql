create function private.insert_application(
  owner uuid, company_name text, title text, posting_url text,
  job_role text default null, job_region text default null, job_notes text default null,
  deadline_on date default null, deadline_at timestamptz default null
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  new_company uuid;
  new_application uuid;
begin
  insert into public.companies(owner_id,name) values(owner,company_name) returning id into new_company;
  insert into public.applications(owner_id,company_id,title,posting_url,role,region,notes,deadline_on,deadline_at)
    values(owner,new_company,title,posting_url,job_role,job_region,job_notes,deadline_on,deadline_at)
    returning id into new_application;
  insert into public.checklist_items(owner_id,application_id,label,position)
    values(owner,new_application,'공고 요건 확인',0),
          (owner,new_application,'제출 자료 준비',1),
          (owner,new_application,'지원 완료 여부 기록',2);
  return new_application;
end;
$$;

revoke all on function private.insert_application(uuid,text,text,text,text,text,text,date,timestamptz) from public, anon, authenticated;
grant execute on function private.insert_application(uuid,text,text,text,text,text,text,date,timestamptz) to next_role_writer;

create or replace function public.application_create(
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

  new_application := private.insert_application(user_id,normalized_name,normalized_title,normalized_url);
  insert into private.mutation_requests(owner_id,request_id,input,result_id)
    values (user_id,application_create.request_id,normalized_input,new_application);
  return new_application;
end;
$$;

create function public.ai_add_discovered_application(connection uuid, discovered_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  owner uuid;
  source_url text;
  company_name text;
  application_id uuid;
begin
  select c.owner_id into owner
  from public.ai_connections c join private.app_owners a on a.auth_user_id=c.owner_id
  where c.id=connection for key share of c;
  if owner is null then
    raise exception using errcode='42501', message='ACCESS_DENIED';
  end if;
  if jsonb_typeof(discovered_fields) is distinct from 'object' or pg_column_size(discovered_fields)>8192 then
    raise exception using errcode='22023', message='INVALID_DISCOVERED_APPLICATION';
  end if;
  source_url := rtrim(discovered_fields->>'posting_url','/');
  company_name := btrim(discovered_fields->>'company_name');
  if source_url is null or char_length(source_url)>2048
     or source_url !~* '^https://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$'
     or coalesce(char_length(company_name),0) not between 1 and 120
     or coalesce(char_length(btrim(discovered_fields->>'title')),0) not between 1 and 160
     or coalesce(char_length(btrim(discovered_fields->>'notes')),0) not between 1 and 500
     or exists (select from jsonb_object_keys(discovered_fields) k where k not in
       ('company_name','title','posting_url','role','region','notes','deadline_on','deadline_at'))
     or num_nonnulls(discovered_fields->>'deadline_on', discovered_fields->>'deadline_at') > 1 then
    raise exception using errcode='22023', message='INVALID_DISCOVERED_APPLICATION';
  end if;

  -- Serialize the match and insert against the regular application writers.
  lock table public.applications in share row exclusive mode;
  select a.id into application_id
  from public.applications a join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)
  where a.owner_id=owner and (
    rtrim(a.posting_url,'/')=source_url
    or (a.posting_url is null and lower(btrim(c.name))=lower(company_name))
  )
  order by a.id
  limit 1;
  if application_id is not null then
    return jsonb_build_object('status','skipped_existing','application_id',application_id);
  end if;

  application_id := private.insert_application(
    owner,company_name,btrim(discovered_fields->>'title'),source_url,
    nullif(btrim(discovered_fields->>'role'),''),nullif(btrim(discovered_fields->>'region'),''),
    btrim(discovered_fields->>'notes'),(discovered_fields->>'deadline_on')::date,
    (discovered_fields->>'deadline_at')::timestamptz
  );
  return jsonb_build_object('status','created','application_id',application_id);
end;
$$;

revoke all on function public.ai_add_discovered_application(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.ai_add_discovered_application(uuid,jsonb) to service_role;
