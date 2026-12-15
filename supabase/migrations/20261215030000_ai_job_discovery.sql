create function public.ai_add_discovered_application(connection uuid, discovered_fields jsonb)
returns jsonb language plpgsql security definer set search_path=''
set "request.jwt.claim.sub" to '' as $$
declare
  owner uuid;
  source_id uuid;
  posting_url text;
  entries jsonb;
  preview jsonb;
  review_row jsonb;
  applied jsonb;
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
  posting_url := rtrim(discovered_fields->>'posting_url','/');
  if posting_url is null or char_length(posting_url)>2048
     or posting_url !~* '^https://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$'
     or coalesce(char_length(btrim(discovered_fields->>'title')),0) not between 1 and 160
     or coalesce(char_length(btrim(discovered_fields->>'notes')),0) not between 1 and 500
     or exists (select from jsonb_object_keys(discovered_fields) k where k not in
       ('company_name','title','posting_url','role','region','notes','deadline_on','deadline_at'))
     or num_nonnulls(discovered_fields->>'deadline_on', discovered_fields->>'deadline_at') > 1 then
    raise exception using errcode='22023', message='INVALID_DISCOVERED_APPLICATION';
  end if;

  perform set_config('request.jwt.claim.sub', owner::text, true);
  -- Use the same write lock as the reviewed import path before checking for matches.
  lock table public.applications in share row exclusive mode;
  source_id := md5('mcp-job-discovery:' || posting_url)::uuid;
  entries := jsonb_build_array(jsonb_build_object('source_id',source_id,'fields',
    discovered_fields || jsonb_build_object('intent','reviewing','posting_url',posting_url)));
  preview := public.workspace_application_import(entries);
  review_row := preview->'rows'->0;
  if review_row->>'status' <> 'create' then
    return jsonb_strip_nulls(jsonb_build_object('status','skipped_existing','application_id',review_row->>'application_id'));
  end if;

  applied := public.workspace_application_import(entries,preview->>'preview',array[source_id]);
  return jsonb_build_object('status','created','application_id',applied->'applied'->0->>'application_id');
end;
$$;

revoke all on function public.ai_add_discovered_application(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.ai_add_discovered_application(uuid,jsonb) to service_role;
