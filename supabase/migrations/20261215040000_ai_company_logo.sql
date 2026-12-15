create function public.ai_company_logo_owner(connection uuid, application uuid)
returns uuid language sql stable security definer set search_path='' as $$
  select a.owner_id from public.applications a
  join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)
  where a.id=application and a.owner_id=private.ai_owner(connection)
    and c.logo_blob_id is null;
$$;

create function public.ai_attach_company_logo(
  connection uuid, application uuid, blob_id uuid, image_mime text, image_size integer, image_sha256 text
)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  owner uuid;
  target_company uuid;
  path text;
begin
  select a.owner_id,c.id into owner,target_company
  from public.ai_connections link
  join private.app_owners owner_record on owner_record.auth_user_id=link.owner_id
  join public.applications a on a.owner_id=link.owner_id
  join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)
  where link.id=connection and a.id=application and c.logo_blob_id is null
  for key share of link for update of c;
  if not found then return false; end if;

  path := owner::text || '/' || blob_id::text;
  if not exists (
    select from storage.objects o where o.bucket_id='next-role-files' and o.name=path
      and o.metadata->>'size'=image_size::text and o.metadata->>'mimetype'=image_mime
  ) then return false; end if;

  insert into public.blobs(id,owner_id,storage_key,purpose,filename,mime,size,sha256,state)
    values(blob_id,owner,path,'logo','company-logo',image_mime,image_size,image_sha256,'complete');
  update public.companies set logo_blob_id=blob_id,updated_at=now(),revision=revision+1
    where id=target_company and owner_id=owner;
  return true;
end;
$$;

revoke all on function public.ai_company_logo_owner(uuid,uuid),
  public.ai_attach_company_logo(uuid,uuid,uuid,text,integer,text) from public, anon, authenticated, service_role;
grant execute on function public.ai_company_logo_owner(uuid,uuid),
  public.ai_attach_company_logo(uuid,uuid,uuid,text,integer,text) to service_role;
