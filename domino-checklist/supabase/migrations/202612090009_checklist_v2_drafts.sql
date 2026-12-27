begin;

-- Private invoker gate for versioned template administration. It checks the
-- live profile role and auth account before any version, sidecar or lock use.
create function public.checklist_template_v2_admin_guard()
returns void
language plpgsql
stable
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
    raise exception 'Only active administrators can manage versioned checklist templates.'
      using errcode = '42501';
  end if;
end;
$$;

-- Read one exact version only when it has a v2 sidecar; v1 and missing rows
-- return SQL null. The version and sidecar are selected in one canonical shape.
create function public.checklist_template_v2_read(p_version_id uuid)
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

  select to_jsonb(v) || jsonb_build_object('answer_schema', 2, 'answer_model', m.definition)
    into payload
    from public.checklist_template_versions v
    join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where v.id = p_version_id;
  return payload;
end;
$$;

-- Version-aware draft save: validate the 007 definition before changes, keep
-- the parent checklist_templates lock and expected-latest-version rule, write
-- the version and sidecar atomically, and reuse an existing draft id/number.
create function public.checklist_template_v2_save_draft(
  p_template_id uuid,
  p_expected_version_id uuid,
  p_title text,
  p_area text,
  p_definition jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  template uuid := p_template_id;
  current_version public.checklist_template_versions;
  saved public.checklist_template_versions;
  saved_model public.checklist_template_answer_models;
  assembled_items jsonb;
begin
  perform public.checklist_template_v2_admin_guard();

  if p_title is null or p_title !~ '[^[:space:]]'
    or p_area is null or p_area not in ('premises', 'vehicles', 'prevention') then
    raise exception 'A title and a valid area are required.' using errcode = '22023';
  end if;
  perform public.checklist_template_answer_model_validate(p_definition);
  select coalesce(jsonb_agg(q.value ->> 'prompt' order by q.ordinality), '[]'::jsonb)
    into assembled_items
    from jsonb_array_elements(p_definition -> 'questions') with ordinality as q(value, ordinality);

  if template is null then
    if p_expected_version_id is not null then
      raise exception 'A new template cannot name a prior version.' using errcode = '22023';
    end if;
    insert into public.checklist_templates default values returning id into template;
  else
    perform 1 from public.checklist_templates t where t.id = template for update;
    if not found then
      raise exception 'Template not found.' using errcode = 'P0002';
    end if;
    select v.* into current_version from public.checklist_template_versions v
      where v.template_id = template order by v.version desc limit 1;
    if not found or current_version.id is distinct from p_expected_version_id then
      raise exception 'Template version changed; reload it first.' using errcode = '40001';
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
  -- trigger re-checks and locks its parent version for this write.
  insert into public.checklist_template_answer_models (version_id, schema_version, definition)
    values (saved.id, 2, p_definition)
    on conflict (version_id) do update
      set definition = excluded.definition
    returning * into saved_model;

  return to_jsonb(saved) || jsonb_build_object(
    'answer_schema', saved_model.schema_version, 'answer_model', saved_model.definition
  );
end;
$$;

-- Legacy v1 draft save keeps its signature, grants, conditions and record shape;
-- only a sidecar-backed latest version is refused after stale/not-found checks.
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
begin
  if not exists (select 1 from public.app_profiles p where p.user_id = auth.uid() and p.role = 'admin') then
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
    insert into public.checklist_templates default values returning id into template;
  else
    perform 1 from public.checklist_templates t where t.id = template for update;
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

-- Legacy v1 publish keeps its signature, grants, conditions and record shape;
-- only a sidecar-backed draft is refused after admin/not-found checks.
create or replace function public.checklist_template_publish(p_template_id uuid, p_version_id uuid)
returns public.checklist_template_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  draft public.checklist_template_versions;
begin
  if not exists (select 1 from public.app_profiles p where p.user_id = auth.uid() and p.role = 'admin') then
    raise exception 'Only administrators can publish checklist templates.' using errcode = '42501';
  end if;

  perform 1 from public.checklist_templates t where t.id = p_template_id for update;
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

revoke all on function public.checklist_template_v2_admin_guard()
  from public, anon, authenticated;
revoke all on function public.checklist_template_v2_read(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_read(uuid) to authenticated;
revoke all on function public.checklist_template_v2_save_draft(uuid, uuid, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_save_draft(uuid, uuid, text, text, jsonb)
  to authenticated;

commit;
