begin;

-- Dual-lane worker reads: v1 assignments keep the legacy document shape plus
-- answer_schema=1, v2 assignments expose pinned effective display questions,
-- nullable attempt metadata and only stored answers/audit after submission.
-- One SELECT reads live eligibility and the owned document in one snapshot.
create function public.checklist_inspection_v2_open(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  eligible boolean;
  assignment_id uuid;
  title text;
  area text;
  assignment_version integer;
  due_on date;
  template_version_id uuid;
  pinned_id uuid;
  pinned_items jsonb;
  pinned_published_at timestamptz;
  model_version_id uuid;
  model_definition jsonb;
  attempt_id uuid;
  submitted_at timestamptz;
  attempt_answers jsonb;
  attempt_audit jsonb;
  attempt_schema smallint;
  schema_lane smallint;
  questions jsonb;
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
      a.id, a.title, a.area, a.version, a.due_on, a.template_version_id,
      v.id, v.items, v.published_at,
      m.version_id, m.definition,
      t.id, t.submitted_at, t.answers, t.audit_result, t.answer_schema
    into
      eligible, assignment_id, title, area, assignment_version, due_on, template_version_id,
      pinned_id, pinned_items, pinned_published_at,
      model_version_id, model_definition,
      attempt_id, submitted_at, attempt_answers, attempt_audit, attempt_schema
  from (select 1) as anchor
  left join public.checklist_assignments a
    on a.id = p_assignment_id and a.worker_id = auth.uid()
  left join public.checklist_template_versions v on v.id = a.template_version_id
  left join public.checklist_template_answer_models m
    on m.version_id = v.id and m.schema_version = 2
  left join public.checklist_inspection_attempts t
    on t.assignment_id = a.id and t.attempt_no = 1;

  if not eligible then
    raise exception 'Only workers can open an inspection.' using errcode = '42501';
  end if;
  -- Filtering by owner keeps another worker's assignment indistinguishable
  -- from one that does not exist.
  if assignment_id is null or pinned_id is null
    or (model_version_id is not null and pinned_published_at is null) then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;

  schema_lane := case when model_version_id is not null then 2::smallint else 1::smallint end;
  -- A stored first attempt from a different lane fails closed instead of
  -- being reported as unsent or reinterpreted under the pinned model.
  if attempt_id is not null and attempt_schema is distinct from schema_lane then
    raise exception 'Stored inspection attempt does not match this checklist answer schema.'
      using errcode = '55000';
  end if;

  opened := jsonb_build_object(
    'id', assignment_id,
    'title', title,
    'area', area,
    'version', assignment_version,
    'due_on', due_on,
    'template_version_id', template_version_id,
    'attempt_id', attempt_id,
    'submitted_at', submitted_at,
    'answer_schema', schema_lane
  );

  if schema_lane = 1 then
    return opened || jsonb_build_object('items', pinned_items);
  end if;

  -- Project only display fields in question and option order. Weights, credit
  -- and threshold stay server-side until the stored submission is returned.
  select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', (question.value ->> 'id')::uuid,
        'prompt', question.value ->> 'prompt',
        'options', (
          select jsonb_agg(
              jsonb_build_object(
                'id', (option_value.value ->> 'id')::uuid,
                'label', option_value.value ->> 'label',
                'outcome', option_value.value ->> 'outcome'
              ) order by option_value.ordinality
            )
          from jsonb_array_elements(
            coalesce(question.value -> 'options', model_definition -> 'default_options')
          ) with ordinality as option_value(value, ordinality)
        )
      ) order by question.ordinality
    ), '[]'::jsonb)
    into questions
  from jsonb_array_elements(model_definition -> 'questions') with ordinality
    as question(value, ordinality);

  return opened || jsonb_build_object(
    'questions', questions,
    'answers', attempt_answers,
    'audit_result', attempt_audit
  );
end;
$$;

-- The dual inbox lists this worker's unsent v1 and v2 assignments ordered by due
-- date then id. The lane comes only from the assignment's pinned version.
create function public.checklist_inspection_v2_pending()
returns table (
  id uuid,
  title text,
  area text,
  version integer,
  due_on date,
  answer_schema smallint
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
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
  ) then
    raise exception 'Only workers can read their pending checklists.' using errcode = '42501';
  end if;

  return query
    select a.id, a.title, a.area, a.version, a.due_on,
      case when m.version_id is not null then 2::smallint else 1::smallint end
    from public.checklist_assignments a
    join public.checklist_template_versions v on v.id = a.template_version_id
    left join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where a.worker_id = auth.uid()
      and (m.version_id is null or v.published_at is not null)
      and not exists (
        select 1 from public.checklist_inspection_attempts t
        where t.assignment_id = a.id and t.attempt_no = 1
      )
    order by a.due_on, a.id;
end;
$$;

-- Preserve the legacy v1 open signature, OID, grants, status, order, error
-- semantics and wire shape; only a sidecar v2 assignment is refused after
-- live auth and ownership checks.
create or replace function public.checklist_inspection_open(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  eligible boolean;
  opened jsonb;
  has_v2_sidecar boolean;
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
      ),
      (
        select exists (
          select 1 from public.checklist_template_answer_models m
          where m.version_id = v.id and m.schema_version = 2
        )
        from public.checklist_assignments a
        join public.checklist_template_versions v on v.id = a.template_version_id
        where a.id = p_assignment_id and a.worker_id = auth.uid()
      )
    into eligible, opened, has_v2_sidecar;

  if not eligible then
    raise exception 'Only workers can open an inspection.' using errcode = '42501';
  end if;
  -- Filtering by owner keeps another worker's assignment indistinguishable
  -- from one that does not exist.
  if opened is null then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;
  if has_v2_sidecar then
    raise exception 'This assignment cannot use this inspection read API.'
      using errcode = '55000';
  end if;
  return opened;
end;
$$;

-- Preserve the legacy v1 pending signature, OID, grants, order, error semantics
-- and wire shape; only sidecar v2 assignments are hidden from the legacy inbox.
create or replace function public.checklist_inspection_pending()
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
      and not exists (
        select 1 from public.checklist_template_answer_models m
        where m.version_id = a.template_version_id and m.schema_version = 2
      )
    order by a.due_on, a.id;
end;
$$;

revoke all on function public.checklist_inspection_v2_open(uuid)
  from public, anon, authenticated;
revoke all on function public.checklist_inspection_v2_pending()
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_v2_open(uuid) to authenticated;
grant execute on function public.checklist_inspection_v2_pending() to authenticated;

commit;
