begin;

-- Schema-aware version discovery for administrators. v1 rows remain visible
-- with answer_schema 1; sidecar-backed rows report schema 2 and expose the
-- opaque draft revision only while unpublished. Definitions stay in the
-- sidecar and are read separately by checklist_template_v2_read.
create function public.checklist_template_v2_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  payload jsonb;
begin
  perform public.checklist_template_v2_admin_guard();
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', v.id,
      'template_id', v.template_id,
      'version', v.version,
      'title', v.title,
      'area', v.area,
      'published_at', v.published_at,
      'answer_schema', case when m.version_id is null then 1 else 2 end,
      'draft_revision',
      case when m.version_id is not null and v.published_at is null
        then m.draft_revision else null end
    ) order by v.version desc, v.title, v.id
  ), '[]'::jsonb)
  into payload
  from public.checklist_template_versions v
  left join public.checklist_template_answer_models m
    on m.version_id = v.id and m.schema_version = 2;
  return payload;
end;
$$;

-- Publish one exact v2 draft with an optimistic revision token. Locks follow
-- template, version, sidecar order and a stale, repeated or already-published
-- request changes nothing. Legacy v1 rows never use this entry point.
create function public.checklist_template_v2_publish(
  p_template_id uuid,
  p_version_id uuid,
  p_expected_draft_revision uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  draft public.checklist_template_versions;
  model public.checklist_template_answer_models;
  published public.checklist_template_versions;
begin
  perform public.checklist_template_v2_admin_guard();

  if p_template_id is null or p_version_id is null or p_expected_draft_revision is null then
    raise exception 'A template, version and draft revision are required.' using errcode = '22023';
  end if;

  perform 1 from public.checklist_templates t where t.id = p_template_id for update;
  if not found then
    raise exception 'Template not found.' using errcode = 'P0002';
  end if;

  select v.* into draft from public.checklist_template_versions v
    where v.template_id = p_template_id and v.id = p_version_id
    for update;
  if not found then
    raise exception 'Expected draft version not found.' using errcode = 'P0002';
  end if;
  if draft.published_at is not null then
    raise exception 'Template version changed; reload it first.' using errcode = '40001';
  end if;

  select m.* into model from public.checklist_template_answer_models m
    where m.version_id = draft.id and m.schema_version = 2
    for update;
  if not found then
    raise exception 'Versioned checklist drafts must use the versioned publish API.'
      using errcode = '55000';
  end if;
  if model.draft_revision is distinct from p_expected_draft_revision then
    raise exception 'Draft revision changed; reload it first.' using errcode = '40001';
  end if;

  perform public.checklist_template_answer_model_validate(model.definition);
  if jsonb_array_length(model.definition -> 'questions') = 0 then
    raise exception 'At least one question is required to publish.' using errcode = '22023';
  end if;

  update public.checklist_template_versions v
    set published_at = clock_timestamp()
    where v.id = draft.id
    returning v.* into published;

  return to_jsonb(published) || jsonb_build_object(
    'answer_schema', 2,
    'answer_model', model.definition,
    'draft_revision', null::uuid
  );
end;
$$;

-- Administrators can only assign published schema-2 versions. Drafts and v1
-- versions are absent from this discovery result.
create function public.checklist_assignment_v2_published()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  payload jsonb;
begin
  perform public.checklist_template_v2_admin_guard();
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', v.id,
      'template_id', v.template_id,
      'version', v.version,
      'title', v.title,
      'area', v.area,
      'published_at', v.published_at,
      'answer_schema', 2
    ) order by v.title, v.version desc, v.id
  ), '[]'::jsonb)
  into payload
  from public.checklist_template_versions v
  join public.checklist_template_answer_models m
    on m.version_id = v.id and m.schema_version = 2
  where v.published_at is not null;
  return payload;
end;
$$;

-- Pin one exact published schema-2 version for one worker. The snapshot fields
-- match legacy assignments; drafts, v1 rows and missing versions are refused.
create function public.checklist_assignment_v2_create(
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
  perform public.checklist_template_v2_admin_guard();

  if p_due_on is null or not isfinite(p_due_on) then
    raise exception 'A calendar due date is required.' using errcode = '22023';
  end if;

  select v.* into pinned
    from public.checklist_template_versions v
    join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where v.id = p_version_id and v.published_at is not null
    for share of v, m;
  if not found then
    if exists (
      select 1 from public.checklist_template_versions v
      where v.id = p_version_id
    ) and not exists (
      select 1 from public.checklist_template_answer_models m
      where m.version_id = p_version_id and m.schema_version = 2
    ) then
      raise exception 'Versioned checklist versions must use the versioned assignment API.'
        using errcode = '55000';
    end if;
    raise exception 'Published versioned checklist version not found.' using errcode = 'P0002';
  end if;

  if p_worker_id is null or not exists (
    select 1 from public.app_profiles p where p.user_id = p_worker_id and p.role = 'worker'
  ) then
    raise exception 'Worker not found.' using errcode = 'P0002';
  end if;

  insert into public.checklist_assignments
    (template_version_id, worker_id, due_on, title, area, version)
  values (pinned.id, p_worker_id, p_due_on, pinned.title, pinned.area, pinned.version)
  returning id into assignment_id;
  return assignment_id;
end;
$$;

-- Legacy assignment keeps its signature, grants, error ordering and v1 shape.
-- A published sidecar-backed v2 version is refused instead of being pinned by
-- a client that does not understand versioned responses.
create or replace function public.checklist_assignment_create(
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
  if exists (
    select 1 from public.checklist_template_answer_models m
    where m.version_id = pinned.id and m.schema_version = 2
  ) then
    raise exception 'Versioned checklist versions must use the versioned assignment API.'
      using errcode = '55000';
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

revoke all on function public.checklist_template_v2_list()
  from public, anon, authenticated;
revoke all on function public.checklist_template_v2_publish(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.checklist_assignment_v2_published()
  from public, anon, authenticated;
revoke all on function public.checklist_assignment_v2_create(uuid, uuid, date)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_list() to authenticated;
grant execute on function public.checklist_template_v2_publish(uuid, uuid, uuid) to authenticated;
grant execute on function public.checklist_assignment_v2_published() to authenticated;
grant execute on function public.checklist_assignment_v2_create(uuid, uuid, date) to authenticated;
-- Existing legacy grant is preserved by CREATE OR REPLACE; assert no widening here.
revoke all on function public.checklist_assignment_create(uuid, uuid, date)
  from public, anon, authenticated;
grant execute on function public.checklist_assignment_create(uuid, uuid, date)
  to authenticated;

commit;
