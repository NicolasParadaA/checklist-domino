begin;

-- An assignment pins one published version for one worker and a calendar date.
-- title, area and version are a snapshot of the pinned version and are written
-- only by public.checklist_assignment_create.
create table public.checklist_assignments (
  id uuid primary key default gen_random_uuid(),
  template_version_id uuid not null references public.checklist_template_versions (id),
  worker_id uuid not null references auth.users (id),
  due_on date not null,
  title text not null check (title ~ '[^[:space:]]'),
  area text not null check (area in ('premises', 'vehicles', 'prevention')),
  version integer not null check (version > 0),
  created_at timestamptz not null default now()
);

create index checklist_assignments_worker_id_idx on public.checklist_assignments (worker_id);

alter table public.checklist_assignments enable row level security;
revoke all on public.checklist_assignments from public, anon, authenticated;
grant select on public.checklist_assignments to authenticated;

-- A worker reads only their own rows and only while the profile still says worker.
create policy "Workers read their own assignments"
  on public.checklist_assignments for select to authenticated
  using (
    worker_id = (select auth.uid())
    and exists (
      select 1 from public.app_profiles p
      where p.user_id = (select auth.uid()) and p.role = 'worker'
    )
  );

create function public.checklist_assignment_create(
  p_version_id uuid,
  p_worker_id uuid,
  p_due_on date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  pinned public.checklist_template_versions;
  assignment_id uuid;
begin
  if not exists (select 1 from public.app_profiles p where p.user_id = auth.uid() and p.role = 'admin') then
    raise exception 'Only administrators can assign checklists.' using errcode = '42501';
  end if;

  if p_due_on is null or not isfinite(p_due_on) then
    raise exception 'A calendar due date is required.' using errcode = '22023';
  end if;

  select v.* into pinned from public.checklist_template_versions v
    where v.id = p_version_id and v.published_at is not null;
  if not found then
    raise exception 'Published checklist version not found.' using errcode = 'P0002';
  end if;

  if p_worker_id is null or not exists (
    select 1 from public.app_profiles p where p.user_id = p_worker_id and p.role = 'worker'
  ) then
    raise exception 'Worker not found.' using errcode = 'P0002';
  end if;

  insert into public.checklist_assignments (template_version_id, worker_id, due_on, title, area, version)
    values (pinned.id, p_worker_id, p_due_on, pinned.title, pinned.area, pinned.version)
    returning id into assignment_id;
  return assignment_id;
end;
$$;

-- Administrators need worker identities to pick a target; nobody else does.
create function public.checklist_assignment_workers()
returns table (id uuid, email text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.app_profiles p where p.user_id = auth.uid() and p.role = 'admin') then
    raise exception 'Only administrators can list workers.' using errcode = '42501';
  end if;
  return query
    select p.user_id, u.email::text
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.role = 'worker'
    order by u.email, p.user_id;
end;
$$;

revoke all on function public.checklist_assignment_create(uuid, uuid, date)
  from public, anon, authenticated;
revoke all on function public.checklist_assignment_workers() from public, anon, authenticated;
grant execute on function public.checklist_assignment_create(uuid, uuid, date) to authenticated;
grant execute on function public.checklist_assignment_workers() to authenticated;

commit;
