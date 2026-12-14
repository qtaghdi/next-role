-- The browser uploads to the existing private reservation first. Finalize metadata atomically.
create function public.workspace_attach_pdf(payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  document_id uuid;
  selected_version uuid;
  app_id uuid := (payload->>'application_id')::uuid;
  uploaded_blob uuid := (payload->>'blob_id')::uuid;
begin
  if not public.application_access() then
    raise exception using errcode='42501',message='ACCESS_DENIED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uploaded_blob::text,0));
  select v.id into selected_version from public.document_versions v
    where v.blob_id=uploaded_blob;
  if found then
    if app_id is not null and not exists (
      select 1 from public.submissions s where s.application_id=app_id and s.version_id=selected_version
    ) then
      raise exception using errcode='22023',message='ATTACHMENT_ALREADY_USED';
    end if;
    return jsonb_build_object('id',selected_version);
  end if;
  document_id := (public.workspace_document_change('create_document',payload)->>'id')::uuid;
  selected_version := (public.workspace_document_change('finish_pdf',payload||jsonb_build_object('document_id',document_id))->>'id')::uuid;
  if app_id is not null then
    perform public.workspace_document_change('link',payload||jsonb_build_object('version_id',selected_version));
  end if;
  return jsonb_build_object('id',selected_version);
end $$;
revoke all on function public.workspace_attach_pdf(jsonb) from public, anon, authenticated;
grant execute on function public.workspace_attach_pdf(jsonb) to authenticated;
