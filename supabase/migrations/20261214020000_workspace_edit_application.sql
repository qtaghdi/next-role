-- Reuse existing owner and revision checks inside one database transaction.
create function public.workspace_edit_application(
  target_id uuid,
  expected_revision integer,
  fields jsonb,
  submission_date date default null,
  checklist_labels jsonb default '[]'
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  rev integer;
  item jsonb;
begin
  if jsonb_typeof(checklist_labels) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT';
  end if;
  rev := public.workspace_change('edit', target_id, expected_revision, fields);
  if submission_date is not null then
    rev := public.workspace_change('record_submission', target_id, rev, jsonb_build_object('submitted_on', submission_date));
  end if;
  for item in select value from jsonb_array_elements(checklist_labels) loop
    if nullif(btrim(item->>'label'), '') is null or char_length(btrim(item->>'label')) > 160 or item->>'id' is null then
      raise exception using errcode = '22023', message = 'INVALID_INPUT';
    end if;
    rev := public.workspace_change('save_checklist', target_id, rev,
      jsonb_build_object('id', item->>'id', 'label', item->>'label'));
  end loop;
  return rev;
end $$;
revoke all on function public.workspace_edit_application(uuid, integer, jsonb, date, jsonb) from public, anon, authenticated;
grant execute on function public.workspace_edit_application(uuid, integer, jsonb, date, jsonb) to authenticated;
