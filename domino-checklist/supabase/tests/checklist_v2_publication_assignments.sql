-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_v2_publication_assignments.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a1000000-0000-4000-8000-000000000021', 'authenticated', 'authenticated', 'pub-admin@example.test'),
  ('b1000000-0000-4000-8000-000000000022', 'authenticated', 'authenticated', 'pub-worker@example.test'),
  ('c1000000-0000-4000-8000-000000000023', 'authenticated', 'authenticated', 'pub-banned@example.test'),
  ('d1000000-0000-4000-8000-000000000024', 'authenticated', 'authenticated', 'pub-deleted@example.test'),
  ('e1000000-0000-4000-8000-000000000025', 'authenticated', 'authenticated', 'pub-admin-b@example.test');
insert into public.app_profiles (user_id, role) values
  ('a1000000-0000-4000-8000-000000000021', 'admin'),
  ('b1000000-0000-4000-8000-000000000022', 'worker'),
  ('c1000000-0000-4000-8000-000000000023', 'admin'),
  ('d1000000-0000-4000-8000-000000000024', 'admin'),
  ('e1000000-0000-4000-8000-000000000025', 'admin');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'c1000000-0000-4000-8000-000000000023';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'd1000000-0000-4000-8000-000000000024';

do $$
declare
  admin_id constant uuid := 'a1000000-0000-4000-8000-000000000021';
  admin_b_id constant uuid := 'e1000000-0000-4000-8000-000000000025';
  worker_id constant uuid := 'b1000000-0000-4000-8000-000000000022';
  banned_id constant uuid := 'c1000000-0000-4000-8000-000000000023';
  deleted_id constant uuid := 'd1000000-0000-4000-8000-000000000024';
  missing_id constant uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  creation_key constant uuid := '11111111-1111-4111-8111-111111111111';
  empty_key constant uuid := '22222222-2222-4222-8222-222222222222';
  assignment_key constant uuid := '31111111-1111-4111-8111-111111111111';
  second_key constant uuid := '32222222-2222-4222-8222-222222222222';
  legacy_reject_key constant uuid := '33111111-1111-4111-8111-111111111111';
  draft_reject_key constant uuid := '33222222-2222-4222-8222-222222222222';
  date_reject_key constant uuid := '33333333-3333-4333-8333-333333333333';
  infinite_reject_key constant uuid := '33444444-4444-4444-8444-444444444444';
  worker_reject_key constant uuid := '33555555-5555-4555-8555-555555555555';
  missing_reject_key constant uuid := '33666666-6666-4666-8666-666666666666';
  banned_reject_key constant uuid := '33777777-7777-4777-8777-777777777777';
  worker_role_key constant uuid := '33888888-8888-4888-8888-888888888888';
  deleted_reject_key constant uuid := '33999999-9999-4999-8999-999999999999';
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
  replay_id uuid;
  second_assignment_id uuid;
  actor_b_assignment_id uuid;
  legacy_assignment uuid;
  rejected boolean;
  item jsonb;
  pending_count integer;
  assignment_rows integer;
  receipt_rows integer;
  role_name text;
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
  exception when sqlstate '55000' then
    rejected := true;
    if sqlerrm is distinct from 'Legacy checklist drafts must use the legacy publish API.' then
      raise exception 'V2 publish legacy guidance incorrect: %', sqlerrm;
    end if;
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

  -- Invalid and unauthorized assignments fail without inserting rows or receipts.
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(saved_v1.id, worker_id, '2026-12-13', legacy_reject_key);
  exception when sqlstate '55000' then
    rejected := true;
    if sqlerrm is distinct from 'Legacy checklist versions must use the legacy assignment API.' then
      raise exception 'V2 assignment legacy guidance incorrect: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Assigned v1 through v2 API'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(empty_id, worker_id, '2026-12-13', draft_reject_key);
  exception when sqlstate 'P0002' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned unpublished v2 draft'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, null::date, date_reject_key);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned without due date'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, 'infinity'::date, infinite_reject_key);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned with infinite due date'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, admin_id, '2026-12-13', worker_reject_key);
  exception when sqlstate 'P0002' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned to non-worker'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', null);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned without creation key'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(missing_id, worker_id, '2026-12-13', missing_reject_key);
  exception when sqlstate 'P0002' then rejected := true;
  end;
  if not rejected then raise exception 'Assigned missing version'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_create(v2_id, worker_id, '2026-12-13');
  exception when sqlstate '55000' then
    rejected := true;
    if sqlerrm is distinct from 'Versioned checklist versions must use the versioned assignment API.' then
      raise exception 'Legacy assignment v2 guidance incorrect: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Legacy assignment accepted v2 version'; end if;
  perform set_config('request.jwt.claim.sub', banned_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', banned_id, 'role', 'authenticated')::text, true);
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', banned_reject_key);
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Banned admin assigned version'; end if;
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, null::date, worker_role_key);
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Worker assigned version'; end if;
  perform set_config('request.jwt.claim.sub', deleted_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', deleted_id, 'role', 'authenticated')::text, true);
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, null::date, deleted_reject_key);
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Deleted admin assigned version'; end if;

  reset role;
  select count(*) into assignment_rows from public.checklist_assignments;
  select count(*) into receipt_rows from public.checklist_assignment_v2_create_receipts;
  if assignment_rows <> 0 or receipt_rows <> 0 then
    raise exception 'Rejected assignments or role failures left rows or receipts';
  end if;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Exact v2 assignment succeeds, replays idempotently and stays private to its actor.
  assignment_id := public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', assignment_key);
  if assignment_id is null then
    raise exception 'Exact v2 assignment did not return an id';
  end if;
  replay_id := public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', assignment_key);
  if replay_id is distinct from assignment_id then
    raise exception 'Assignment replay returned a different id';
  end if;
  reset role;
  select count(*) into assignment_rows from public.checklist_assignments;
  select count(*) into receipt_rows from public.checklist_assignment_v2_create_receipts;
  if assignment_rows <> 1 or receipt_rows <> 1
    or (select r.assignment_id from public.checklist_assignment_v2_create_receipts r
        where r.actor_id = admin_id and r.creation_key = assignment_key) is distinct from assignment_id then
    raise exception 'Assignment replay duplicated rows or stored a different receipt';
  end if;
  set local role authenticated;

  -- Reusing the same key with any changed payload is a generic conflict.
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(saved_v1.id, worker_id, '2026-12-13', assignment_key);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Reused key accepted a different version'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, admin_id, '2026-12-13', assignment_key);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Reused key accepted a different worker'; end if;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-14', assignment_key);
  exception when sqlstate '22023' then rejected := true;
  end;
  if not rejected then raise exception 'Reused key accepted a different date'; end if;
  reset role;
  select count(*) into assignment_rows from public.checklist_assignments;
  select count(*) into receipt_rows from public.checklist_assignment_v2_create_receipts;
  if assignment_rows <> 1 or receipt_rows <> 1
    or (select r.assignment_id from public.checklist_assignment_v2_create_receipts r
        where r.actor_id = admin_id and r.creation_key = assignment_key) is distinct from assignment_id then
    raise exception 'Reused key payload conflicts changed stored state';
  end if;
  set local role authenticated;

  -- A different key creates another legitimate assignment.
  second_assignment_id := public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', second_key);
  if second_assignment_id is null or second_assignment_id is not distinct from assignment_id then
    raise exception 'A different creation key did not create a new assignment';
  end if;
  reset role;
  select count(*) into assignment_rows from public.checklist_assignments;
  select count(*) into receipt_rows from public.checklist_assignment_v2_create_receipts;
  if assignment_rows <> 2 or receipt_rows <> 2 then
    raise exception 'A different creation key created wrong rows or receipts';
  end if;
  set local role authenticated;

  -- Another actor may use the same key independently.
  perform set_config('request.jwt.claim.sub', admin_b_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_b_id, 'role', 'authenticated')::text, true);
  actor_b_assignment_id := public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', assignment_key);
  if actor_b_assignment_id is null
    or actor_b_assignment_id in (assignment_id, second_assignment_id) then
    raise exception 'Another actor reused an assignment receipt';
  end if;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  if public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', assignment_key)
      is distinct from assignment_id then
    raise exception 'Actor isolation changed the stored assignment id';
  end if;
  reset role;
  select count(*) into assignment_rows from public.checklist_assignments;
  select count(*) into receipt_rows from public.checklist_assignment_v2_create_receipts;
  if assignment_rows <> 3 or receipt_rows <> 3
    or (select count(*) from public.checklist_assignment_v2_create_receipts r
        where r.creation_key = assignment_key) <> 2
    or exists (
      select 1 from public.checklist_assignment_v2_create_receipts r
      where r.creation_key in (
        legacy_reject_key, draft_reject_key, date_reject_key, infinite_reject_key,
        worker_reject_key, missing_reject_key, banned_reject_key, worker_role_key,
        deleted_reject_key
      )
    ) then
    raise exception 'Assignment receipt isolation, uniqueness or failure cleanup is wrong';
  end if;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Legacy v1 assignment parity: one call creates one exact row and v1 shape.
  legacy_assignment := null;
  rejected := false;
  begin
    legacy_assignment := public.checklist_assignment_create(saved_v1.id, worker_id, '2026-12-14');
  exception when sqlstate '42501' then rejected := true;
  end;
  if rejected or legacy_assignment is null then raise exception 'Legacy v1 assignment parity failed'; end if;
  reset role;
  select count(*) into assignment_rows from public.checklist_assignments;
  if assignment_rows <> 4
    or (select count(*) from public.checklist_assignments a
        where a.template_version_id = saved_v1.id
          and a.worker_id = 'b1000000-0000-4000-8000-000000000022'::uuid
          and a.due_on = date '2026-12-14') <> 1 then
    raise exception 'Legacy v1 assignment parity created wrong rows';
  end if;
  set local role authenticated;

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

  -- New public entry points and private receipts keep exact grants and RLS.
  rejected := false;
  begin
    perform count(*) from public.checklist_assignment_v2_create_receipts;
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Authenticated client read assignment receipts directly'; end if;
  reset role;
  if to_regprocedure('public.checklist_assignment_v2_create(uuid,uuid,date)') is not null
    or to_regprocedure('public.checklist_assignment_v2_create(uuid,uuid,date,uuid)') is null
    or has_function_privilege('anon', 'public.checklist_template_v2_list()', 'execute')
    or has_function_privilege('anon', 'public.checklist_template_v2_publish(uuid,uuid,uuid)', 'execute')
    or has_function_privilege('anon', 'public.checklist_assignment_v2_published()', 'execute')
    or has_function_privilege('anon', 'public.checklist_assignment_v2_create(uuid,uuid,date,uuid)', 'execute')
    or has_function_privilege('anon', 'public.checklist_assignment_create(uuid,uuid,date)', 'execute')
    or not has_function_privilege('authenticated', 'public.checklist_template_v2_publish(uuid,uuid,uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.checklist_assignment_v2_create(uuid,uuid,date,uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.checklist_assignment_create(uuid,uuid,date)', 'execute')
    or exists (
      select 1 from pg_proc p
      where p.oid = 'public.checklist_assignment_v2_create(uuid,uuid,date,uuid)'::regprocedure
        and p.proacl is not null
        and exists (select 1 from unnest(p.proacl) acl where acl::text like '=X%')
    ) then
    raise exception 'Versioned publication/assignment grants incorrect';
  end if;
  foreach role_name in array array['anon', 'authenticated'] loop
    if has_table_privilege(role_name, 'public.checklist_assignment_v2_create_receipts', 'SELECT')
      or has_table_privilege(role_name, 'public.checklist_assignment_v2_create_receipts', 'INSERT')
      or has_table_privilege(role_name, 'public.checklist_assignment_v2_create_receipts', 'UPDATE')
      or has_table_privilege(role_name, 'public.checklist_assignment_v2_create_receipts', 'DELETE') then
      raise exception 'Client role % has direct assignment receipt privileges', role_name;
    end if;
  end loop;
  if not (select c.relrowsecurity from pg_class c
      where c.oid = 'public.checklist_assignment_v2_create_receipts'::regclass) then
    raise exception 'Assignment receipt table does not enable row level security';
  end if;
  set local role anon;
  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(v2_id, worker_id, '2026-12-13', second_key);
  exception when sqlstate '42501' then rejected := true;
  end;
  if not rejected then raise exception 'Anonymous caller reached versioned assignment creation'; end if;
  reset role;
  select count(*) into assignment_rows from public.checklist_assignments;
  select count(*) into receipt_rows from public.checklist_assignment_v2_create_receipts;
  if assignment_rows <> 4 or receipt_rows <> 3 then
    raise exception 'Denied anon access or rejected assignment operations changed stored state';
  end if;
end;
$$;

rollback;
