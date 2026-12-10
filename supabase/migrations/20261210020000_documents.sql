create table public.documents (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users,
  name text not null check(char_length(btrim(name)) between 1 and 160),
  kind text not null check(kind in ('resume','cover_letter','portfolio','other')),
  created_at timestamptz not null default now(), unique(owner_id,id)
);
create table public.blobs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users,
  storage_key text not null unique, purpose text not null check(purpose in ('pdf','logo')),
  filename text not null check(length(filename) between 1 and 240),
  mime text not null, size integer not null, sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
  state text not null default 'pending' check(state in ('pending','complete')),
  expires_at timestamptz not null default now()+interval '30 minutes', unique(owner_id,id),
  check((purpose='pdf' and mime='application/pdf' and size between 5 and 26214400) or
        (purpose='logo' and mime in ('image/png','image/jpeg','image/webp') and size between 8 and 1048576))
);
create table public.document_versions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, document_id uuid not null,
  version_no integer not null check(version_no>0), label text,
  blob_id uuid, external_url text check(external_url ~* '^https?://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$'),
  commit_sha text check(commit_sha is null or (commit_sha ~ '^([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$' and external_url is not null)),
  created_at timestamptz not null default now(),
  foreign key(owner_id,document_id) references public.documents(owner_id,id),
  foreign key(owner_id,blob_id) references public.blobs(owner_id,id),
  unique(owner_id,id), unique(owner_id,document_id,version_no), unique(blob_id),
  check(num_nonnulls(blob_id,external_url)=1)
);
create table public.submissions (
  owner_id uuid not null, application_id uuid not null, version_id uuid not null, linked_at timestamptz not null default now(),
  primary key(owner_id,application_id,version_id),
  foreign key(owner_id,application_id) references public.applications(owner_id,id),
  foreign key(owner_id,version_id) references public.document_versions(owner_id,id)
);
alter table public.companies add column logo_blob_id uuid,
  add foreign key (owner_id,logo_blob_id) references public.blobs(owner_id,id);

do $$
declare t text;
begin
  foreach t in array array['documents','blobs','document_versions','submissions'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy member_read on public.%I for select to authenticated using (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))',t);
    execute format('create policy writer_access on public.%I for all to next_role_writer using (owner_id = (select private.request_user_id()) and (select private.is_app_owner())) with check (owner_id = (select private.request_user_id()) and (select private.is_app_owner()))',t);
  end loop;
end $$;
grant select,insert,update on public.documents, public.blobs to next_role_writer;
grant select,insert on public.document_versions to next_role_writer;
grant select,insert,delete on public.submissions to next_role_writer;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('next-role-files','next-role-files',false,26214400,array['application/pdf','image/png','image/jpeg','image/webp']);
create policy next_role_upload on storage.objects for insert to authenticated with check (
  bucket_id='next-role-files' and exists(select 1 from public.blobs b where b.storage_key=name and b.state='pending' and b.expires_at>now())
);
create policy next_role_download on storage.objects for select to authenticated using (
  bucket_id='next-role-files' and exists(select 1 from public.blobs b where b.storage_key=name and b.state='complete')
);
-- Managed Storage inspection is confined to one owned reservation and returns only a boolean.
create function private.upload_matches(reservation uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.is_app_owner() and exists(
    select 1 from public.blobs b join storage.objects o on o.bucket_id='next-role-files' and o.name=b.storage_key
    where b.id=reservation and b.owner_id=private.request_user_id() and b.state='pending'
      and b.expires_at>now() and o.metadata->>'size'=b.size::text and o.metadata->>'mimetype'=b.mime
  );
$$;
revoke all on function private.upload_matches(uuid) from public, anon, authenticated;
grant execute on function private.upload_matches(uuid) to next_role_writer;

create function public.workspace_documents() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'documents',coalesce((select jsonb_agg(to_jsonb(d)-'owner_id' order by d.created_at desc,d.id) from public.documents d),'[]'),
    'versions',coalesce((select jsonb_agg((to_jsonb(v)-'owner_id') || jsonb_build_object('storage_key',b.storage_key,'filename',b.filename)
      order by v.document_id,v.version_no desc)
      from public.document_versions v left join public.blobs b on (b.owner_id,b.id)=(v.owner_id,v.blob_id)),'[]'),
    'submissions',coalesce((select jsonb_agg(jsonb_build_object('application_id',s.application_id,'version_id',s.version_id,'company_name',c.name,'title',a.title) order by s.linked_at desc)
      from public.submissions s join public.applications a on (a.owner_id,a.id)=(s.owner_id,s.application_id)
      join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)),'[]'));
$$;
create function public.workspace_logo(target_id uuid) returns text
language sql stable security invoker set search_path='' as $$
  select b.storage_key from public.applications a join public.companies c on (c.owner_id,c.id)=(a.owner_id,a.company_id)
  join public.blobs b on (b.owner_id,b.id)=(c.owner_id,c.logo_blob_id)
  where a.id=target_id and b.state='complete' and b.purpose='logo';
$$;
create function public.workspace_document_change(operation text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid := private.request_user_id();
  row_id uuid;
  reservation public.blobs%rowtype;
  app public.applications%rowtype;
  version_num integer;
  doc_id uuid;
  ver_id uuid;
begin
  if uid is null or not private.is_app_owner() then raise exception using errcode='42501',message='ACCESS_DENIED'; end if;
  if operation='create_document' then
    insert into public.documents(owner_id,name,kind) values(uid,btrim(payload->>'name'),payload->>'kind') returning id into row_id;
  elsif operation='reserve' then
    row_id:=gen_random_uuid();
    insert into public.blobs(id,owner_id,storage_key,purpose,filename,mime,size,sha256)
    values(row_id,uid,uid::text||'/'||row_id::text,payload->>'purpose',payload->>'filename',payload->>'mime',(payload->>'size')::integer,payload->>'sha256')
    returning * into reservation;
    return jsonb_build_object('id',reservation.id,'storage_key',reservation.storage_key);
  elsif operation in ('finish_pdf','add_link') then
    doc_id:=(payload->>'document_id')::uuid;
    perform id from public.documents where id=doc_id and owner_id=uid for update;
    if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
    if operation='finish_pdf' then
      select * into reservation from public.blobs where id=(payload->>'blob_id')::uuid and owner_id=uid and purpose='pdf' for update;
      if reservation.state='complete' then
        select id into row_id from public.document_versions where document_id=doc_id and owner_id=uid and blob_id=reservation.id;
        if found then return jsonb_build_object('id',row_id); end if;
      end if;
      if reservation.id is null or not private.upload_matches(reservation.id) then raise exception using errcode='22023',message='UPLOAD_NOT_VERIFIED'; end if;
      update public.blobs set state='complete' where id=reservation.id and owner_id=uid;
    end if;
    select coalesce(max(version_no),0)+1 into version_num from public.document_versions where document_id=doc_id and owner_id=uid;
    insert into public.document_versions(owner_id,document_id,version_no,label,blob_id,external_url,commit_sha)
    values(uid,doc_id,version_num,nullif(btrim(payload->>'label'),''),reservation.id,
      case when operation='add_link' then nullif(btrim(payload->>'external_url'),'') end,
      case when operation='add_link' then nullif(btrim(payload->>'commit_sha'),'') end)
    returning id into row_id;
  elsif operation in ('link','unlink','finish_logo','remove_logo') then
    select * into app from public.applications where id=(payload->>'application_id')::uuid and owner_id=uid for update;
    if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
    if app.revision is distinct from (payload->>'revision')::integer then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
    ver_id:=(payload->>'version_id')::uuid;
    if operation='link' then
      if not exists(select 1 from public.document_versions where id=ver_id and owner_id=uid) then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
      insert into public.submissions(owner_id,application_id,version_id) values(uid,app.id,ver_id) on conflict do nothing;
    elsif operation='unlink' then
      delete from public.submissions where application_id=app.id and owner_id=uid and version_id=ver_id;
    elsif operation='remove_logo' then
      update public.companies set logo_blob_id=null,updated_at=now(),revision=revision+1 where id=app.company_id and owner_id=uid;
    else
      select * into reservation from public.blobs where id=(payload->>'blob_id')::uuid and owner_id=uid and purpose='logo' for update;
      if reservation.id is null or not private.upload_matches(reservation.id) then raise exception using errcode='22023',message='UPLOAD_NOT_VERIFIED'; end if;
      update public.blobs set state='complete' where id=reservation.id and owner_id=uid;
      update public.companies set logo_blob_id=reservation.id,updated_at=now(),revision=revision+1 where id=app.company_id and owner_id=uid;
    end if;
    update public.applications set revision=revision+1,updated_at=now() where id=app.id and owner_id=uid;
    row_id:=app.id;
  else raise exception using errcode='22023',message='UNKNOWN_OPERATION';
  end if;
  return jsonb_build_object('id',row_id);
end $$;
grant create on schema public to next_role_writer;
alter function public.workspace_document_change(text,jsonb) owner to next_role_writer;
revoke create on schema public from next_role_writer;
revoke all on function public.workspace_documents(),public.workspace_logo(uuid),public.workspace_document_change(text,jsonb)
from public, anon, authenticated;
grant execute on function public.workspace_documents(),public.workspace_logo(uuid),public.workspace_document_change(text,jsonb) to authenticated;

create function public.workspace_export() returns jsonb
language sql stable security invoker set search_path='' as $$
  select case when private.is_app_owner() then jsonb_build_object(
    'schema_version',1,'exported_at',now(),
    'companies',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.companies t),'[]'),
    'applications',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.applications t),'[]'),
    'stages',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.stages t),'[]'),
    'checklist_items',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.checklist_items t),'[]'),
    'interview_questions',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.interview_questions t),'[]'),
    'application_outcomes',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.application_outcomes t),'[]'),
    'documents',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.documents t),'[]'),
    'blobs',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.blobs t where t.state='complete'),'[]'),
    'document_versions',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.document_versions t),'[]'),
    'submissions',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from public.submissions t),'[]')
  ) end;
$$;
revoke all on function public.workspace_export() from public, anon, authenticated;
grant execute on function public.workspace_export() to authenticated;
