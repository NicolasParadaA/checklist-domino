begin;

-- Every account, template and assignment belongs to exactly one data scope.
-- Existing rows are real data; demo rows are marked explicitly on the host.
alter table public.app_profiles
  add column data_scope text not null default 'real'
    constraint app_profiles_data_scope_check check (data_scope in ('real', 'demo'));
alter table public.checklist_templates
  add column data_scope text not null default 'real'
    constraint checklist_templates_data_scope_check check (data_scope in ('real', 'demo'));
alter table public.checklist_assignments
  add column data_scope text not null default 'real'
    constraint checklist_assignments_data_scope_check check (data_scope in ('real', 'demo'));

-- Private boolean helper lets the version RLS policy compare the caller scope
-- with the template scope without granting direct read access to templates.
create function public.checklist_template_version_scope_allows(p_template_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_profiles p
    join public.checklist_templates t
      on t.id = p_template_id and t.data_scope = p.data_scope
    where p.user_id = auth.uid() and p.role = 'admin'
  );
$$;
revoke all on function public.checklist_template_version_scope_allows(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_version_scope_allows(uuid)
  to authenticated;

-- Administrators read only template versions belonging to their profile scope.
drop policy "Administrators read template versions" on public.checklist_template_versions;
create policy "Administrators read template versions"
  on public.checklist_template_versions for select to authenticated
  using (public.checklist_template_version_scope_allows(template_id));

-- Private boolean helper lets assignment RLS verify ownership, worker profile
-- scope and the pinned template scope through one assignment id only. Other
-- ids (missing, foreign or cross-scope) all return false without raising.
create function public.checklist_assignment_scope_allows(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.checklist_assignments a
    join public.app_profiles p
      on p.user_id = a.worker_id
     and p.user_id = auth.uid()
     and p.role = 'worker'
     and p.data_scope = a.data_scope
    join public.checklist_template_versions v
      on v.id = a.template_version_id
    join public.checklist_templates t
      on t.id = v.template_id
     and t.data_scope = a.data_scope
    where a.id = p_assignment_id
      and a.worker_id = auth.uid()
  );
$$;
revoke all on function public.checklist_assignment_scope_allows(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_assignment_scope_allows(uuid)
  to authenticated;

-- A worker reads only their own assignments while profile, role, assignment
-- scope and pinned template scope all match.
drop policy "Workers read their own assignments" on public.checklist_assignments;
create policy "Workers read their own assignments"
  on public.checklist_assignments for select to authenticated
  using (public.checklist_assignment_scope_allows(id));

-- Legacy v1 template draft save: derive scope from the caller profile, create
-- new templates in that scope and keep other-scope templates invisible.
create or replace function public.checklist_template_save_draft(
  p_template_id uuid,
  p_expected_version_id uuid,
  p_title text,
  p_area text,
  p_items jsonb
)
returns public.checklist_template_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  template uuid := p_template_id;
  current_version public.checklist_template_versions;
  saved public.checklist_template_versions;
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid() and p.role = 'admin';
  if actor_scope is null then
    raise exception 'Only administrators can edit checklist templates.' using errcode = '42501';
  end if;

  if p_title is null or p_title !~ '[^[:space:]]'
    or p_area is null or p_area not in ('premises', 'vehicles', 'prevention') then
    raise exception 'A title and a valid area are required.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Items must be an ordered array of nonblank strings.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as item(value)
    where jsonb_typeof(item.value) <> 'string' or (item.value #>> '{}') !~ '[^[:space:]]'
  ) then
    raise exception 'Items must be an ordered array of nonblank strings.' using errcode = '22023';
  end if;

  if template is null then
    if p_expected_version_id is not null then
      raise exception 'A new template cannot name a prior version.' using errcode = '22023';
    end if;
    insert into public.checklist_templates (data_scope)
      values (actor_scope)
      returning id into template;
  else
    perform 1 from public.checklist_templates t
      where t.id = template and t.data_scope = actor_scope
      for update;
    if not found then
      raise exception 'Template not found.' using errcode = 'P0002';
    end if;
    select v.* into current_version from public.checklist_template_versions v
      where v.template_id = template order by v.version desc limit 1;
    if not found or current_version.id is distinct from p_expected_version_id then
      raise exception 'Template version changed; reload it first.' using errcode = '40001';
    end if;
    if exists (
      select 1 from public.checklist_template_answer_models m
      where m.version_id = current_version.id and m.schema_version = 2
    ) then
      raise exception 'Versioned checklist templates must use the versioned save API.'
        using errcode = '55000';
    end if;
  end if;

  if current_version.id is not null and current_version.published_at is null then
    update public.checklist_template_versions v
      set title = p_title, area = p_area, items = p_items
      where v.id = current_version.id returning v.* into saved;
  else
    insert into public.checklist_template_versions (template_id, version, title, area, items)
      values (template, coalesce(current_version.version, 0) + 1, p_title, p_area, p_items)
      returning * into saved;
  end if;
  return saved;
end;
$$;

-- Legacy v1 template publish: only same-scope templates are locked or changed.
create or replace function public.checklist_template_publish(p_template_id uuid, p_version_id uuid)
returns public.checklist_template_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  draft public.checklist_template_versions;
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid() and p.role = 'admin';
  if actor_scope is null then
    raise exception 'Only administrators can publish checklist templates.' using errcode = '42501';
  end if;

  perform 1 from public.checklist_templates t
    where t.id = p_template_id and t.data_scope = actor_scope
    for update;
  if not found then
    raise exception 'Template not found.' using errcode = 'P0002';
  end if;
  select v.* into draft from public.checklist_template_versions v
    where v.template_id = p_template_id and v.id = p_version_id and v.published_at is null;
  if not found then
    raise exception 'Expected draft version not found.' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.checklist_template_answer_models m
    where m.version_id = draft.id and m.schema_version = 2
  ) then
    raise exception 'Versioned checklist drafts must use the versioned publish API.'
      using errcode = '55000';
  end if;
  if jsonb_array_length(draft.items) = 0 then
    raise exception 'At least one item is required to publish.' using errcode = '22023';
  end if;
  update public.checklist_template_versions v
    set published_at = clock_timestamp() where v.id = draft.id returning v.* into draft;
  return draft;
end;
$$;

-- Versioned template reads return null for missing or other-scope versions.
create or replace function public.checklist_template_v2_read(p_version_id uuid)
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

  select to_jsonb(v) || jsonb_build_object(
      'answer_schema', 2,
      'answer_model', m.definition,
      'draft_revision',
      case when v.published_at is null then m.draft_revision else null::uuid end
    )
    into payload
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id and t.data_scope = actor_scope
    join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where v.id = p_version_id;
  return payload;
end;
$$;

-- Versioned draft save with draft revision and idempotent creation. The actor
-- scope comes only from the profile; new templates store it and existing
-- other-scope templates behave as missing. Replayed receipts are still
-- accepted only while their stored result belongs to the current scope.
create or replace function public.checklist_template_v2_save_draft(
  p_template_id uuid,
  p_expected_version_id uuid,
  p_title text,
  p_area text,
  p_definition jsonb,
  p_expected_draft_revision uuid,
  p_creation_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  template uuid := p_template_id;
  current_version public.checklist_template_versions;
  current_model public.checklist_template_answer_models;
  saved public.checklist_template_versions;
  saved_model public.checklist_template_answer_models;
  assembled_items jsonb;
  current_revision uuid;
  current_actor uuid;
  request_payload jsonb;
  receipt_payload jsonb;
  receipt_response jsonb;
  result_payload jsonb;
  actor_scope text;
begin
  perform public.checklist_template_v2_admin_guard();
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid();

  if p_title is null or p_title !~ '[^[:space:]]'
    or p_area is null or p_area not in ('premises', 'vehicles', 'prevention') then
    raise exception 'A title and a valid area are required.' using errcode = '22023';
  end if;
  perform public.checklist_template_answer_model_validate(p_definition);
  select coalesce(jsonb_agg(q.value ->> 'prompt' order by q.ordinality), '[]'::jsonb)
    into assembled_items
    from jsonb_array_elements(p_definition -> 'questions') with ordinality as q(value, ordinality);

  if template is null then
    if p_expected_version_id is not null or p_expected_draft_revision is not null then
      raise exception 'A new template cannot name a prior version or draft revision.'
        using errcode = '22023';
    end if;
    if p_creation_key is null then
      raise exception 'A creation key is required to create a new template.'
        using errcode = '22023';
    end if;
    current_actor := auth.uid();
    request_payload := jsonb_build_object(
      'title', p_title, 'area', p_area, 'definition', p_definition
    );

    insert into public.checklist_template_v2_create_receipts
      (actor_id, creation_key, request_payload)
    values (current_actor, p_creation_key, request_payload)
    on conflict (actor_id, creation_key) do nothing;

    select r.request_payload, r.response_payload
      into receipt_payload, receipt_response
      from public.checklist_template_v2_create_receipts r
      where r.actor_id = current_actor and r.creation_key = p_creation_key
      for update;
    if not found then
      raise exception 'Creation receipt could not be reserved.' using errcode = '40001';
    end if;
    if receipt_payload is distinct from request_payload then
      raise exception 'Creation key was already used with a different request.'
        using errcode = '22023';
    end if;
    if receipt_response is not null then
      if not exists (
        select 1 from public.checklist_templates t
        where t.id = (receipt_response ->> 'template_id')::uuid
          and t.data_scope = actor_scope
      ) then
        raise exception 'Creation key was already used with a different request.'
          using errcode = '22023';
      end if;
      return receipt_response;
    end if;

    insert into public.checklist_templates (data_scope)
      values (actor_scope)
      returning id into template;
  else
    if p_creation_key is not null then
      raise exception 'A creation key is only allowed for a new template.'
        using errcode = '22023';
    end if;
    perform 1 from public.checklist_templates t
      where t.id = template and t.data_scope = actor_scope
      for update;
    if not found then
      raise exception 'Template not found.' using errcode = 'P0002';
    end if;
    select v.* into current_version from public.checklist_template_versions v
      where v.template_id = template order by v.version desc limit 1 for update;
    if not found or current_version.id is distinct from p_expected_version_id then
      raise exception 'Template version changed; reload it first.' using errcode = '40001';
    end if;

    -- Only an existing v2 draft has a revision token. Bootstrapping a v1
    -- draft or cloning a published version requires a null token and starts
    -- a fresh generation.
    if current_version.published_at is null then
      select m.* into current_model
        from public.checklist_template_answer_models m
        where m.version_id = current_version.id and m.schema_version = 2
        for update;
      if found then
        current_revision := current_model.draft_revision;
      end if;
    end if;
    if current_revision is distinct from p_expected_draft_revision then
      raise exception 'Draft revision changed; reload it first.' using errcode = '40001';
    end if;
  end if;

  if current_version.id is not null and current_version.published_at is null then
    update public.checklist_template_versions v
      set title = p_title, area = p_area, items = assembled_items
      where v.id = current_version.id returning v.* into saved;
  else
    insert into public.checklist_template_versions (template_id, version, title, area, items)
      values (template, coalesce(current_version.version, 0) + 1, p_title, p_area, assembled_items)
      returning * into saved;
  end if;

  -- The version row is locked by the update/insert above before the sidecar
  -- trigger re-checks and locks its parent version for this write. The sidecar
  -- revision trigger rotates draft_revision on every insert or update.
  insert into public.checklist_template_answer_models (version_id, schema_version, definition)
    values (saved.id, 2, p_definition)
    on conflict (version_id) do update
      set definition = excluded.definition
    returning * into saved_model;

  result_payload := to_jsonb(saved) || jsonb_build_object(
    'answer_schema', saved_model.schema_version,
    'answer_model', saved_model.definition,
    'draft_revision', saved_model.draft_revision
  );

  if p_template_id is null then
    update public.checklist_template_v2_create_receipts r
      set response_payload = result_payload
      where r.actor_id = current_actor and r.creation_key = p_creation_key;
  end if;

  return result_payload;
end;
$$;

-- Schema-aware version discovery for administrators, limited to same scope.
create or replace function public.checklist_template_v2_list()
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
        then m.draft_revision else null end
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

-- Publish one exact same-scope v2 draft; other-scope templates are missing.
create or replace function public.checklist_template_v2_publish(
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
  actor_scope text;
begin
  perform public.checklist_template_v2_admin_guard();
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid();

  if p_template_id is null or p_version_id is null or p_expected_draft_revision is null then
    raise exception 'A template, version and draft revision are required.' using errcode = '22023';
  end if;

  perform 1 from public.checklist_templates t
    where t.id = p_template_id and t.data_scope = actor_scope
    for update;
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
    raise exception 'Legacy checklist drafts must use the legacy publish API.'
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

-- Administrators discover only published same-scope schema-2 versions.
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
  where v.published_at is not null;
  return payload;
end;
$$;

-- Legacy v1 assignment creation: pin only a same-scope published v1 version to
-- a same-scope worker and store the actor scope on the new assignment.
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

  select v.* into pinned
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id and t.data_scope = actor_scope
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

-- Versioned assignment creation with actor-scoped idempotent receipts. Only
-- published schema-2 versions and workers from the actor scope are eligible.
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

  select v.* into pinned
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id and t.data_scope = actor_scope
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

-- Worker directory returns only same-scope workers for an administrator.
create or replace function public.checklist_assignment_workers()
returns table (id uuid, email text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid() and p.role = 'admin';
  if actor_scope is null then
    raise exception 'Only administrators can list workers.' using errcode = '42501';
  end if;
  return query
    select p.user_id, u.email::text
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.role = 'worker' and p.data_scope = actor_scope
    order by u.email, p.user_id;
end;
$$;

-- Legacy v1 fixed-answer submission: the owned assignment and its pinned
-- template must both belong to the worker profile scope.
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
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp());
  if actor_scope is null then
    raise exception 'Only workers can send an inspection.' using errcode = '42501';
  end if;

  -- Filtering by owner and scope keeps other assignments indistinguishable
  -- from ones that do not exist.
  select a.* into assignment from public.checklist_assignments a
    where a.id = p_assignment_id
      and a.worker_id = auth.uid()
      and a.data_scope = actor_scope;
  if not found then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;

  select v.* into pinned
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id and t.data_scope = actor_scope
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

-- Versioned v2 first submission: lock only an owned same-scope assignment and
-- resolve only its same-scope published pinned v2 template sidecar.
create or replace function public.checklist_inspection_v2_submit(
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
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp());
  if actor_scope is null then
    raise exception 'Only workers can send an inspection.' using errcode = '42501';
  end if;

  -- Filtering by owner keeps another worker's assignment indistinguishable
  -- from one that does not exist; the lock serializes first submissions.
  select a.* into assignment
    from public.checklist_assignments a
    where a.id = p_assignment_id and a.worker_id = auth.uid()
    for update;
  if not found or assignment.data_scope is distinct from actor_scope then
    raise exception 'Assignment not found.' using errcode = 'P0002';
  end if;

  -- Only the exact published same-scope pinned version with a v2 sidecar is
  -- eligible; wrong lanes or scopes get one generic rejection.
  select v.id, m.definition into pinned_id, answer_definition
    from public.checklist_template_versions v
    join public.checklist_templates t
      on t.id = v.template_id and t.data_scope = actor_scope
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

-- Dual-lane worker open: eligibility, ownership, assignment scope and template
-- scope are all checked in one snapshot. Other-scope assignments look missing.
create or replace function public.checklist_inspection_v2_open(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_scope text;
  assignment_id uuid;
  title text;
  area text;
  assignment_version integer;
  due_on date;
  template_version_id uuid;
  pinned_id uuid;
  pinned_items jsonb;
  pinned_published_at timestamptz;
  pinned_scope text;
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
      actor.scope,
      a.id, a.title, a.area, a.version, a.due_on, a.template_version_id,
      v.id, v.items, v.published_at,
      tpl.data_scope,
      m.version_id, m.definition,
      t.id, t.submitted_at, t.answers, t.audit_result, t.answer_schema
    into
      actor_scope, assignment_id, title, area, assignment_version, due_on, template_version_id,
      pinned_id, pinned_items, pinned_published_at,
      pinned_scope,
      model_version_id, model_definition,
      attempt_id, submitted_at, attempt_answers, attempt_audit, attempt_schema
  from (select 1) as anchor
  left join (
    select p.data_scope as scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
  ) as actor on true
  left join public.checklist_assignments a
    on a.id = p_assignment_id
   and a.worker_id = auth.uid()
   and a.data_scope = actor.scope
  left join public.checklist_template_versions v on v.id = a.template_version_id
  left join public.checklist_templates tpl on tpl.id = v.template_id
  left join public.checklist_template_answer_models m
    on m.version_id = v.id and m.schema_version = 2
  left join public.checklist_inspection_attempts t
    on t.assignment_id = a.id and t.attempt_no = 1;

  if actor_scope is null then
    raise exception 'Only workers can open an inspection.' using errcode = '42501';
  end if;
  -- Filtering by owner and scope keeps other assignments indistinguishable
  -- from ones that do not exist.
  if assignment_id is null or pinned_id is null or pinned_scope is distinct from actor_scope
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

-- Dual-lane inbox limited to this worker's same-scope assignments.
create or replace function public.checklist_inspection_v2_pending()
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
declare
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp());
  if actor_scope is null then
    raise exception 'Only workers can read their pending checklists.' using errcode = '42501';
  end if;

  return query
    select a.id, a.title, a.area, a.version, a.due_on,
      case when m.version_id is not null then 2::smallint else 1::smallint end
    from public.checklist_assignments a
    join public.checklist_template_versions v on v.id = a.template_version_id
    join public.checklist_templates tpl
      on tpl.id = v.template_id and tpl.data_scope = actor_scope
    left join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where a.worker_id = auth.uid()
      and a.data_scope = actor_scope
      and (m.version_id is null or v.published_at is not null)
      and not exists (
        select 1 from public.checklist_inspection_attempts t
        where t.assignment_id = a.id and t.attempt_no = 1
      )
    order by a.due_on, a.id;
end;
$$;

-- Legacy v1 open preserves its signature, grants, status, order, error
-- semantics and wire shape, adding same-scope ownership checks.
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
      actor.scope is not null,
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
        join public.checklist_templates tpl
          on tpl.id = v.template_id and tpl.data_scope = actor.scope
        left join public.checklist_inspection_attempts t
          on t.assignment_id = a.id and t.attempt_no = 1
        where a.id = p_assignment_id
          and a.worker_id = auth.uid()
          and a.data_scope = actor.scope
      ),
      (
        select exists (
          select 1 from public.checklist_template_answer_models m
          where m.version_id = v.id and m.schema_version = 2
        )
        from public.checklist_assignments a
        join public.checklist_template_versions v on v.id = a.template_version_id
        join public.checklist_templates tpl
          on tpl.id = v.template_id and tpl.data_scope = actor.scope
        where a.id = p_assignment_id
          and a.worker_id = auth.uid()
          and a.data_scope = actor.scope
      )
    into eligible, opened, has_v2_sidecar
  from (select 1) as anchor
  left join (
    select p.data_scope as scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
  ) as actor on true;

  if not eligible then
    raise exception 'Only workers can open an inspection.' using errcode = '42501';
  end if;
  -- Filtering by owner and scope keeps other assignments indistinguishable
  -- from ones that do not exist.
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

-- Legacy v1 inbox preserves its signature, grants, order, error semantics and
-- wire shape, limited to same-scope owned v1 assignments.
create or replace function public.checklist_inspection_pending()
returns table (id uuid, title text, area text, version integer, due_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'worker'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp());
  if actor_scope is null then
    raise exception 'Only workers can read their pending checklists.' using errcode = '42501';
  end if;

  return query
    select a.id, a.title, a.area, a.version, a.due_on
    from public.checklist_assignments a
    join public.checklist_template_versions v on v.id = a.template_version_id
    join public.checklist_templates tpl
      on tpl.id = v.template_id and tpl.data_scope = actor_scope
    where a.worker_id = auth.uid()
      and a.data_scope = actor_scope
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

-- Administrative history v2 filters attempts by both assignment and template
-- scope, so real and demo attempts never cross.
create or replace function public.checklist_inspection_history_v2(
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
  submitted_at timestamptz,
  answer_schema smallint,
  audit_result jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'admin'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp());
  if actor_scope is null then
    raise exception 'Only administrators can read inspection history.' using errcode = '42501';
  end if;

  return query
    select t.worker_id, a.id, t.id, t.attempt_no, t.template_version_id,
      a.title, a.area, a.version,
      case
        when t.answer_schema = 2 then coalesce((
          select jsonb_agg(answer.value ->> 'prompt' order by answer.ordinality)
          from jsonb_array_elements(t.answers) with ordinality as answer(value, ordinality)
        ), '[]'::jsonb)
        else v.items
      end,
      t.answers, t.status, t.submitted_at, t.answer_schema, t.audit_result
    from public.checklist_inspection_attempts t
    join public.checklist_assignments a on a.id = t.assignment_id
    join public.checklist_template_versions v on v.id = t.template_version_id
    join public.checklist_templates tpl on tpl.id = v.template_id
    where a.data_scope = actor_scope
      and tpl.data_scope = actor_scope
      and (p_area is null or a.area = p_area)
      and (p_from is null or t.submitted_at >= p_from)
      and (p_to is null or t.submitted_at < p_to)
      and (p_worker_id is null or t.worker_id = p_worker_id)
    order by t.submitted_at desc, t.id desc;
end;
$$;

-- Legacy v1 administrative history keeps only schema 1 attempts and filters by
-- both assignment and template scope.
create or replace function public.checklist_inspection_history(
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
declare
  actor_scope text;
begin
  select p.data_scope into actor_scope
    from public.app_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.role = 'admin'
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= statement_timestamp());
  if actor_scope is null then
    raise exception 'Only administrators can read inspection history.' using errcode = '42501';
  end if;

  return query
    select t.worker_id, a.id, t.id, t.attempt_no, t.template_version_id,
      a.title, a.area, a.version, v.items, t.answers, t.status, t.submitted_at
    from public.checklist_inspection_attempts t
    join public.checklist_assignments a on a.id = t.assignment_id
    join public.checklist_template_versions v on v.id = t.template_version_id
    join public.checklist_templates tpl on tpl.id = v.template_id
    where t.answer_schema = 1
      and a.data_scope = actor_scope
      and tpl.data_scope = actor_scope
      and (p_area is null or a.area = p_area)
      and (p_from is null or t.submitted_at >= p_from)
      and (p_to is null or t.submitted_at < p_to)
      and (p_worker_id is null or t.worker_id = p_worker_id)
    order by t.submitted_at desc, t.id desc;
end;
$$;

-- Preserve the original ACLs exactly; no anonymous or public execution.
revoke all on function public.checklist_template_save_draft(uuid, uuid, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.checklist_template_save_draft(uuid, uuid, text, text, jsonb)
  to authenticated;
revoke all on function public.checklist_template_publish(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_publish(uuid, uuid)
  to authenticated;
revoke all on function public.checklist_template_v2_read(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_read(uuid)
  to authenticated;
revoke all on function public.checklist_template_v2_save_draft(
  uuid, uuid, text, text, jsonb, uuid, uuid
) from public, anon, authenticated;
grant execute on function public.checklist_template_v2_save_draft(
  uuid, uuid, text, text, jsonb, uuid, uuid
) to authenticated;
revoke all on function public.checklist_template_v2_list()
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_list()
  to authenticated;
revoke all on function public.checklist_template_v2_publish(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_publish(uuid, uuid, uuid)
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
revoke all on function public.checklist_assignment_workers()
  from public, anon, authenticated;
grant execute on function public.checklist_assignment_workers()
  to authenticated;
revoke all on function public.checklist_inspection_submit(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_submit(uuid, jsonb)
  to authenticated;
revoke all on function public.checklist_inspection_v2_submit(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_v2_submit(uuid, jsonb)
  to authenticated;
revoke all on function public.checklist_inspection_v2_open(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_v2_open(uuid)
  to authenticated;
revoke all on function public.checklist_inspection_v2_pending()
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_v2_pending()
  to authenticated;
revoke all on function public.checklist_inspection_open(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_open(uuid)
  to authenticated;
revoke all on function public.checklist_inspection_pending()
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_pending()
  to authenticated;
revoke all on function public.checklist_inspection_history_v2(text, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_history_v2(text, timestamptz, timestamptz, uuid)
  to authenticated;
revoke all on function public.checklist_inspection_history(text, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_inspection_history(text, timestamptz, timestamptz, uuid)
  to authenticated;

commit;
