-- The existing five-argument call remains available to older builds and the importer.
create function public.workspace_edit_application(
  target_id uuid,
  expected_revision integer,
  fields jsonb,
  submission_date date,
  checklist_labels jsonb,
  checklist_orders jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.request_user_id();
  rev integer;
  ordered_group jsonb;
  item_ids uuid[];
  seen uuid[] := '{}';
  first_item public.checklist_items%rowtype;
  group_count integer;
  selected_count integer;
begin
  if jsonb_typeof(checklist_orders) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_CHECKLIST_ORDER';
  end if;
  -- Locks the parent and checks the existing owner and optimistic revision boundary.
  rev := public.workspace_edit_application(target_id, expected_revision, fields, submission_date, checklist_labels);
  for ordered_group in select value from jsonb_array_elements(checklist_orders) loop
    if jsonb_typeof(ordered_group) is distinct from 'array' then
      raise exception using errcode = '22023', message = 'INVALID_CHECKLIST_ORDER';
    end if;
    select array_agg(value::uuid order by ordinality) into item_ids
      from jsonb_array_elements_text(ordered_group) with ordinality;
    if coalesce(cardinality(item_ids),0) < 2 or item_ids && seen then
      raise exception using errcode = '22023', message = 'INVALID_CHECKLIST_ORDER';
    end if;
    select * into first_item from public.checklist_items
      where id=item_ids[1] and application_id=target_id and owner_id=uid;
    if not found then
      raise exception using errcode = '22023', message = 'INVALID_CHECKLIST_ORDER';
    end if;
    select count(*), count(*) filter (where item.id=any(item_ids))
      into group_count, selected_count
      from public.checklist_items item
      where item.application_id=target_id and item.owner_id=uid
        and item.section=first_item.section and item.stage_id is not distinct from first_item.stage_id;
    if selected_count<>cardinality(item_ids) or group_count<>selected_count then
      raise exception using errcode = '22023', message = 'INVALID_CHECKLIST_ORDER';
    end if;
    update public.checklist_items item
      set position=ordered.ordinality-1, revision=item.revision+1, updated_at=now()
      from unnest(item_ids) with ordinality ordered(id,ordinality)
      where item.id=ordered.id and item.application_id=target_id and item.owner_id=uid
        and item.position<>ordered.ordinality-1;
    seen := seen || item_ids;
  end loop;
  return rev;
end $$;

grant create on schema public to next_role_writer;
alter function public.workspace_edit_application(uuid,integer,jsonb,date,jsonb,jsonb) owner to next_role_writer;
revoke create on schema public from next_role_writer;
revoke all on function public.workspace_edit_application(uuid,integer,jsonb,date,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.workspace_edit_application(uuid,integer,jsonb,date,jsonb,jsonb) to authenticated;
