alter table public.document_versions
  add column source_markdown text check (char_length(btrim(source_markdown)) between 1 and 100000),
  drop constraint document_versions_check1,
  add constraint document_version_source check (num_nonnulls(blob_id, external_url, source_markdown) = 1);

create function private.reject_archive_submission() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (
    select 1 from public.document_versions
    where (owner_id, id) = (new.owner_id, new.version_id) and source_markdown is not null
  ) then
    raise exception using errcode = '23514', message = 'SOURCE_ARCHIVE_IS_NOT_A_SUBMISSION';
  end if;
  return new;
end;
$$;
revoke all on function private.reject_archive_submission() from public, anon, authenticated;

create trigger reject_archive_submission
before insert or update on public.submissions
for each row execute function private.reject_archive_submission();
