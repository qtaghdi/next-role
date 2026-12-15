create function public.workspace_attach_document_link(payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.request_user_id();
  doc_id uuid := (payload->>'document_id')::uuid;
  app_id uuid := (payload->>'application_id')::uuid;
  version_id uuid;
begin
  if uid is null or not private.is_app_owner() then
    raise exception using errcode = '42501', message = 'ACCESS_DENIED';
  end if;

  insert into public.documents(id,owner_id,name,kind)
    values(doc_id,uid,btrim(payload->>'name'),payload->>'kind')
    on conflict (id) do nothing;
  if found then
    version_id := (public.workspace_document_change('add_link',payload)->>'id')::uuid;
    if app_id is not null then
      perform public.workspace_document_change('link',payload || jsonb_build_object('version_id',version_id));
    end if;
  else
    select v.id into version_id
      from public.documents d join public.document_versions v on v.document_id=d.id and v.owner_id=d.owner_id
      where d.id=doc_id and d.owner_id=uid and d.name=btrim(payload->>'name') and d.kind=payload->>'kind'
        and v.version_no=1 and v.external_url=btrim(payload->>'external_url')
        and (app_id is null or exists (
          select 1 from public.submissions s where s.application_id=app_id and s.version_id=v.id and s.owner_id=uid
        ));
    if not found then
      raise exception using errcode = '22023', message = 'DOCUMENT_REQUEST_CONFLICT';
    end if;
  end if;
  return jsonb_build_object('id',version_id);
end $$;

create function public.workspace_edit_application(
  target_id uuid, expected_revision integer, fields jsonb, submission_date date,
  checklist_labels jsonb, checklist_orders jsonb, checklist_deletions jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.request_user_id();
  revision_after_edit integer;
  removed_count integer;
begin
  if jsonb_typeof(checklist_deletions) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_CHECKLIST_DELETIONS';
  end if;
  revision_after_edit := public.workspace_edit_application(
    target_id,expected_revision,fields,submission_date,checklist_labels,checklist_orders
  );
  delete from public.checklist_items item
    using jsonb_array_elements_text(checklist_deletions) as selected(id)
    where item.id=selected.id::uuid and item.owner_id=uid and item.application_id=target_id;
  get diagnostics removed_count = row_count;
  if removed_count <> jsonb_array_length(checklist_deletions) then
    raise exception using errcode = '22023', message = 'INVALID_CHECKLIST_DELETIONS';
  end if;
  return revision_after_edit;
end $$;

grant create on schema public to next_role_writer;
alter function public.workspace_attach_document_link(jsonb) owner to next_role_writer;
alter function public.workspace_edit_application(uuid,integer,jsonb,date,jsonb,jsonb,jsonb) owner to next_role_writer;
revoke create on schema public from next_role_writer;
revoke all on function public.workspace_attach_document_link(jsonb) from public, anon, authenticated;
revoke all on function public.workspace_edit_application(uuid,integer,jsonb,date,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.workspace_attach_document_link(jsonb) to authenticated;
grant execute on function public.workspace_edit_application(uuid,integer,jsonb,date,jsonb,jsonb,jsonb) to authenticated;
