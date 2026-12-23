begin;

-- Read the pinned version and stored answers without changing the worker flow.
-- Timestamp filters form a half-open interval: [p_from, p_to).
create function public.checklist_inspection_history(
  p_area text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_worker_id uuid default null
)
returns table (
  worker_id uuid,
  assignment_id uuid,
  attempt_id uuid,
  attempt_no integer,
  template_version_id uuid,
  title text,
  area text,
  version integer,
  items jsonb,
  answers jsonb,
  status text,
  submitted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'admin'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
  ) then
    raise exception 'Only administrators can read inspection history.' using errcode = '42501';
  end if;

  return query
    select t.worker_id, a.id, t.id, t.attempt_no, t.template_version_id,
      a.title, a.area, a.version, v.items, t.answers, t.status, t.submitted_at
    from public.checklist_inspection_attempts t
    join public.checklist_assignments a on a.id = t.assignment_id
    join public.checklist_template_versions v on v.id = t.template_version_id
    where (p_area is null or a.area = p_area)
      and (p_from is null or t.submitted_at >= p_from)
      and (p_to is null or t.submitted_at < p_to)
      and (p_worker_id is null or t.worker_id = p_worker_id)
    order by t.submitted_at desc, t.id desc;
end;
$$;

revoke all on function public.checklist_inspection_history(text, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_history(text, timestamptz, timestamptz, uuid)
  to authenticated;

commit;
