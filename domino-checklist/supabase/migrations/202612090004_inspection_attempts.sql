begin;

-- One submitted inspection attempt lists the positional answers for the exact
-- published version pinned by the assignment. Rows are written only by
-- public.checklist_inspection_submit and are never readable in T1.
create table public.checklist_inspection_attempts (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.checklist_assignments (id),
  attempt_no integer not null check (attempt_no > 0),
  template_version_id uuid not null references public.checklist_template_versions (id),
  worker_id uuid not null references auth.users (id),
  answers jsonb not null check (jsonb_typeof(answers) = 'array'),
  status text not null default 'submitted' check (status = 'submitted'),
  submitted_at timestamptz not null default now(),
  unique (assignment_id, attempt_no)
);

create index checklist_inspection_attempts_worker_id_idx
  on public.checklist_inspection_attempts (worker_id);

alter table public.checklist_inspection_attempts enable row level security;
revoke all on public.checklist_inspection_attempts from public, anon, authenticated;

-- A worker sends the first attempt for an assignment addressed to them and
-- still holds the worker role. The answers array follows the frozen published
-- item order, one entry per item, with a conforme/no_conforme result and an
-- optional observation that a no_conforme item must provide.
create function public.checklist_inspection_submit(
  p_assignment_id uuid,
  p_answers jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  assignment public.checklist_assignments;
  pinned public.checklist_template_versions;
  normalized jsonb;
  attempt_id uuid;
begin
  if not exists (
    select 1 from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
  ) then
    raise exception 'Only workers can send an inspection.' using errcode = '42501';
  end if;

  -- Filtering by owner keeps another worker's assignment indistinguishable
  -- from one that does not exist.
  select a.* into assignment from public.checklist_assignments a
    where a.id = p_assignment_id and a.worker_id = auth.uid();
  if not found then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;

  select v.* into pinned from public.checklist_template_versions v
    where v.id = assignment.template_version_id;
  if not found then
    raise exception 'Published checklist version not found.' using errcode = 'P0002';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) is distinct from 'array' then
    raise exception 'Answers must be an array with one entry per item.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_answers) is distinct from jsonb_array_length(pinned.items) then
    raise exception 'Every checklist item must be answered.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_answers) as answer(value)
    where jsonb_typeof(answer.value) is distinct from 'object'
      or jsonb_typeof(answer.value -> 'result') is distinct from 'string'
      or (answer.value ->> 'result') not in ('conforme', 'no_conforme')
  ) then
    raise exception 'Each answer must state conforme or no_conforme.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_answers) as answer(value)
    where jsonb_typeof(answer.value -> 'observation') not in ('string', 'null')
  ) then
    raise exception 'An observation must be text.' using errcode = '22023';
  end if;
  -- Check Unicode whitespace too, independently of the database locale.
  if exists (
    select 1 from jsonb_array_elements(p_answers) as answer(value)
    where (answer.value ->> 'result') = 'no_conforme'
      and translate(
        coalesce(answer.value ->> 'observation', ''),
        U&'\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A'
          || U&'\2028\2029\202F\205F\3000\FEFF',
        ''
      ) !~ '[^[:space:]]'
  ) then
    raise exception 'A non-conforming item requires an observation.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.checklist_inspection_attempts t
    where t.assignment_id = assignment.id
  ) then
    raise exception 'This checklist was already sent.' using errcode = '23505';
  end if;

  select jsonb_agg(jsonb_build_object(
      'result', answer.value ->> 'result',
      'observation', case when jsonb_typeof(answer.value -> 'observation') = 'string'
        then nullif(btrim(answer.value ->> 'observation'), '') else null end
    ) order by answer.item_no)
    into normalized
  from jsonb_array_elements(p_answers) with ordinality as answer(value, item_no);

  insert into public.checklist_inspection_attempts
    (assignment_id, attempt_no, template_version_id, worker_id, answers, status, submitted_at)
    values (assignment.id, 1, pinned.id, assignment.worker_id, normalized, 'submitted', clock_timestamp())
    returning id into attempt_id;
  return attempt_id;
end;
$$;

revoke all on function public.checklist_inspection_submit(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_submit(uuid, jsonb) to authenticated;

commit;
