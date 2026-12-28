begin;

-- Private actor-scoped receipt for idempotent versioned assignment creation.
-- The reservation row is inserted with ON CONFLICT DO NOTHING and then read
-- with FOR UPDATE so concurrent retries serialize before any assignment write.
create table public.checklist_assignment_v2_create_receipts (
  actor_id uuid not null,
  creation_key uuid not null,
  request_payload jsonb not null,
  assignment_id uuid,
  primary key (actor_id, creation_key)
);

alter table public.checklist_assignment_v2_create_receipts enable row level security;
revoke all on table public.checklist_assignment_v2_create_receipts
  from public, anon, authenticated;

-- Correct the v2 publish guidance for a legacy v1 draft; behavior is otherwise
-- unchanged and the existing grants survive CREATE OR REPLACE.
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

-- Replace the unreleased three-argument v2 assignment writer; no callable
-- bypass without the actor-scoped creation key remains.
drop function public.checklist_assignment_v2_create(uuid, uuid, date);

-- Pin one exact published schema-2 version for one worker once per actor and
-- creation key. Drafts, v1 rows and missing versions are refused.
create function public.checklist_assignment_v2_create(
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
begin
  perform public.checklist_template_v2_admin_guard();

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
    return receipt_assignment_id;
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
      raise exception 'Legacy checklist versions must use the legacy assignment API.'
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
  returning id into created_id;

  update public.checklist_assignment_v2_create_receipts r
    set assignment_id = created_id
    where r.actor_id = current_actor and r.creation_key = p_creation_key;

  return created_id;
end;
$$;

revoke all on function public.checklist_template_v2_publish(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_publish(uuid, uuid, uuid)
  to authenticated;
revoke all on function public.checklist_assignment_v2_create(uuid, uuid, date, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_assignment_v2_create(uuid, uuid, date, uuid)
  to authenticated;

commit;
