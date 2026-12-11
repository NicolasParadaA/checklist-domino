begin;

-- A worker opens one of their own assignments and reads the exact published
-- version pinned by it, together with the nullable metadata of an already sent
-- initial attempt. One snapshot answers both the live eligibility question and
-- the document, so a role or account change cannot split the two.
create function public.checklist_inspection_open(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  eligible boolean;
  opened jsonb;
begin
  select
      exists (
        select 1 from public.app_profiles p
        join auth.users u on u.id = p.user_id
        where p.user_id = auth.uid() and p.role = 'worker'
          and u.deleted_at is null
          and (u.banned_until is null or u.banned_until <= statement_timestamp())
      ),
      (
        select jsonb_build_object(
            'id', a.id,
            'title', a.title,
            'area', a.area,
            'version', a.version,
            'due_on', a.due_on,
            'template_version_id', a.template_version_id,
            'items', v.items,
            'attempt_id', t.id,
            'submitted_at', t.submitted_at
          )
        from public.checklist_assignments a
        join public.checklist_template_versions v on v.id = a.template_version_id
        left join public.checklist_inspection_attempts t
          on t.assignment_id = a.id and t.attempt_no = 1
        where a.id = p_assignment_id and a.worker_id = auth.uid()
      )
    into eligible, opened;

  if not eligible then
    raise exception 'Only workers can open an inspection.' using errcode = '42501';
  end if;
  -- Filtering by owner keeps another worker's assignment indistinguishable
  -- from one that does not exist.
  if opened is null then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;
  return opened;
end;
$$;

-- The inbox lists only this worker's assignments that still lack a sent initial
-- attempt, oldest due date first, and returns no rows when nothing is pending.
create function public.checklist_inspection_pending()
returns table (id uuid, title text, area text, version integer, due_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
  ) then
    raise exception 'Only workers can read their pending checklists.' using errcode = '42501';
  end if;

  return query
    select a.id, a.title, a.area, a.version, a.due_on
    from public.checklist_assignments a
    where a.worker_id = auth.uid()
      and not exists (
        select 1 from public.checklist_inspection_attempts t
        where t.assignment_id = a.id and t.attempt_no = 1
      )
    order by a.due_on, a.id;
end;
$$;

revoke all on function public.checklist_inspection_open(uuid)
  from public, anon, authenticated;
revoke all on function public.checklist_inspection_pending()
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_open(uuid) to authenticated;
grant execute on function public.checklist_inspection_pending() to authenticated;

commit;
