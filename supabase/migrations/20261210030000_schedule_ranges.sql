-- Range end is exclusive. Forty-two days covers a complete month grid.
create function public.workspace_schedule(range_start date, range_end date)
returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if range_start is null or range_end is null or range_end <= range_start or range_end - range_start > 42 then
    raise exception using errcode='22023',message='INVALID_SCHEDULE_RANGE';
  end if;
  return (
    with active as (select * from public.workspace_applications where archived_at is null and active),
    events as (
      select a.id event_id,a.id application_id,a.company_name,a.title,'deadline' kind,null::text label,
        coalesce(a.deadline_on,(a.deadline_at at time zone 'Asia/Seoul')::date) event_on,a.deadline_at starts_at,null::timestamptz ends_at
      from active a where a.submitted_on is null and a.submission_evidence is null and a.deadline_cutoff is not null
      union all
      select s.id,a.id,a.company_name,a.title,s.kind::text,s.label,
        coalesce(s.planned_on,(s.starts_at at time zone 'Asia/Seoul')::date),s.starts_at,s.ends_at
      from active a join public.stages s on (s.owner_id,s.application_id)=(a.owner_id,a.id)
      where s.activity <> 'canceled'
    )
    select jsonb_build_object(
      'events',coalesce((select jsonb_agg(to_jsonb(e) order by event_on,starts_at nulls first,company_name,event_id)
        from events e where event_on >= range_start and event_on < range_end),'[]'),
      'upcoming',coalesce((select jsonb_agg(to_jsonb(u) order by u.deadline_cutoff,u.application_id) from (
        select a.id application_id,a.company_name,a.title,a.deadline_cutoff,a.deadline_on,a.deadline_at from active a
        where a.submitted_on is null and a.submission_evidence is null and a.deadline_cutoff>now()
        order by a.deadline_cutoff,a.id limit 8) u),'[]'))
  );
end $$;

revoke all on function public.workspace_schedule(date,date) from public, anon, authenticated;
grant execute on function public.workspace_schedule(date,date) to authenticated;
