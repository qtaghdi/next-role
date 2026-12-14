alter table public.documents add column template_archived_at timestamptz;

-- Templates reuse the backed-up text source versions, not the submitted PDF/link versions.
create function private.reject_mixed_document_version() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if exists (
    select 1 from public.document_versions v where (v.owner_id,v.document_id)=(new.owner_id,new.document_id)
      and (v.source_markdown is null) <> (new.source_markdown is null)
  ) then
    raise exception using errcode='23514', message='DOCUMENT_VERSION_KIND_MISMATCH';
  end if;
  return new;
end $$;
revoke all on function private.reject_mixed_document_version() from public, anon, authenticated;
create trigger reject_mixed_document_version before insert or update on public.document_versions
for each row execute function private.reject_mixed_document_version();

create function public.workspace_templates() returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'archive_at',d.template_archived_at,
      'version',v.version_no,'body',v.source_markdown) order by v.created_at desc,d.id),'[]')
  from public.documents d cross join lateral (
    select version_no,source_markdown,created_at from public.document_versions v
    where (v.owner_id,v.document_id)=(d.owner_id,d.id)
    order by version_no desc limit 1
  ) v
  where v.source_markdown is not null and (select private.is_app_owner());
$$;

create function public.workspace_template_change(operation text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid := private.request_user_id();
  doc public.documents%rowtype;
  version public.document_versions%rowtype;
  name_input text := btrim(payload->>'name');
  text_input text := payload->>'body';
begin
  if uid is null or not private.is_app_owner() then
    raise exception using errcode='42501',message='ACCESS_DENIED';
  end if;
  if operation in ('create','edit') and (coalesce(char_length(name_input),0) not between 1 and 160
    or coalesce(char_length(btrim(text_input)),0) not between 1 and 100000) then
    raise exception using errcode='22023',message='INVALID_TEMPLATE';
  end if;
  if operation='create' then
    insert into public.documents(owner_id,name,kind) values(uid,name_input,'other') returning * into doc;
    insert into public.document_versions(owner_id,document_id,version_no,source_markdown)
      values(uid,doc.id,1,text_input);
  elsif operation in ('edit','archive','restore') then
    select * into doc from public.documents where id=(payload->>'id')::uuid and owner_id=uid for update;
    select * into version from public.document_versions where owner_id=uid and document_id=doc.id order by version_no desc limit 1;
    if version.source_markdown is null then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
    if operation='edit' then
      if doc.template_archived_at is not null or version.version_no is distinct from (payload->>'version')::int then
        raise exception using errcode='40001',message='REVISION_CONFLICT';
      end if;
      if name_input is distinct from doc.name or text_input is distinct from version.source_markdown then
        update public.documents set name=name_input where owner_id=uid and id=doc.id;
        insert into public.document_versions(owner_id,document_id,version_no,source_markdown)
          values(uid,doc.id,version.version_no+1,text_input);
      end if;
    else
      update public.documents set template_archived_at=case when operation='archive' then coalesce(doc.template_archived_at,now()) end
      where owner_id=uid and id=doc.id;
    end if;
  else
    raise exception using errcode='22023',message='UNKNOWN_OPERATION';
  end if;
  return jsonb_build_object('id',doc.id);
end $$;

grant create on schema public to next_role_writer;
alter function public.workspace_template_change(text,jsonb) owner to next_role_writer;
revoke create on schema public from next_role_writer;
revoke all on function public.workspace_templates(),public.workspace_template_change(text,jsonb) from public, anon, authenticated;
grant execute on function public.workspace_templates(),public.workspace_template_change(text,jsonb) to authenticated;

create or replace function public.workspace_documents() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'documents',coalesce((select jsonb_agg(to_jsonb(d)-'owner_id'-'template_archived_at' order by d.created_at desc,d.id)
      from public.documents d where not exists (
        select 1 from public.document_versions v where (v.owner_id,v.document_id)=(d.owner_id,d.id) and v.source_markdown is not null
      )),'[]'),
    'versions',coalesce((select jsonb_agg((to_jsonb(v)-'owner_id') || jsonb_build_object('storage_key',b.storage_key,'filename',b.filename)
      order by v.document_id,v.version_no desc) from public.document_versions v
      left join public.blobs b on (b.owner_id,b.id)=(v.owner_id,v.blob_id) where v.source_markdown is null),'[]'),
    'submissions',coalesce((select jsonb_agg(jsonb_build_object('application_id',s.application_id,'version_id',s.version_id,
      'company_name',c.name,'title',a.title) order by s.linked_at desc)
      from public.submissions s join public.applications a on (a.owner_id,a.id)=(s.owner_id,s.application_id)
      join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)),'[]'));
$$;
