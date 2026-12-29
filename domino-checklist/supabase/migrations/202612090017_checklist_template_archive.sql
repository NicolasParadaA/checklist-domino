begin;

-- Archiving is a template-level availability flag. Versions, published
-- snapshots, assignments, inspections and history remain untouched.
alter table public.checklist_templates
  add column archived_at timestamptz;

-- Archive one same-scope published template. The template row is the single
-- serialization point with fresh assignment creation and draft maintenance;
-- repeating the call returns the exact original timestamp.
create function public.checklist_template_archive(p_template_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
  current_archived_at timestamptz;
  actor_scope text;
begin
  perform public.checklist_template_v2_admin_guard();
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid();

  select t.id, t.archived_at into target_id, current_archived_at
    from public.checklist_templates t
    where t.id = p_template_id and t.data_scope = actor_scope
    for update;
  if not found then
    raise exception 'Template not found.' using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.checklist_template_versions v
    where v.template_id = target_id and v.published_at is not null
  ) then
    raise exception 'Published checklist version not found.' using errcode = 'P0002';
  end if;

  if current_archived_at is null then
    update public.checklist_templates t
      set archived_at = clock_timestamp()
      where t.id = target_id
      returning t.archived_at into current_archived_at;
  end if;

  return jsonb_build_object('template_id', target_id, 'archived_at', current_archived_at);
end;
$$;

-- New explicit lifecycle read for DB-first rollout. The legacy v2 list keeps
-- its exact old row keys and response shape; this catalog adds the nullable
-- archived_at timestamp with identical guard, scope, row shape and ordering.
create function public.checklist_template_v2_lifecycle_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  payload jsonb;
  actor_scope text;
begin
  perform public.checklist_template_v2_admin_guard();
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid();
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
        then m.draft_revision else null end,
      'archived_at', t.archived_at
    ) order by v.version desc, v.title, v.id
  ), '[]'::jsonb)
  into payload
  from public.checklist_template_versions v
  join public.checklist_templates t
    on t.id = v.template_id and t.data_scope = actor_scope
  left join public.checklist_template_answer_models m
    on m.version_id = v.id and m.schema_version = 2;
  return payload;
end;
$$;

-- Administrators discover only published same-scope schema-2 versions whose
-- template is still open for fresh assignment.
create or replace function public.checklist_assignment_v2_published()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  payload jsonb;
  actor_scope text;
begin
  perform public.checklist_template_v2_admin_guard();
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid();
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
  join public.checklist_templates t
    on t.id = v.template_id and t.data_scope = actor_scope
  join public.checklist_template_answer_models m
    on m.version_id = v.id and m.schema_version = 2
  where v.published_at is not null
    and t.archived_at is null;
  return payload;
end;
$$;

-- Legacy v1 assignment creation: lock the same-scope template FOR SHARE before
-- the version, then pin only an unarchived same-scope published v1 version to a
-- same-scope worker and store the actor scope on the new assignment.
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
  actor_scope text;
  target_template_id uuid;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid() and p.role = 'admin';
  if actor_scope is null then
    raise exception 'Only administrators can assign checklists.' using errcode = '42501';
  end if;

  if p_due_on is null or not isfinite(p_due_on) then
    raise exception 'A calendar due date is required.' using errcode = '22023';
  end if;

  select v.template_id into target_template_id
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id and t.data_scope = actor_scope
    where v.id = p_version_id;
  if target_template_id is not null then
    perform 1
      from public.checklist_templates t
      where t.id = target_template_id and t.data_scope = actor_scope
      for share;
  end if;

  select v.* into pinned
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id
     and t.data_scope = actor_scope
     and t.archived_at is null
    where v.id = p_version_id and v.published_at is not null
    for share of v;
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
    select 1 from public.app_profiles p
    where p.user_id = p_worker_id
      and p.role = 'worker'
      and p.data_scope = actor_scope
  ) then
    raise exception 'Worker not found.' using errcode = 'P0002';
  end if;

  insert into public.checklist_assignments
    (template_version_id, worker_id, due_on, title, area, version, data_scope)
    values (pinned.id, p_worker_id, p_due_on, pinned.title, pinned.area, pinned.version, actor_scope)
    returning id into assignment_id;
  return assignment_id;
end;
$$;

-- Versioned assignment creation with actor-scoped idempotent receipts. The
-- original successful request still replays before fresh eligibility checks;
-- fresh creation locks the template FOR SHARE before version and model and
-- excludes every version whose template is archived.
create or replace function public.checklist_assignment_v2_create(
  p_version_id uuid,
  p_worker_id uuid,
  p_due_on date,
  p_creation_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  pinned public.checklist_template_versions;
  created_id uuid;
  current_actor uuid;
  request_payload jsonb;
  receipt_payload jsonb;
  receipt_assignment_id uuid;
  actor_scope text;
  target_template_id uuid;
begin
  perform public.checklist_template_v2_admin_guard();
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid();

  if p_creation_key is null then
    raise exception 'A creation key is required to assign a checklist.' using errcode = '22023';
  end if;

  if p_due_on is null or not isfinite(p_due_on) then
    raise exception 'A calendar due date is required.' using errcode = '22023';
  end if;

  current_actor := auth.uid();
  request_payload := jsonb_build_object(
    'version_id', p_version_id,
    'worker_id', p_worker_id,
    'due_on', p_due_on
  );

  insert into public.checklist_assignment_v2_create_receipts
    (actor_id, creation_key, request_payload)
  values (current_actor, p_creation_key, request_payload)
  on conflict (actor_id, creation_key) do nothing;

  select r.request_payload, r.assignment_id
    into receipt_payload, receipt_assignment_id
    from public.checklist_assignment_v2_create_receipts r
    where r.actor_id = current_actor and r.creation_key = p_creation_key
    for update;
  if not found then
    raise exception 'Assignment receipt could not be reserved.' using errcode = '40001';
  end if;
  if receipt_payload is distinct from request_payload then
    raise exception 'Creation key was already used with a different assignment request.'
      using errcode = '22023';
  end if;
  if receipt_assignment_id is not null then
    if not exists (
      select 1 from public.checklist_assignments a
      where a.id = receipt_assignment_id and a.data_scope = actor_scope
    ) then
      raise exception 'Creation key was already used with a different assignment request.'
        using errcode = '22023';
    end if;
    return receipt_assignment_id;
  end if;

  select v.template_id into target_template_id
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id and t.data_scope = actor_scope
    where v.id = p_version_id;
  if target_template_id is not null then
    perform 1
      from public.checklist_templates t
      where t.id = target_template_id and t.data_scope = actor_scope
      for share;
  end if;

  select v.* into pinned
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id
     and t.data_scope = actor_scope
     and t.archived_at is null
    join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where v.id = p_version_id and v.published_at is not null
    for share of v, m;
  if not found then
    if exists (
      select 1 from public.checklist_template_versions v
      join public.checklist_templates t
        on t.id = v.template_id and t.data_scope = actor_scope
      where v.id = p_version_id
    ) and not exists (
      select 1 from public.checklist_template_answer_models m
      join public.checklist_template_versions v on v.id = m.version_id
      join public.checklist_templates t
        on t.id = v.template_id and t.data_scope = actor_scope
      where m.version_id = p_version_id and m.schema_version = 2
    ) then
      raise exception 'Legacy checklist versions must use the legacy assignment API.'
        using errcode = '55000';
    end if;
    raise exception 'Published versioned checklist version not found.' using errcode = 'P0002';
  end if;

  if p_worker_id is null or not exists (
    select 1 from public.app_profiles p
    where p.user_id = p_worker_id
      and p.role = 'worker'
      and p.data_scope = actor_scope
  ) then
    raise exception 'Worker not found.' using errcode = 'P0002';
  end if;

  insert into public.checklist_assignments
    (template_version_id, worker_id, due_on, title, area, version, data_scope)
    values (pinned.id, p_worker_id, p_due_on, pinned.title, pinned.area, pinned.version, actor_scope)
    returning id into created_id;

  update public.checklist_assignment_v2_create_receipts r
    set assignment_id = created_id
    where r.actor_id = current_actor and r.creation_key = p_creation_key;

  return created_id;
end;
$$;

-- Preserve exact ACLs: no public or anonymous execution, authenticated callers
-- still reach only the existing guarded entry points.
revoke all on function public.checklist_template_archive(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_archive(uuid)
  to authenticated;
revoke all on function public.checklist_template_v2_lifecycle_list()
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_lifecycle_list()
  to authenticated;
revoke all on function public.checklist_assignment_v2_published()
  from public, anon, authenticated;
grant execute on function public.checklist_assignment_v2_published()
  to authenticated;
revoke all on function public.checklist_assignment_create(uuid, uuid, date)
  from public, anon, authenticated;
grant execute on function public.checklist_assignment_create(uuid, uuid, date)
  to authenticated;
revoke all on function public.checklist_assignment_v2_create(uuid, uuid, date, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_assignment_v2_create(uuid, uuid, date, uuid)
  to authenticated;

commit;
