-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_v2_publication_assignments.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a1000000-0000-4000-8000-000000000021', 'authenticated', 'authenticated', 'pub-admin@example.test'),
  ('b1000000-0000-4000-8000-000000000022', 'authenticated', 'authenticated', 'pub-worker@example.test'),
  ('c1000000-0000-4000-8000-000000000023', 'authenticated', 'authenticated', 'pub-banned@example.test'),
  ('d1000000-0000-4000-8000-000000000024', 'authenticated', 'authenticated', 'pub-deleted@example.test');
insert into public.app_profiles (user_id, role) values
  ('a1000000-0000-4000-8000-000000000021', 'admin'),
  ('b1000000-0000-4000-8000-000000000022', 'worker'),
  ('c1000000-0000-4000-8000-000000000023', 'admin'),
  ('d1000000-0000-4000-8000-000000000024', 'admin');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'c1000000-0000-4000-8000-000000000023';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'd1000000-0000-4000-8000-000000000024';

do $$
declare
  admin_id constant uuid := 'a1000000-0000-4000-8000-000000000021';
  worker_id constant uuid := 'b1000000-0000-4000-8000-000000000022';
  banned_id constant uuid := 'c1000000-0000-4000-8000-000000000023';
  deleted_id constant uuid := 'd1000000-0000-4000-8000-000000000024';
  missing_id constant uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  creation_key constant uuid := '11111111-1111-4111-8111-111111111111';
  empty_key constant uuid := '22222222-2222-4222-8222-222222222222';
  default_options constant jsonb := '[
    {"id":"e1000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"e1000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"},
    {"id":"e1000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"}
  ]'::jsonb;
  definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"f1000000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":80}'::jsonb
  );
  empty_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[]'::jsonb,
    'audit', '{"enabled":false,"passing_percent":null}'::jsonb
  );
  saved_v1 public.checklist_template_versions;
  legacy_draft public.checklist_template_versions;
  v2_draft jsonb;
  empty_draft jsonb;
  published jsonb;
  listed jsonb;
  catalog jsonb;
  v2_id uuid;
  v2_template uuid;
  v2_revision uuid;
  v2_published_at timestamptz;
  published_at_after timestamptz;
  v2_saved_at jsonb;
  empty_id uuid;
  assignment_id uuid;
  legacy_assignment uuid;
  rejected boolean;
  item jsonb;
  pending_count integer;
begin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Keep one legacy v1 row and create a v2 draft plus an empty v2 draft.
  saved_v1 := public.checklist_template_save_draft(null, null, 'Legacy pub', 'premises', '["Uno"]');
  saved_v1 := public.checklist_template_publish(saved_v1.template_id, saved_v1.id);
  legacy_draft := public.checklist_template_save_draft(null, null, 'Legacy draft', 'premises', '["Dos"]');
  v2_draft := public.checklist_template_v2_save_draft(
    null, null, 'Configurable pub', 'vehicles', definition, null, creation_key
  );
  v2_id := (v2_draft ->> 'id')::uuid;
  v2_template := (v2_draft ->> 'template_id')::uuid;
  v2_revision := (v2_draft ->> 'draft_revision')::uuid;
  empty_draft := public.checklist_template_v2_save_draft(
    null, null, 'Vacía', 'prevention', empty_definition, null, empty_key
  );
  empty_id := (empty_draft ->> 'id')::uuid;

  -- List is schema-aware, ordered and does not expose the private definition.
  listed := public.checklist_template_v2_list();
  select value into item from jsonb_array_elements(listed)
    where value ->> 'id' = v2_id::text;
  if item is null or item ->> 'answer_schema' is distinct from '2'
    or item ->> 'draft_revision' is distinct from v2_revision::text
    or item ? 'answer_model' then
    raise exception 'v2 draft list metadata incorrect';
  end if;
  select value into item from jsonb_array_elements(listed)
    where value ->> 'id' = saved_v1.id::text;
  if item is null or item ->> 'answer_schema' is distinct from '1'
    or item ->> 'draft_revision' is not null then
    raise exception 'v1 list metadata incorrect';
  end if;

  -- Guards and optimistic checks leave the draft untouched.
  rejected := false;
  begin
    perform public.checklist_template_v2_publish(v2_template, v2_id, missing_id);
  exception when sqlstate '40001' then rejected := true;
  end;
  if not rejected then raise exception 'Stale draft revision accepted'; end if;
  rejected := false;
  begin
    perform public.checklist_template_v2_publish(legacy_draft.template_id, legacy_draft.id, v2_revision);
  exception when sqlstate '55000' then rejected := true;
  end;
  if not rejected then raise exception 'Legacy v1 draft published through v2 API'; end if;
  rejected := false;
  begin
    perform public.checklist_template_v2_publish(saved_v1.template_id, saved_v1.id, v2_revision);
  exception when sqlstate '40001' then rejected := true;
  end;
  if not rejected then raise exception 'Already published v1 accepted by v2 API'; end if;
  rejected := false;
  begin
    perform public.checklist_template_v2_publish(v2_template, missing_id, v2_revision);
  exception when sqlstate 'P0002' then rejected := true;
  end;
  if not rejected then raise exception 'Missing v2 version accepted'; end if;
  rejected := false;
  begin
    perform public.checklist_template_v2_publish((empty_draft ->> 'template_id')::uuid, empty_id, (empty_draft ->> 'draft_revision')::uuid);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Empty v2 draft published'; end if;
  select published_at into v2_published_at from public.checklist_template_versions where id = v2_id;
  if v2_published_at is not null then raise exception 'Failed publish changed state'; end if;

  perform set_config('request.jwt.claim.sub', banned_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', banned_id, 'role', 'authenticated')::text, true);
  rejected := false;
  begin
    perform public.checklist_template_v2_list();
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Banned admin listed templates'; end if;
  perform set_config('request.jwt.claim.sub', deleted_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', deleted_id, 'role', 'authenticated')::text, true);
  rejected := false;
  begin
    perform public.checklist_template_v2_publish(v2_template, v2_id, v2_revision);
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Deleted admin published template'; end if;
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  rejected := false;
  begin
    perform public.checklist_assignment_v2_published();
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Worker listed assignable versions'; end if;

  -- Publish succeeds once with the exact revision and canonical published data.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  published := public.checklist_template_v2_publish(v2_template, v2_id, v2_revision);
  v2_published_at := (published ->> 'published_at')::timestamptz;
  if v2_published_at is null or published ->> 'draft_revision' is not null
    or (published ->> 'answer_schema') is distinct from '2'
    or published -> 'answer_model' is distinct from definition then
    raise exception 'Published canonical v2 payload incorrect';
  end if;
  rejected := false;
  begin
    perform public.checklist_template_v2_publish(v2_template, v2_id, v2_revision);
  exception when sqlstate '40001' then rejected := true;
  end;
  if not rejected then raise exception 'Repeated publish accepted'; end if;
  select published_at into published_at_after
    from public.checklist_template_versions where id = v2_id;
  if published_at_after is distinct from v2_published_at then
    raise exception 'Repeated publish changed timestamp';
  end if;

  -- Published entries have no revision token; creating a new draft leaves the
  -- published definition and version immutable.
  select value into item from jsonb_array_elements(public.checklist_template_v2_list())
    where value ->> 'id' = v2_id::text;
  if item ->> 'draft_revision' is not null then
    raise exception 'Published v2 list entry exposed draft_revision';
  end if;
  v2_saved_at := public.checklist_template_v2_save_draft(
    v2_template, v2_id, 'Configurable pub clone', 'vehicles', definition, null, null
  );
  if (v2_saved_at ->> 'version')::integer is distinct from 2
    or (v2_saved_at ->> 'draft_revision') is null then
    raise exception 'Published v2 clone did not create a fresh draft';
  end if;
  if (public.checklist_template_v2_read(v2_id) -> 'answer_model') is distinct from definition then
    raise exception 'Published v2 definition changed';
  end if;

  -- Assignment catalog contains only published schema-2 versions.
  catalog := public.checklist_assignment_v2_published();
  if not exists (
    select 1 from jsonb_array_elements(catalog) value where value ->> 'id' = v2_id::text
  ) or exists (
    select 1 from jsonb_array_elements(catalog) value
    where value ->> 'id' in (saved_v1.id::text, empty_id::text, v2_saved_at ->> 'id')
  ) then
    raise exception 'Versioned assignment catalog leaked draft or v1 versions';
  end if;

  -- Invalid assignments fail without inserting rows.
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(saved_v1.id, worker_id, '2026-12-13');
  exception when sqlstate '55000' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned v1 through v2 API'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(empty_id, worker_id, '2026-12-13');
  exception when sqlstate 'P0002' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned unpublished v2 draft'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, null::date);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned without due date'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, admin_id, '2026-12-13');
  exception when sqlstate 'P0002' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned to non-worker'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_create(v2_id, worker_id, '2026-12-13');
  exception when sqlstate '55000' then rejected := true;
  end;
  if not rejected then raise exception 'Legacy assignment accepted v2 version'; end if;
  perform set_config('request.jwt.claim.sub', banned_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', banned_id, 'role', 'authenticated')::text, true);
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13');
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Banned admin assigned version'; end if;

  -- Exact v2 assignment succeeds and is visible only in the v2 pending lane.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  assignment_id := public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13');
  rejected := false;
  begin
    perform public.checklist_assignment_create(saved_v1.id, worker_id, '2026-12-14');
  exception when sqlstate '42501' then rejected := true;
  end;
  if rejected then raise exception 'Legacy v1 assignment parity failed'; end if;
  legacy_assignment := public.checklist_assignment_create(saved_v1.id, worker_id, '2026-12-14');

  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  select count(*) into pending_count from public.checklist_inspection_v2_pending() p
    where p.id = assignment_id and p.answer_schema = 2 and p.title = 'Configurable pub'
      and p.area = 'vehicles' and p.version = 1 and p.due_on = date '2026-12-13';
  if pending_count <> 1 then raise exception 'Assigned v2 version missing from v2 pending'; end if;
  select count(*) into pending_count from public.checklist_inspection_v2_pending() p
    where p.id = legacy_assignment and p.answer_schema = 1;
  if pending_count <> 1 then raise exception 'v1 assignment missing from mixed v2 pending'; end if;
  select count(*) into pending_count from public.checklist_inspection_pending() p
    where p.id = assignment_id;
  if pending_count <> 0 then raise exception 'v2 assignment leaked into legacy pending'; end if;
  select count(*) into pending_count from public.checklist_inspection_pending() p
    where p.id = legacy_assignment;
  if pending_count <> 1 then raise exception 'v1 assignment missing from legacy pending'; end if;

  -- New public entry points are authenticated-only.
  if has_function_privilege('anon', 'public.checklist_template_v2_list()', 'execute')
    or has_function_privilege('anon', 'public.checklist_template_v2_publish(uuid,uuid,uuid)', 'execute')
    or has_function_privilege('anon', 'public.checklist_assignment_v2_published()', 'execute')
    or has_function_privilege('anon', 'public.checklist_assignment_v2_create(uuid,uuid,date)', 'execute')
    or not has_function_privilege('authenticated', 'public.checklist_template_v2_publish(uuid,uuid,uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.checklist_assignment_v2_create(uuid,uuid,date)', 'execute') then
    raise exception 'Versioned publication/assignment grants incorrect';
  end if;
end;
$$;

rollback;
