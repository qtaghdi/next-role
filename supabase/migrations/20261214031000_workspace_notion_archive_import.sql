-- Preserve immutable Notion reference pages separately from submitted documents.
create function public.workspace_notion_archive_import(entries jsonb, expected_preview text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid := private.request_user_id();
  item jsonb;
  doc_id uuid;
  ver_id uuid;
  doc public.documents%rowtype;
  existing public.document_versions%rowtype;
  plan jsonb := '[]';
  reviewed text;
  status text;
  created integer := 0;
begin
  if uid is null or not private.is_app_owner() then
    raise exception using errcode='42501', message='ACCESS_DENIED';
  end if;
  if jsonb_typeof(entries) is distinct from 'array' or pg_column_size(entries) > 1048576 then
    raise exception using errcode='22023', message='INVALID_ARCHIVE';
  end if;
  if jsonb_array_length(entries) not between 1 and 25 then
    raise exception using errcode='22023', message='INVALID_ARCHIVE';
  end if;
  if (select count(distinct (e->>'document_id')::uuid) from jsonb_array_elements(entries) e) <> jsonb_array_length(entries)
     or (select count(distinct (e->>'version_id')::uuid) from jsonb_array_elements(entries) e) <> jsonb_array_length(entries) then
    raise exception using errcode='22023', message='DUPLICATE_ARCHIVE';
  end if;
  if expected_preview is not null then
    lock table public.documents in share row exclusive mode;
  end if;

  for item in select value from jsonb_array_elements(entries) loop
    doc_id := (item->>'document_id')::uuid;
    ver_id := (item->>'version_id')::uuid;
    if jsonb_typeof(item->'name') is distinct from 'string' or char_length(btrim(item->>'name')) not between 1 and 160
      or jsonb_typeof(item->'markdown') is distinct from 'string' or char_length(btrim(item->>'markdown')) not between 1 and 100000 then
      raise exception using errcode='22023', message='INVALID_ARCHIVE';
    end if;
    select * into doc from public.documents d where d.owner_id=uid and d.id=doc_id;
    select * into existing from public.document_versions v where v.owner_id=uid and v.id=ver_id;
    if doc.id is not null and existing.document_id=doc.id and doc.name=btrim(item->>'name')
      and existing.source_markdown=item->>'markdown' then
      status := 'duplicate';
    elsif doc.id is not null or existing.id is not null then
      status := 'review';
    else
      status := 'create';
    end if;
    plan := plan || jsonb_build_array(jsonb_build_object('document_id',doc_id,'name',btrim(item->>'name'),'status',status));
  end loop;
  reviewed := encode(sha256(convert_to(jsonb_build_array(entries,plan)::text,'UTF8')),'hex');
  if expected_preview is null then return jsonb_build_object('preview',reviewed,'rows',plan); end if;
  if reviewed is distinct from expected_preview then raise exception using errcode='40001', message='IMPORT_REVIEW_CHANGED'; end if;

  for item in select e.value from jsonb_array_elements(entries) e
    join jsonb_array_elements(plan) p on (p->>'document_id')::uuid=(e.value->>'document_id')::uuid
    where p->>'status'='create'
  loop
    doc_id := (item->>'document_id')::uuid;
    insert into public.documents(id,owner_id,name,kind) values(doc_id,uid,btrim(item->>'name'),'other');
    insert into public.document_versions(id,owner_id,document_id,version_no,label,source_markdown)
      values ((item->>'version_id')::uuid,uid,doc_id,1,'Notion 원문',item->>'markdown');
    created := created + 1;
  end loop;
  return jsonb_build_object('created',created);
end $$;

grant create on schema public to next_role_writer;
alter function public.workspace_notion_archive_import(jsonb,text) owner to next_role_writer;
revoke create on schema public from next_role_writer;
revoke all on function public.workspace_notion_archive_import(jsonb,text) from public, anon, authenticated;
grant execute on function public.workspace_notion_archive_import(jsonb,text) to authenticated;
