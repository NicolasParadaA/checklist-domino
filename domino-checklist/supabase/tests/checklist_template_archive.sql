-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_template_archive.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a9000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'archive-admin@example.test'),
  ('a9000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'archive-worker@example.test'),
  ('a9000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'archive-banned@example.test'),
  ('a9000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'archive-deleted@example.test'),
  ('a9000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'archive-demo-admin@example.test'),
  ('a9000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'archive-demo-worker@example.test'),
  ('a9000000-0000-4000-8000-000000000007', 'authenticated', 'authenticated', 'archive-second-admin@example.test');
insert into public.app_profiles (user_id, role) values
  ('a9000000-0000-4000-8000-000000000001', 'admin'),
  ('a9000000-0000-4000-8000-000000000002', 'worker'),
  ('a9000000-0000-4000-8000-000000000003', 'admin'),
  ('a9000000-0000-4000-8000-000000000004', 'admin'),
  ('a9000000-0000-4000-8000-000000000007', 'admin');
insert into public.app_profiles (user_id, role, data_scope) values
  ('a9000000-0000-4000-8000-000000000005', 'admin', 'demo'),
  ('a9000000-0000-4000-8000-000000000006', 'worker', 'demo');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'a9000000-0000-4000-8000-000000000003';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'a9000000-0000-4000-8000-000000000004';

-- Valid published-template fixtures must still fail archive when no version
-- has ever been published, but this empty template exercises the zero-version
-- precondition separately.
insert into public.checklist_templates (id, data_scope) values
  ('c9000000-0000-4000-8000-000000000001', 'real');

do $$
declare
  admin_id constant uuid := 'a9000000-0000-4000-8000-000000000001';
  admin2_id constant uuid := 'a9000000-0000-4000-8000-000000000007';
  worker_id constant uuid := 'a9000000-0000-4000-8000-000000000002';
  banned_id constant uuid := 'a9000000-0000-4000-8000-000000000003';
  deleted_id constant uuid := 'a9000000-0000-4000-8000-000000000004';
  demo_admin_id constant uuid := 'a9000000-0000-4000-8000-000000000005';
  demo_worker_id constant uuid := 'a9000000-0000-4000-8000-000000000006';
  empty_template_id constant uuid := 'c9000000-0000-4000-8000-000000000001';
  missing_id constant uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  creation_v2_key constant uuid := 'd9000000-0000-4000-8000-000000000001';
  creation_active_key constant uuid := 'd9000000-0000-4000-8000-000000000002';
  creation_draft_key constant uuid := 'd9000000-0000-4000-8000-000000000003';
  creation_demo_key constant uuid := 'd9000000-0000-4000-8000-000000000004';
  assignment_live_key constant uuid := 'd9000000-0000-4000-8000-000000000005';
  stale_key_one constant uuid := 'd9000000-0000-4000-8000-000000000006';
  stale_key_two constant uuid := 'd9000000-0000-4000-8000-000000000007';
  stale_key_three constant uuid := 'd9000000-0000-4000-8000-000000000008';
  cross_demo_key constant uuid := 'd9000000-0000-4000-8000-000000000009';
  cross_real_key constant uuid := 'd9000000-0000-4000-8000-00000000000a';
  default_options constant jsonb := '[
    {"id":"b9000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"b9000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
  ]'::jsonb;
  definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b9100000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":80}'::jsonb
  );
  v1_answers constant jsonb := '[{"result":"conforme","observation":null}]'::jsonb;
  v2_answers constant jsonb := '[
    {"question_id":"b9100000-0000-4000-8000-000000000001",
     "option_id":"b9000000-0000-4000-8000-000000000001",
     "observation":null}
  ]'::jsonb;
  v1_saved public.checklist_template_versions;
  v1_draft public.checklist_template_versions;
  v1_archived_draft public.checklist_template_versions;
  v1_template uuid;
  v1_version_one uuid;
  v1_version_two uuid;
  v1_version_three uuid;
  v2_draft jsonb;
  v2_published jsonb;
  v2_clone jsonb;
  v2_published_clone jsonb;
  v2_template uuid;
  v2_version_one uuid;
  v2_version_two uuid;
  v2_version_three uuid;
  v2_revision uuid;
  v2_clone_revision uuid;
  v2_archived_revision uuid;
  active_v2 jsonb;
  active_v2_published jsonb;
  active_v2_id uuid;
  active_v2_template uuid;
  active_v2_revision uuid;
  draft_v2 jsonb;
  draft_v2_id uuid;
  draft_v2_template uuid;
  draft_v2_revision uuid;
  draft_v1 public.checklist_template_versions;
  demo_v2 jsonb;
  demo_v2_published jsonb;
  demo_v2_template uuid;
  demo_v2_id uuid;
  demo_v2_revision uuid;
  v1_assignment uuid;
  v2_assignment uuid;
  replay_assignment uuid;
  attempt_v1 uuid;
  attempt_v2 uuid;
  opened jsonb;
  archive_v1_result jsonb;
  archive_v2_result jsonb;
  archive_demo_result jsonb;
  archive_replay jsonb;
  archived_v1_at timestamptz;
  archived_v2_at timestamptz;
  archived_demo_at timestamptz;
  stored_archived_at timestamptz;
  old_list_before jsonb;
  old_list_after jsonb;
  lifecycle_before jsonb;
  lifecycle_after jsonb;
  catalog_before jsonb;
  catalog_after jsonb;
  old_item jsonb;
  lifecycle_item jsonb;
  catalog_item jsonb;
  old_ids jsonb;
  lifecycle_ids jsonb;
  old_keys text[];
  lifecycle_keys text[];
  catalog_keys text[];
  v1_versions_before jsonb;
  v1_models_before jsonb;
  v1_versions_after_archive jsonb;
  v1_models_after_archive jsonb;
  v2_versions_before jsonb;
  v2_models_before jsonb;
  v2_versions_after_archive jsonb;
  v2_models_after_archive jsonb;
  assignments_before jsonb;
  assignments_after jsonb;
  draft_v2_versions_before jsonb;
  draft_v2_models_before jsonb;
  draft_v1_versions_before jsonb;
  demo_templates_before jsonb;
  demo_versions_before jsonb;
  demo_assignments_before jsonb;
  template_archived_at timestamptz;
  failure_code text;
  failure_message text;
  assignment_rows_before integer;
  assignment_rows_after integer;
  receipt_rows_before integer;
  receipt_rows_after integer;
  entry jsonb;
begin
  -- Rule: schema and public API contract are present and add-only.
  if to_regprocedure('public.checklist_template_archive(uuid)') is null then
    raise exception 'Missing feature: public.checklist_template_archive(uuid)';
  end if;
  if to_regprocedure('public.checklist_template_v2_lifecycle_list()') is null then
    raise exception 'Missing feature: public.checklist_template_v2_lifecycle_list()';
  end if;
  -- Direct reference captures the baseline missing-column failure on RED.
  perform 1 from public.checklist_templates t where t.archived_at is not null limit 0;
  if (select count(*) from information_schema.columns
      where table_schema = 'public'
        and table_name = 'checklist_templates'
        and column_name = 'archived_at'
        and data_type = 'timestamp with time zone'
        and is_nullable = 'YES') <> 1 then
    raise exception 'checklist_templates.archived_at is missing or not nullable timestamptz';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_template_archive(uuid)')
      and p.prosecdef
      and p.provolatile = 'v'
      and p.prorettype = 'jsonb'::regtype
      and p.pronargs = 1
      and p.proargnames = array['p_template_id']
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_template_v2_lifecycle_list()')
      and p.prosecdef
      and p.provolatile = 's'
      and p.prorettype = 'jsonb'::regtype
      and p.pronargs = 0
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'Archive or lifecycle list security/contract boundary is incorrect';
  end if;
  if has_function_privilege('anon', 'public.checklist_template_archive(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_template_archive(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_v2_lifecycle_list()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_template_v2_lifecycle_list()', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_v2_list()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_template_v2_list()', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_assignment_v2_published()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_assignment_v2_published()', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_assignment_create(uuid,uuid,date)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_assignment_create(uuid,uuid,date)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_assignment_v2_create(uuid,uuid,date,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_assignment_v2_create(uuid,uuid,date,uuid)', 'EXECUTE')
    or exists (
      select 1 from pg_proc p
      where p.oid in (
        to_regprocedure('public.checklist_template_archive(uuid)'),
        to_regprocedure('public.checklist_template_v2_lifecycle_list()'),
        to_regprocedure('public.checklist_template_v2_list()'),
        to_regprocedure('public.checklist_assignment_v2_published()'),
        to_regprocedure('public.checklist_assignment_create(uuid,uuid,date)'),
        to_regprocedure('public.checklist_assignment_v2_create(uuid,uuid,date,uuid)')
      )
        and p.proacl is not null
        and exists (select 1 from unnest(p.proacl) acl where acl::text like '=X%')
    ) then
    raise exception 'Archive/lifecycle/assignment ACLs are incorrect or PUBLIC-executable';
  end if;
  if not (select c.relrowsecurity from pg_class c
      where c.oid = 'public.checklist_templates'::regclass)
    or has_table_privilege('authenticated', 'public.checklist_templates', 'SELECT')
    or has_table_privilege('authenticated', 'public.checklist_templates', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_templates', 'UPDATE')
    or has_table_privilege('authenticated', 'public.checklist_templates', 'DELETE') then
    raise exception 'Template table RLS or direct grants widened for archived_at';
  end if;

  -- Rule: active same-scope admin creates realistic v1, v2, draft and active fixtures.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  v1_saved := public.checklist_template_save_draft(null, null, 'Archivable legacy', 'premises', '["Uno"]');
  v1_template := v1_saved.template_id;
  v1_version_one := v1_saved.id;
  v1_saved := public.checklist_template_publish(v1_template, v1_version_one);
  v1_draft := public.checklist_template_save_draft(
    v1_template, v1_version_one, 'Archivable legacy second', 'premises', '["Uno","Dos"]'
  );
  v1_version_two := v1_draft.id;
  v1_saved := public.checklist_template_publish(v1_template, v1_version_two);

  v2_draft := public.checklist_template_v2_save_draft(
    null, null, 'Archivable v2', 'vehicles', definition, null, creation_v2_key
  );
  v2_template := (v2_draft ->> 'template_id')::uuid;
  v2_version_one := (v2_draft ->> 'id')::uuid;
  v2_revision := (v2_draft ->> 'draft_revision')::uuid;
  v2_published := public.checklist_template_v2_publish(v2_template, v2_version_one, v2_revision);
  v2_clone := public.checklist_template_v2_save_draft(
    v2_template, v2_version_one, 'Archivable v2 second', 'vehicles', definition, null, null
  );
  v2_version_two := (v2_clone ->> 'id')::uuid;
  v2_clone_revision := (v2_clone ->> 'draft_revision')::uuid;
  v2_published_clone := public.checklist_template_v2_publish(v2_template, v2_version_two, v2_clone_revision);

  active_v2 := public.checklist_template_v2_save_draft(
    null, null, 'Active v2', 'vehicles', definition, null, creation_active_key
  );
  active_v2_template := (active_v2 ->> 'template_id')::uuid;
  active_v2_id := (active_v2 ->> 'id')::uuid;
  active_v2_revision := (active_v2 ->> 'draft_revision')::uuid;
  active_v2_published := public.checklist_template_v2_publish(
    active_v2_template, active_v2_id, active_v2_revision
  );

  draft_v2 := public.checklist_template_v2_save_draft(
    null, null, 'Draft only v2', 'prevention', definition, null, creation_draft_key
  );
  draft_v2_template := (draft_v2 ->> 'template_id')::uuid;
  draft_v2_id := (draft_v2 ->> 'id')::uuid;
  draft_v2_revision := (draft_v2 ->> 'draft_revision')::uuid;
  draft_v1 := public.checklist_template_save_draft(
    null, null, 'Draft only legacy', 'prevention', '["Borrador"]'
  );

  v1_assignment := public.checklist_assignment_create(v1_version_one, worker_id, date '2026-12-20');
  v2_assignment := public.checklist_assignment_v2_create(
    v2_version_one, worker_id, date '2026-12-21', assignment_live_key
  );
  if v1_assignment is null or v2_assignment is null then
    raise exception 'Fixture assignments were not created';
  end if;

  -- Demo admin fixture used to prove scope boundaries and list isolation.
  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  demo_v2 := public.checklist_template_v2_save_draft(
    null, null, 'Demo archivable v2', 'vehicles', definition, null, creation_demo_key
  );
  demo_v2_template := (demo_v2 ->> 'template_id')::uuid;
  demo_v2_id := (demo_v2 ->> 'id')::uuid;
  demo_v2_revision := (demo_v2 ->> 'draft_revision')::uuid;
  demo_v2_published := public.checklist_template_v2_publish(
    demo_v2_template, demo_v2_id, demo_v2_revision
  );

  -- Capture baseline list/catalog contracts while all fixtures are unarchived.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  old_list_before := public.checklist_template_v2_list();
  lifecycle_before := public.checklist_template_v2_lifecycle_list();
  catalog_before := public.checklist_assignment_v2_published();

  select array_agg(k order by k) into old_keys from jsonb_object_keys(old_list_before -> 0) as keys(k);
  if old_keys is distinct from array[
    'answer_schema', 'area', 'draft_revision', 'id',
    'published_at', 'template_id', 'title', 'version'
  ] then
    raise exception 'Old v2 list row keys changed: %', old_keys;
  end if;
  select array_agg(k order by k) into lifecycle_keys
    from jsonb_object_keys(lifecycle_before -> 0) as keys(k);
  if lifecycle_keys is distinct from array[
    'answer_schema', 'archived_at', 'area', 'draft_revision', 'id',
    'published_at', 'template_id', 'title', 'version'
  ] then
    raise exception 'Lifecycle list row keys are incorrect: %', lifecycle_keys;
  end if;
  if exists (
    select 1 from jsonb_array_elements(old_list_before) e
    where e ? 'archived_at'
      or (select array_agg(k order by k) from jsonb_object_keys(e) as keys(k))
        is distinct from old_keys
  ) or exists (
    select 1 from jsonb_array_elements(lifecycle_before) e
    where (select array_agg(k order by k) from jsonb_object_keys(e) as keys(k))
        is distinct from lifecycle_keys
      or not (e ? 'archived_at')
      or jsonb_typeof(e -> 'archived_at') is distinct from 'null'
  ) then
    raise exception 'Old list or unarchived lifecycle row shape is incorrect';
  end if;
  select coalesce(jsonb_agg(e ->> 'id' order by ord), '[]'::jsonb) into old_ids
    from jsonb_array_elements(old_list_before) with ordinality as t(e, ord);
  select coalesce(jsonb_agg(e ->> 'id' order by ord), '[]'::jsonb) into lifecycle_ids
    from jsonb_array_elements(lifecycle_before) with ordinality as t(e, ord);
  if old_ids is distinct from lifecycle_ids then
    raise exception 'Lifecycle list ordering differs from old v2 list';
  end if;
  for old_item in select value from jsonb_array_elements(old_list_before) loop
    select value into lifecycle_item from jsonb_array_elements(lifecycle_before) e
      where e.value ->> 'id' = old_item ->> 'id';
    if lifecycle_item - 'archived_at' is distinct from old_item then
      raise exception 'Lifecycle row differs from old list beyond archived_at';
    end if;
  end loop;
  if not exists (select 1 from jsonb_array_elements(catalog_before) e where e ->> 'id' = v2_version_one::text)
    or not exists (select 1 from jsonb_array_elements(catalog_before) e where e ->> 'id' = v2_version_two::text)
    or not exists (select 1 from jsonb_array_elements(catalog_before) e where e ->> 'id' = active_v2_id::text)
    or exists (select 1 from jsonb_array_elements(catalog_before) e
      where e ->> 'id' in (v1_version_one::text, v1_version_two::text, draft_v2_id::text, demo_v2_id::text))
    or exists (select 1 from jsonb_array_elements(catalog_before) e where e ? 'archived_at') then
    raise exception 'Baseline assignment catalog is incorrect or leaked archived_at';
  end if;

  -- Rule: worker, banned, deleted and anon callers are rejected before state changes.
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(v1_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501'
    or failure_message is distinct from 'Only active administrators can manage versioned checklist templates.' then
    raise exception 'Worker archive guard mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_v2_lifecycle_list();
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501'
    or failure_message is distinct from 'Only active administrators can manage versioned checklist templates.' then
    raise exception 'Worker lifecycle list guard mismatch: % / %', failure_code, failure_message;
  end if;

  perform set_config('request.jwt.claim.sub', banned_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', banned_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(v1_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501'
    or failure_message is distinct from 'Only active administrators can manage versioned checklist templates.' then
    raise exception 'Banned admin archive guard mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_v2_lifecycle_list();
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501' then
    raise exception 'Banned admin lifecycle list guard mismatch: % / %', failure_code, failure_message;
  end if;

  perform set_config('request.jwt.claim.sub', deleted_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', deleted_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(v1_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501'
    or failure_message is distinct from 'Only active administrators can manage versioned checklist templates.' then
    raise exception 'Deleted admin archive guard mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_v2_lifecycle_list();
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501' then
    raise exception 'Deleted admin lifecycle list guard mismatch: % / %', failure_code, failure_message;
  end if;

  reset role;
  set local role anon;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(v1_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501' then
    raise exception 'Anon archive ACL mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_v2_lifecycle_list();
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '42501' then
    raise exception 'Anon lifecycle list ACL mismatch: % / %', failure_code, failure_message;
  end if;
  reset role;
  if exists (select 1 from public.checklist_templates t where t.archived_at is not null) then
    raise exception 'Rejected authorization attempts archived a template';
  end if;

  -- Rule: draft-only, empty, missing, null and cross-scope templates are never archived.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(draft_v2_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Draft-only v2 archive mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(draft_v1.template_id);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Draft-only v1 archive mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(empty_template_id);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Empty template archive mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(missing_id);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Missing template archive mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(null);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Null template archive mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(demo_v2_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Real admin archived demo template: % / %', failure_code, failure_message;
  end if;

  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(v1_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Demo admin archived real template: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(v2_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Demo admin archived real v2 template: % / %', failure_code, failure_message;
  end if;

  reset role;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into demo_templates_before
    from public.checklist_templates t where t.data_scope = 'demo';
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) into demo_versions_before
    from public.checklist_template_versions v
    join public.checklist_templates t on t.id = v.template_id
    where t.data_scope = 'demo';
  select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) into demo_assignments_before
    from public.checklist_assignments a where a.data_scope = 'demo';
  if exists (select 1 from public.checklist_templates t where t.archived_at is not null) then
    raise exception 'Rejected draft/empty/scope archives changed archived_at';
  end if;
  select count(*) into assignment_rows_before from public.checklist_assignments;
  select count(*) into receipt_rows_before from public.checklist_assignment_v2_create_receipts;
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) into draft_v2_versions_before
    from public.checklist_template_versions v where v.template_id = draft_v2_template;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) into draft_v2_models_before
    from public.checklist_template_answer_models m
    join public.checklist_template_versions v on v.id = m.version_id
    where v.template_id = draft_v2_template;
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) into draft_v1_versions_before
    from public.checklist_template_versions v where v.template_id = draft_v1.template_id;
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) into v1_versions_before
    from public.checklist_template_versions v where v.template_id = v1_template;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) into v1_models_before
    from public.checklist_template_answer_models m
    join public.checklist_template_versions v on v.id = m.version_id
    where v.template_id = v1_template;
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) into v2_versions_before
    from public.checklist_template_versions v where v.template_id = v2_template;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) into v2_models_before
    from public.checklist_template_answer_models m
    join public.checklist_template_versions v on v.id = m.version_id
    where v.template_id = v2_template;
  select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) into assignments_before
    from public.checklist_assignments a;

  -- Rule: archive returns exact JSON, is idempotent, preserves versions and allows v1 archive.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  archive_v1_result := public.checklist_template_archive(v1_template);
  if (select count(*) from jsonb_object_keys(archive_v1_result)) <> 2
    or (select array_agg(k order by k) from jsonb_object_keys(archive_v1_result) as keys(k))
      is distinct from array['archived_at', 'template_id']
    or archive_v1_result ->> 'template_id' is distinct from v1_template::text
    or archive_v1_result ->> 'archived_at' is null
    or jsonb_typeof(archive_v1_result -> 'archived_at') is distinct from 'string' then
    raise exception 'V1 archive response shape incorrect: %', archive_v1_result;
  end if;
  archived_v1_at := (archive_v1_result ->> 'archived_at')::timestamptz;
  archive_replay := public.checklist_template_archive(v1_template);
  if archive_replay is distinct from archive_v1_result then
    raise exception 'V1 archive replay changed timestamp or shape';
  end if;
  perform set_config('request.jwt.claim.sub', admin2_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin2_id, 'role', 'authenticated')::text, true);
  archive_replay := public.checklist_template_archive(v1_template);
  if archive_replay is distinct from archive_v1_result then
    raise exception 'Same-scope second admin replay changed archive timestamp';
  end if;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  archive_v2_result := public.checklist_template_archive(v2_template);
  if (select count(*) from jsonb_object_keys(archive_v2_result)) <> 2
    or archive_v2_result ->> 'template_id' is distinct from v2_template::text
    or archive_v2_result ->> 'archived_at' is null
    or jsonb_typeof(archive_v2_result -> 'archived_at') is distinct from 'string' then
    raise exception 'V2 archive response shape incorrect: %', archive_v2_result;
  end if;
  archived_v2_at := (archive_v2_result ->> 'archived_at')::timestamptz;
  archive_replay := public.checklist_template_archive(v2_template);
  if archive_replay is distinct from archive_v2_result then
    raise exception 'V2 archive replay changed timestamp or shape';
  end if;

  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  archive_demo_result := public.checklist_template_archive(demo_v2_template);
  if (select count(*) from jsonb_object_keys(archive_demo_result)) <> 2
    or archive_demo_result ->> 'template_id' is distinct from demo_v2_template::text
    or archive_demo_result ->> 'archived_at' is null then
    raise exception 'Demo archive response shape incorrect: %', archive_demo_result;
  end if;
  archived_demo_at := (archive_demo_result ->> 'archived_at')::timestamptz;
  archive_replay := public.checklist_template_archive(demo_v2_template);
  if archive_replay is distinct from archive_demo_result then
    raise exception 'Demo archive replay changed timestamp or shape';
  end if;

  reset role;
  select t.archived_at into stored_archived_at
    from public.checklist_templates t where t.id = v1_template;
  if stored_archived_at is distinct from archived_v1_at then
    raise exception 'Stored v1 archived_at differs from response';
  end if;
  select t.archived_at into stored_archived_at
    from public.checklist_templates t where t.id = v2_template;
  if stored_archived_at is distinct from archived_v2_at then
    raise exception 'Stored v2 archived_at differs from response';
  end if;
  select t.archived_at into stored_archived_at
    from public.checklist_templates t where t.id = demo_v2_template;
  if stored_archived_at is distinct from archived_demo_at then
    raise exception 'Stored demo archived_at differs from response';
  end if;
  if (select archived_at from public.checklist_templates where id = draft_v2_template) is not null
    or (select archived_at from public.checklist_templates where id = draft_v1.template_id) is not null
    or (select archived_at from public.checklist_templates where id = empty_template_id) is not null
    or (select archived_at from public.checklist_templates where id = active_v2_template) is not null then
    raise exception 'Unpublished or unrelated templates were archived';
  end if;
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) into v1_versions_after_archive
    from public.checklist_template_versions v where v.template_id = v1_template;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) into v1_models_after_archive
    from public.checklist_template_answer_models m
    join public.checklist_template_versions v on v.id = m.version_id
    where v.template_id = v1_template;
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) into v2_versions_after_archive
    from public.checklist_template_versions v where v.template_id = v2_template;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) into v2_models_after_archive
    from public.checklist_template_answer_models m
    join public.checklist_template_versions v on v.id = m.version_id
    where v.template_id = v2_template;
  select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) into assignments_after
    from public.checklist_assignments a;
  if v1_versions_after_archive is distinct from v1_versions_before
    or v1_models_after_archive is distinct from v1_models_before
    or v2_versions_after_archive is distinct from v2_versions_before
    or v2_models_after_archive is distinct from v2_models_before
    or assignments_after is distinct from assignments_before then
    raise exception 'Archive modified versions, models or assignments';
  end if;
  if (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
        from public.checklist_template_versions v where v.template_id = draft_v2_template)
      is distinct from draft_v2_versions_before
    or (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb)
        from public.checklist_template_answer_models m
        join public.checklist_template_versions v on v.id = m.version_id
        where v.template_id = draft_v2_template)
      is distinct from draft_v2_models_before
    or (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
        from public.checklist_template_versions v where v.template_id = draft_v1.template_id)
      is distinct from draft_v1_versions_before then
    raise exception 'Rejected draft-only archive modified versions or models';
  end if;

  -- Rule: lifecycle list adds archived_at with identical keys/order/guard and old list stays stable.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  old_list_after := public.checklist_template_v2_list();
  if old_list_after is distinct from old_list_before then
    raise exception 'Old v2 list changed after archive';
  end if;
  if exists (
    select 1 from jsonb_array_elements(old_list_after) e
    where e ? 'archived_at'
      or (select array_agg(k order by k) from jsonb_object_keys(e) as keys(k))
        is distinct from old_keys
  ) then
    raise exception 'Old v2 list shape changed after archive';
  end if;
  lifecycle_after := public.checklist_template_v2_lifecycle_list();
  select coalesce(jsonb_agg(e ->> 'id' order by ord), '[]'::jsonb) into lifecycle_ids
    from jsonb_array_elements(lifecycle_after) with ordinality as t(e, ord);
  select coalesce(jsonb_agg(e ->> 'id' order by ord), '[]'::jsonb) into old_ids
    from jsonb_array_elements(old_list_after) with ordinality as t(e, ord);
  if lifecycle_ids is distinct from old_ids then
    raise exception 'Lifecycle list ordering diverged after archive';
  end if;
  for old_item in select value from jsonb_array_elements(old_list_after) loop
    select value into lifecycle_item from jsonb_array_elements(lifecycle_after) e
      where e.value ->> 'id' = old_item ->> 'id';
    if lifecycle_item is null
      or lifecycle_item - 'archived_at' is distinct from old_item
      or not (lifecycle_item ? 'archived_at') then
      raise exception 'Lifecycle row mismatch after archive for %', old_item ->> 'id';
    end if;
    if old_item ->> 'template_id' = v1_template::text then
      if jsonb_typeof(lifecycle_item -> 'archived_at') is distinct from 'string'
        or (lifecycle_item ->> 'archived_at')::timestamptz is distinct from archived_v1_at then
        raise exception 'V1 lifecycle archived_at incorrect';
      end if;
    elsif old_item ->> 'template_id' = v2_template::text then
      if jsonb_typeof(lifecycle_item -> 'archived_at') is distinct from 'string'
        or (lifecycle_item ->> 'archived_at')::timestamptz is distinct from archived_v2_at then
        raise exception 'V2 lifecycle archived_at incorrect';
      end if;
    else
      if jsonb_typeof(lifecycle_item -> 'archived_at') is distinct from 'null' then
        raise exception 'Unarchived lifecycle row has archived_at';
      end if;
    end if;
  end loop;

  -- Catalog excludes every version of the archived template but keeps active templates.
  catalog_after := public.checklist_assignment_v2_published();
  select array_agg(k order by k) into catalog_keys from jsonb_object_keys(catalog_after -> 0) as keys(k);
  if catalog_keys is distinct from array[
    'answer_schema', 'area', 'id', 'published_at', 'template_id', 'title', 'version'
  ] then
    raise exception 'Assignment catalog row shape changed: %', catalog_keys;
  end if;
  if exists (select 1 from jsonb_array_elements(catalog_after) e
      where e ->> 'template_id' = v2_template::text
        or e ->> 'id' = v2_version_one::text
        or e ->> 'id' = v2_version_two::text)
    or not exists (select 1 from jsonb_array_elements(catalog_after) e where e ->> 'id' = active_v2_id::text)
    or exists (select 1 from jsonb_array_elements(catalog_after) e
      where e ->> 'id' in (v1_version_one::text, v1_version_two::text, draft_v2_id::text, demo_v2_id::text))
    or exists (select 1 from jsonb_array_elements(catalog_after) e where e ? 'archived_at') then
    raise exception 'Assignment catalog after archive is incorrect';
  end if;

  -- Demo admin scope isolation for lifecycle and catalog.
  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  lifecycle_after := public.checklist_template_v2_lifecycle_list();
  if not exists (
      select 1 from jsonb_array_elements(lifecycle_after) e
      where e ->> 'id' = demo_v2_id::text
        and jsonb_typeof(e -> 'archived_at') = 'string'
        and (e ->> 'archived_at')::timestamptz = archived_demo_at
    )
    or exists (
      select 1 from jsonb_array_elements(lifecycle_after) e
      where e ->> 'template_id' in (v1_template::text, v2_template::text, active_v2_template::text)
    ) then
    raise exception 'Demo lifecycle list scope or archived_at incorrect';
  end if;
  catalog_after := public.checklist_assignment_v2_published();
  if exists (
    select 1 from jsonb_array_elements(catalog_after) e
    where e ->> 'id' in (demo_v2_id::text, active_v2_id::text, v2_version_one::text)
  ) then
    raise exception 'Demo assignment catalog exposed archived or real versions';
  end if;

  -- Rule: archived templates reject fresh assignments through both public routes, including stale selections.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_create(v1_version_one, worker_id, date '2026-12-22');
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Archived v1 legacy route accepted or wrong error: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_create(v1_version_two, worker_id, date '2026-12-22');
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Archived v1 second version legacy route mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_create(v2_version_one, worker_id, date '2026-12-22');
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Archived v2 stale legacy route mismatch: % / %', failure_code, failure_message;
  end if;

  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_v2_create(
      v2_version_one, worker_id, date '2026-12-23', stale_key_one
    );
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published versioned checklist version not found.' then
    raise exception 'Archived v2 stale route accepted or wrong error: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_v2_create(
      v2_version_two, worker_id, date '2026-12-23', stale_key_two
    );
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published versioned checklist version not found.' then
    raise exception 'Archived v2 second version route mismatch: % / %', failure_code, failure_message;
  end if;

  -- Existing lane guidance ordering still wins over generic not-found for a legacy version on the v2 route.
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_v2_create(
      v1_version_one, worker_id, date '2026-12-23', stale_key_three
    );
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '55000'
    or failure_message is distinct from 'Legacy checklist versions must use the legacy assignment API.' then
    raise exception 'Archived v1 on v2 route lost legacy guidance ordering: % / %', failure_code, failure_message;
  end if;

  -- Unrelated scopes and archived templates reject cross-scope selection without leaking existence.
  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_v2_create(
      active_v2_id, demo_worker_id, date '2026-12-23', cross_demo_key
    );
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published versioned checklist version not found.' then
    raise exception 'Demo admin assigned real active version: % / %', failure_code, failure_message;
  end if;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_v2_create(
      demo_v2_id, worker_id, date '2026-12-23', cross_real_key
    );
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published versioned checklist version not found.' then
    raise exception 'Real admin assigned demo archived version: % / %', failure_code, failure_message;
  end if;

  reset role;
  select count(*) into assignment_rows_after from public.checklist_assignments;
  select count(*) into receipt_rows_after from public.checklist_assignment_v2_create_receipts;
  if assignment_rows_after <> assignment_rows_before or receipt_rows_after <> receipt_rows_before then
    raise exception 'Rejected fresh assignments left rows or receipts';
  end if;
  if exists (select 1 from public.checklist_assignment_v2_create_receipts r
      where r.creation_key in (
        stale_key_one, stale_key_two, stale_key_three, cross_demo_key, cross_real_key
      )) then
    raise exception 'Rejected fresh assignment keys stored receipts';
  end if;

  -- Rule: exact original idempotent request still replays after archive; payload conflicts stay exact.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  replay_assignment := public.checklist_assignment_v2_create(
    v2_version_one, worker_id, date '2026-12-21', assignment_live_key
  );
  if replay_assignment is distinct from v2_assignment then
    raise exception 'Original idempotent assignment did not replay after archive';
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_v2_create(
      v2_version_one, worker_id, date '2026-12-24', assignment_live_key
    );
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from '22023'
    or failure_message is distinct from 'Creation key was already used with a different assignment request.' then
    raise exception 'Archived template altered receipt conflict ordering: % / %', failure_code, failure_message;
  end if;
  reset role;
  select count(*) into assignment_rows_after from public.checklist_assignments;
  select count(*) into receipt_rows_after from public.checklist_assignment_v2_create_receipts;
  if assignment_rows_after <> assignment_rows_before or receipt_rows_after <> receipt_rows_before then
    raise exception 'Replay or receipt conflict changed rows';
  end if;

  -- Rule: archived pinned assignments keep worker open/submit and admin history contracts.
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not exists (select 1 from public.checklist_inspection_pending() p where p.id = v1_assignment)
    or not exists (select 1 from public.checklist_inspection_v2_pending() p where p.id = v1_assignment)
    or not exists (select 1 from public.checklist_inspection_v2_pending() p where p.id = v2_assignment) then
    raise exception 'Archived pinned assignments disappeared from worker pending';
  end if;
  opened := public.checklist_inspection_open(v1_assignment);
  if (opened ->> 'id')::uuid is distinct from v1_assignment
    or (opened -> 'items') is distinct from '["Uno"]'::jsonb
    or opened ->> 'attempt_id' is not null then
    raise exception 'Legacy worker open failed after archive';
  end if;
  opened := public.checklist_inspection_v2_open(v2_assignment);
  if (opened ->> 'id')::uuid is distinct from v2_assignment
    or (opened ->> 'answer_schema')::integer is distinct from 2
    or opened ->> 'attempt_id' is not null
    or opened ->> 'questions' is null then
    raise exception 'V2 worker open failed after archive';
  end if;
  attempt_v1 := public.checklist_inspection_submit(v1_assignment, v1_answers);
  attempt_v2 := public.checklist_inspection_v2_submit(v2_assignment, v2_answers);
  if attempt_v1 is null or attempt_v2 is null or attempt_v1 = attempt_v2 then
    raise exception 'Worker submission failed against archived template versions';
  end if;
  if exists (select 1 from public.checklist_inspection_pending() p where p.id = v1_assignment)
    or exists (select 1 from public.checklist_inspection_v2_pending() p where p.id in (v1_assignment, v2_assignment)) then
    raise exception 'Submitted archived assignments remained pending';
  end if;
  opened := public.checklist_inspection_open(v1_assignment);
  if (opened ->> 'attempt_id')::uuid is distinct from attempt_v1 then
    raise exception 'Legacy worker could not read back attempt after archive';
  end if;
  opened := public.checklist_inspection_v2_open(v2_assignment);
  if (opened ->> 'attempt_id')::uuid is distinct from attempt_v2
    or (opened ->> 'answer_schema')::integer is distinct from 2 then
    raise exception 'V2 worker could not read back attempt after archive';
  end if;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  if not exists (select 1 from public.checklist_inspection_history() h where h.attempt_id = attempt_v1)
    or exists (select 1 from public.checklist_inspection_history() h where h.attempt_id = attempt_v2) then
    raise exception 'Legacy history contract changed after archive';
  end if;
  if (select count(*) from public.checklist_inspection_history_v2() h
      where h.attempt_id in (attempt_v1, attempt_v2)) <> 2
    or exists (
      select 1 from public.checklist_inspection_history_v2() h
      where h.attempt_id = attempt_v2
        and (h.answer_schema <> 2 or h.template_version_id is distinct from v2_version_one or h.audit_result is null)
    ) then
    raise exception 'V2 history contract changed after archive';
  end if;

  -- Rule: draft maintenance and publication still work on archived templates; new versions stay unassignable.
  v1_archived_draft := public.checklist_template_save_draft(
    v1_template, v1_version_two, 'Archived legacy third', 'premises', '["Uno","Dos","Tres"]'
  );
  v1_version_three := v1_archived_draft.id;
  if v1_archived_draft.version is distinct from 3 or v1_archived_draft.published_at is not null then
    raise exception 'Draft maintenance on archived legacy template failed';
  end if;
  v1_saved := public.checklist_template_publish(v1_template, v1_version_three);
  if v1_saved.published_at is null then
    raise exception 'Publishing new draft on archived legacy template failed';
  end if;
  v2_clone := public.checklist_template_v2_save_draft(
    v2_template, v2_version_two, 'Archived v2 third', 'vehicles', definition, null, null
  );
  v2_version_three := (v2_clone ->> 'id')::uuid;
  v2_archived_revision := (v2_clone ->> 'draft_revision')::uuid;
  if v2_version_three is null or v2_archived_revision is null then
    raise exception 'Draft maintenance on archived v2 template failed';
  end if;
  if public.checklist_template_v2_read(v2_version_three) -> 'answer_model' is distinct from definition then
    raise exception 'Archived v2 draft read failed';
  end if;
  v2_published := public.checklist_template_v2_publish(
    v2_template, v2_version_three, v2_archived_revision
  );
  if v2_published ->> 'published_at' is null or v2_published ->> 'draft_revision' is not null then
    raise exception 'Publishing new draft on archived v2 template failed';
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_create(v1_version_three, worker_id, date '2026-12-25');
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Fresh legacy assignment accepted new archived version: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_v2_create(
      v2_version_three, worker_id, date '2026-12-25', stale_key_one
    );
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published versioned checklist version not found.' then
    raise exception 'Fresh v2 assignment accepted new archived version: % / %', failure_code, failure_message;
  end if;

  archive_replay := public.checklist_template_archive(v1_template);
  if archive_replay is distinct from archive_v1_result then
    raise exception 'Archive timestamp changed after draft maintenance';
  end if;
  archive_replay := public.checklist_template_archive(v2_template);
  if archive_replay is distinct from archive_v2_result then
    raise exception 'V2 archive timestamp changed after draft maintenance';
  end if;
  reset role;
  select t.archived_at into stored_archived_at from public.checklist_templates t where t.id = v1_template;
  if stored_archived_at is distinct from archived_v1_at then
    raise exception 'Legacy draft maintenance changed archived_at';
  end if;
  select t.archived_at into stored_archived_at from public.checklist_templates t where t.id = v2_template;
  if stored_archived_at is distinct from archived_v2_at then
    raise exception 'V2 draft maintenance changed archived_at';
  end if;
  if (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
        from public.checklist_template_versions v
        where v.id in (v1_version_one, v1_version_two))
      is distinct from (
        select coalesce(jsonb_agg(e order by (e ->> 'id')), '[]'::jsonb)
        from jsonb_array_elements(v1_versions_before) e
        where e ->> 'id' in (v1_version_one::text, v1_version_two::text)
      )
    or (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
        from public.checklist_template_versions v
        where v.id in (v2_version_one, v2_version_two))
      is distinct from (
        select coalesce(jsonb_agg(e order by (e ->> 'id')), '[]'::jsonb)
        from jsonb_array_elements(v2_versions_before) e
        where e ->> 'id' in (v2_version_one::text, v2_version_two::text)
      )
    or (select count(*) from public.checklist_template_versions v where v.template_id = v1_template) <> 3
    or (select count(*) from public.checklist_template_versions v where v.template_id = v2_template) <> 3 then
    raise exception 'Archived template version history was not preserved with new versions';
  end if;
  if not exists (select 1 from public.checklist_template_versions v where v.id = v1_version_one)
    or not exists (select 1 from public.checklist_template_versions v where v.id = v1_version_two)
    or not exists (select 1 from public.checklist_template_versions v where v.id = v2_version_one)
    or not exists (select 1 from public.checklist_template_versions v where v.id = v2_version_two) then
    raise exception 'Archive erased an existing template version';
  end if;

  -- Rule: lifecycle/catalog reflect new archived versions while old list keeps exact shape.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  lifecycle_after := public.checklist_template_v2_lifecycle_list();
  if not exists (
      select 1 from jsonb_array_elements(lifecycle_after) e
      where e ->> 'id' = v1_version_three::text
        and jsonb_typeof(e -> 'archived_at') = 'string'
        and (e ->> 'archived_at')::timestamptz = archived_v1_at
    )
    or not exists (
      select 1 from jsonb_array_elements(lifecycle_after) e
      where e ->> 'id' = v2_version_three::text
        and jsonb_typeof(e -> 'archived_at') = 'string'
        and (e ->> 'archived_at')::timestamptz = archived_v2_at
    )
    or (select count(*) from jsonb_array_elements(lifecycle_after) e
        where e ->> 'template_id' = v1_template::text) <> 3
    or (select count(*) from jsonb_array_elements(lifecycle_after) e
        where e ->> 'template_id' = v2_template::text) <> 3 then
    raise exception 'Lifecycle list missed archived versions or timestamp';
  end if;
  catalog_after := public.checklist_assignment_v2_published();
  if exists (select 1 from jsonb_array_elements(catalog_after) e
      where e ->> 'id' in (v2_version_one::text, v2_version_two::text, v2_version_three::text))
    or not exists (select 1 from jsonb_array_elements(catalog_after) e where e ->> 'id' = active_v2_id::text) then
    raise exception 'Catalog leaked newly published archived version or lost active template';
  end if;
  old_list_after := public.checklist_template_v2_list();
  if exists (
    select 1 from jsonb_array_elements(old_list_after) e
    where e ? 'archived_at'
      or (select array_agg(k order by k) from jsonb_object_keys(e) as keys(k))
        is distinct from old_keys
  ) then
    raise exception 'Old v2 list shape changed after archived draft maintenance';
  end if;

  -- Rule: demo archive scope isolation and snapshots show no cross-scope mutation.
  reset role;
  if (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)
        from public.checklist_templates t
        where t.data_scope = 'demo' and t.id <> demo_v2_template)
      is distinct from (
        select coalesce(jsonb_agg(e order by (e ->> 'id')), '[]'::jsonb)
        from jsonb_array_elements(demo_templates_before) e
        where e ->> 'id' <> demo_v2_template::text
      )
    or (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
        from public.checklist_template_versions v
        join public.checklist_templates t on t.id = v.template_id
        where t.data_scope = 'demo')
      is distinct from demo_versions_before
    or (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)
        from public.checklist_assignments a where a.data_scope = 'demo')
      is distinct from demo_assignments_before
    or exists (
      select 1 from public.checklist_templates t
      where t.data_scope = 'demo' and t.id <> demo_v2_template and t.archived_at is not null
    )
    or not exists (
      select 1 from public.checklist_templates t
      where t.id = demo_v2_template and t.data_scope = 'demo'
        and t.archived_at = archived_demo_at
    ) then
    raise exception 'Demo archive leaked across scopes or changed unrelated data';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_assignment_create(v1_version_one, demo_worker_id, date '2026-12-26');
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Demo admin assigned archived real legacy version: % / %', failure_code, failure_message;
  end if;
  failure_code := null; failure_message := null;
  begin
    perform public.checklist_template_archive(active_v2_template);
  exception when others then failure_code := sqlstate; failure_message := sqlerrm; end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Demo admin archived real active template: % / %', failure_code, failure_message;
  end if;
  reset role;
  if (select archived_at from public.checklist_templates where id = active_v2_template) is not null then
    raise exception 'Cross-scope archive changed real template';
  end if;
  if exists (
    select 1 from public.checklist_templates t
    where t.data_scope = 'demo' and t.id <> demo_v2_template and t.archived_at is not null
  ) then
    raise exception 'Demo fixture snapshot changed unexpectedly';
  end if;
end;
$$;

rollback;
