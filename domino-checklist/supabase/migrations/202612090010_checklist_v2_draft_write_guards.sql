begin;

-- Private actor-scoped receipt for idempotent new-template creation. The
-- reservation row is inserted with ON CONFLICT DO NOTHING and then read with
-- FOR UPDATE so concurrent retries serialize before any template write.
create table public.checklist_template_v2_create_receipts (
  actor_id uuid not null,
  creation_key uuid not null,
  request_payload jsonb not null,
  response_payload jsonb,
  primary key (actor_id, creation_key)
);

alter table public.checklist_template_v2_create_receipts enable row level security;
revoke all on table public.checklist_template_v2_create_receipts
  from public, anon, authenticated;

-- Server-owned opaque draft generation for sidecar-backed drafts. Versions
-- keep their exact raw shape because the column stays on the private sidecar.
alter table public.checklist_template_answer_models
  add column draft_revision uuid;

update public.checklist_template_answer_models m
  set draft_revision = gen_random_uuid()
  from public.checklist_template_versions v
  where v.id = m.version_id and v.published_at is null and m.draft_revision is null;

create function public.checklist_template_answer_model_draft_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.draft_revision := gen_random_uuid();
  return new;
end;
$$;

create trigger checklist_template_answer_model_draft_revision
  before insert or update on public.checklist_template_answer_models
  for each row execute function public.checklist_template_answer_model_draft_revision();

revoke all on function public.checklist_template_answer_model_draft_revision()
  from public, anon, authenticated;

-- Read one exact version only when it has a v2 sidecar; v1 and missing rows
-- return SQL null. Published versions expose a null draft_revision.
create or replace function public.checklist_template_v2_read(p_version_id uuid)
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

  select to_jsonb(v) || jsonb_build_object(
      'answer_schema', 2,
      'answer_model', m.definition,
      'draft_revision',
      case when v.published_at is null then m.draft_revision else null::uuid end
    )
    into payload
    from public.checklist_template_versions v
    join public.checklist_template_answer_models m
      on m.version_id = v.id and m.schema_version = 2
    where v.id = p_version_id;
  return payload;
end;
$$;

-- Replace the unreleased five-argument v2 writer; no callable bypass remains.
drop function public.checklist_template_v2_save_draft(uuid, uuid, text, text, jsonb);

-- Version-aware draft save with optimistic draft_revision and idempotent
-- creation. Locking order is always template row, then version, then sidecar.
create function public.checklist_template_v2_save_draft(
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
      return receipt_response;
    end if;

    insert into public.checklist_templates default values returning id into template;
  else
    if p_creation_key is not null then
      raise exception 'A creation key is only allowed for a new template.'
        using errcode = '22023';
    end if;
    perform 1 from public.checklist_templates t where t.id = template for update;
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

revoke all on function public.checklist_template_v2_read(uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_read(uuid) to authenticated;
revoke all on function public.checklist_template_v2_save_draft(
  uuid, uuid, text, text, jsonb, uuid, uuid
) from public, anon, authenticated;
grant execute on function public.checklist_template_v2_save_draft(
  uuid, uuid, text, text, jsonb, uuid, uuid
) to authenticated;

commit;
