begin;

-- Additive lane marker and audit snapshot on the existing private attempts
-- table. Existing v1 rows take the logical default 1 with a SQL null audit;
-- v2 rows store an evaluated object or SQL null (never a JSON null value).
alter table public.checklist_inspection_attempts
  add column answer_schema smallint not null default 1
    constraint checklist_inspection_attempts_answer_schema_check
      check (answer_schema in (1, 2)),
  add column audit_result jsonb,
  add constraint checklist_inspection_attempts_answer_audit_check check (
    (answer_schema = 1 and audit_result is null)
    or (answer_schema = 2
      and (audit_result is null or jsonb_typeof(audit_result) = 'object'))
  );

-- Versioned v2 first submission. It locks the owned assignment, resolves only
-- the exact published pinned v2 sidecar, evaluates answers through the private
-- 008 function and stores one authoritative snapshot. Repeats return the same
-- conflict as v1 under the assignment lock, backed by the existing uniqueness.
create function public.checklist_inspection_v2_submit(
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
  pinned_id uuid;
  answer_definition jsonb;
  evaluation jsonb;
  stored_audit jsonb;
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
  -- from one that does not exist; the lock serializes first submissions.
  select a.* into assignment
    from public.checklist_assignments a
    where a.id = p_assignment_id and a.worker_id = auth.uid()
    for update;
  if not found then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;

  -- Only the exact published version pinned by this assignment with a v2
  -- sidecar is eligible; wrong lanes get one generic rejection.
  select v.id, m.definition into pinned_id, answer_definition
    from public.checklist_template_versions v
    join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where v.id = assignment.template_version_id
      and v.published_at is not null;
  if pinned_id is null then
    raise exception 'This assignment cannot use this inspection submission API.'
      using errcode = '55000';
  end if;

  if exists (
    select 1 from public.checklist_inspection_attempts t
    where t.assignment_id = assignment.id
  ) then
    raise exception 'This checklist was already sent.' using errcode = '23505';
  end if;

  evaluation := public.checklist_inspection_v2_evaluate(answer_definition, p_answers);
  if jsonb_typeof(evaluation -> 'audit') = 'null' then
    stored_audit := null;
  else
    stored_audit := evaluation -> 'audit';
  end if;

  insert into public.checklist_inspection_attempts
    (assignment_id, attempt_no, template_version_id, worker_id, answers,
     status, submitted_at, answer_schema, audit_result)
    values
      (assignment.id, 1, pinned_id, assignment.worker_id,
       evaluation -> 'answers', 'submitted', clock_timestamp(), 2, stored_audit)
    returning id into attempt_id;
  return attempt_id;
end;
$$;

revoke all on function public.checklist_inspection_v2_submit(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_v2_submit(uuid, jsonb)
  to authenticated;

-- Preserve the legacy v1 signature, OID, grants, checks, validation, return
-- shape and behavior; only an owned v2 sidecar assignment is refused with a
-- generic 55000 after role, ownership and pinned-version checks.
create or replace function public.checklist_inspection_submit(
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

  if exists (
    select 1 from public.checklist_template_answer_models m
    where m.version_id = pinned.id and m.schema_version = 2
  ) then
    raise exception 'This assignment cannot use this inspection submission API.'
      using errcode = '55000';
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

commit;
