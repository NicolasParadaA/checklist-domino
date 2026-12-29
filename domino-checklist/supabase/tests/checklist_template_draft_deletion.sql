-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_template_draft_deletion.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a2000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'delete-admin@example.test'),
  ('a2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'delete-worker@example.test'),
  ('a2000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'delete-banned@example.test'),
  ('a2000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'delete-deleted@example.test'),
  ('a2000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'delete-demo-admin@example.test');
insert into public.app_profiles (user_id, role) values
  ('a2000000-0000-4000-8000-000000000001', 'admin'),
  ('a2000000-0000-4000-8000-000000000002', 'worker'),
  ('a2000000-0000-4000-8000-000000000003', 'admin'),
  ('a2000000-0000-4000-8000-000000000004', 'admin');
insert into public.app_profiles (user_id, role, data_scope) values
  ('a2000000-0000-4000-8000-000000000005', 'admin', 'demo');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'a2000000-0000-4000-8000-000000000003';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'a2000000-0000-4000-8000-000000000004';

do $$
declare
  admin_id constant uuid := 'a2000000-0000-4000-8000-000000000001';
  worker_id constant uuid := 'a2000000-0000-4000-8000-000000000002';
  banned_id constant uuid := 'a2000000-0000-4000-8000-000000000003';
  deleted_id constant uuid := 'a2000000-0000-4000-8000-000000000004';
  demo_admin_id constant uuid := 'a2000000-0000-4000-8000-000000000005';
  missing_id constant uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  wrong_revision constant uuid := '92000000-0000-4000-8000-000000000099';
  key_sole constant uuid := '93000000-0000-4000-8000-000000000001';
  key_keep constant uuid := '93000000-0000-4000-8000-000000000002';
  key_demo constant uuid := '93000000-0000-4000-8000-000000000003';
  key_assign constant uuid := '93000000-0000-4000-8000-000000000004';
  key_attempt constant uuid := '93000000-0000-4000-8000-000000000005';
  assignment_key constant uuid := '93000000-0000-4000-8000-000000000006';
  definition constant jsonb := jsonb_build_object(
    'default_options', '[
      {"id":"e2000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
      {"id":"e2000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
    ]'::jsonb,
    'questions', '[
      {"id":"f2000000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":80}'::jsonb
  );
  answers constant jsonb := '[{
    "question_id":"f2000000-0000-4000-8000-000000000001",
    "option_id":"e2000000-0000-4000-8000-000000000001",
    "observation":null
  }]'::jsonb;
  sole jsonb;
  sole_template uuid;
  sole_version uuid;
  sole_revision uuid;
  keep_created jsonb;
  keep_template uuid;
  keep_version uuid;
  keep_revision uuid;
  keep_assignment uuid;
  keep_read_before jsonb;
  keep_opened_before jsonb;
  history_before jsonb;
  history_after jsonb;
  later jsonb;
  later_edited jsonb;
  later_version uuid;
  later_revision uuid;
  later_revision_edited uuid;
  legacy public.checklist_template_versions;
  demo jsonb;
  demo_template uuid;
  demo_version uuid;
  demo_revision uuid;
  assign_created jsonb;
  assign_template uuid;
  assign_version uuid;
  assign_revision uuid;
  attempt_created jsonb;
  attempt_template uuid;
  attempt_version uuid;
  attempt_revision uuid;
  list_snapshot jsonb;
  deleted jsonb;
  failure_code text;
  failure_message text;
  actor_id uuid;
  variant integer;
  revision_candidate uuid;
begin
  -- Rule: exact public contract, empty search path, authenticated grant and
  -- authoritative foreign keys around the destructive draft mutation.
  if to_regprocedure('public.checklist_template_v2_delete_draft(uuid,uuid,uuid)') is null then
    raise exception 'Missing feature: public.checklist_template_v2_delete_draft(uuid,uuid,uuid)';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_template_v2_delete_draft(uuid,uuid,uuid)')
      and p.prosecdef
      and p.provolatile = 'v'
      and p.prorettype = 'jsonb'::regtype
      and p.pronargs = 3
      and p.proargnames = array['p_template_id', 'p_version_id', 'p_expected_draft_revision']
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
      and p.proacl is not null
      and not exists (select 1 from unnest(p.proacl) acl where acl::text like '=X%')
  ) or (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'checklist_template_v2_delete_draft') <> 1 then
    raise exception 'Draft deletion function security or contract boundary is incorrect';
  end if;
  if has_function_privilege('anon', 'public.checklist_template_v2_delete_draft(uuid,uuid,uuid)', 'EXECUTE')
    or not has_function_privilege(
      'authenticated', 'public.checklist_template_v2_delete_draft(uuid,uuid,uuid)', 'EXECUTE'
    )
    or has_table_privilege('authenticated', 'public.checklist_template_versions', 'DELETE')
    or has_table_privilege('authenticated', 'public.checklist_template_answer_models', 'SELECT') then
    raise exception 'Draft deletion ACLs are incorrect';
  end if;
  if not exists (
      select 1 from pg_constraint c
      where c.contype = 'f' and c.confdeltype = 'a'
        and c.conrelid = 'public.checklist_assignments'::regclass
        and c.confrelid = 'public.checklist_template_versions'::regclass
    ) or not exists (
      select 1 from pg_constraint c
      where c.contype = 'f' and c.confdeltype = 'a'
        and c.conrelid = 'public.checklist_inspection_attempts'::regclass
        and c.confrelid = 'public.checklist_template_versions'::regclass
    ) or not exists (
      select 1 from pg_constraint c
      where c.contype = 'f' and c.confdeltype = 'a'
        and c.conrelid = 'public.checklist_template_answer_models'::regclass
        and c.confrelid = 'public.checklist_template_versions'::regclass
    ) then
    raise exception 'Draft version foreign keys are not authoritative';
  end if;

  -- Fixtures: sole draft, published template plus later draft, legacy draft,
  -- demo draft and drafts referenced by privileged assignment/attempt rows.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  sole := public.checklist_template_v2_save_draft(
    null, null, 'Sole draft', 'premises', definition, null, key_sole
  );
  sole_template := (sole ->> 'template_id')::uuid;
  sole_version := (sole ->> 'id')::uuid;
  sole_revision := (sole ->> 'draft_revision')::uuid;

  keep_created := public.checklist_template_v2_save_draft(
    null, null, 'Published base', 'premises', definition, null, key_keep
  );
  keep_template := (keep_created ->> 'template_id')::uuid;
  keep_version := (keep_created ->> 'id')::uuid;
  keep_revision := (keep_created ->> 'draft_revision')::uuid;
  perform public.checklist_template_v2_publish(keep_template, keep_version, keep_revision);
  keep_assignment := public.checklist_assignment_v2_create(
    keep_version, worker_id, date '2026-12-21', assignment_key
  );
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  perform public.checklist_inspection_v2_submit(keep_assignment, answers);
  keep_opened_before := public.checklist_inspection_v2_open(keep_assignment);
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);

  later := public.checklist_template_v2_save_draft(
    keep_template, keep_version, 'Later draft', 'premises', definition, null, null
  );
  later_version := (later ->> 'id')::uuid;
  later_revision := (later ->> 'draft_revision')::uuid;
  legacy := public.checklist_template_save_draft(
    null, null, 'Legacy draft', 'premises', '["Uno"]'
  );

  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  demo := public.checklist_template_v2_save_draft(
    null, null, 'Demo draft', 'premises', definition, null, key_demo
  );
  demo_template := (demo ->> 'template_id')::uuid;
  demo_version := (demo ->> 'id')::uuid;
  demo_revision := (demo ->> 'draft_revision')::uuid;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);

  assign_created := public.checklist_template_v2_save_draft(
    null, null, 'Assignment referenced', 'premises', definition, null, key_assign
  );
  assign_template := (assign_created ->> 'template_id')::uuid;
  assign_version := (assign_created ->> 'id')::uuid;
  assign_revision := (assign_created ->> 'draft_revision')::uuid;
  attempt_created := public.checklist_template_v2_save_draft(
    null, null, 'Attempt referenced', 'premises', definition, null, key_attempt
  );
  attempt_template := (attempt_created ->> 'template_id')::uuid;
  attempt_version := (attempt_created ->> 'id')::uuid;
  attempt_revision := (attempt_created ->> 'draft_revision')::uuid;

  reset role;
  insert into public.checklist_assignments
    (template_version_id, worker_id, due_on, title, area, version)
  values (assign_version, worker_id, date '2026-12-22', 'Assignment referenced', 'premises', 1);
  insert into public.checklist_inspection_attempts
    (assignment_id, attempt_no, template_version_id, worker_id, answers)
  values (keep_assignment, 2, attempt_version, worker_id, '[]'::jsonb);
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  keep_read_before := public.checklist_template_v2_read(keep_version);
  select coalesce(jsonb_agg(to_jsonb(h) order by h.attempt_id), '[]'::jsonb) into history_before
    from public.checklist_inspection_history_v2() h;

  -- Guards: non-admin, banned, deleted and embedded actors fail before writes.
  foreach actor_id in array array[worker_id, banned_id, deleted_id] loop
    perform set_config('request.jwt.claim.sub', actor_id::text, true);
    perform set_config('request.jwt.claims',
      json_build_object('sub', actor_id, 'role', 'authenticated')::text, true);
    failure_code := null;
    failure_message := null;
    begin
      perform public.checklist_template_v2_delete_draft(sole_template, sole_version, sole_revision);
    exception when others then
      failure_code := sqlstate;
      failure_message := sqlerrm;
    end;
    if failure_code is distinct from '42501'
      or failure_message is distinct from
        'Only active administrators can manage versioned checklist templates.' then
      raise exception 'Guard rejection mismatch for %: % / %',
        actor_id, failure_code, failure_message;
    end if;
  end loop;
  reset role;
  set local role anon;
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(sole_template, sole_version, sole_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from '42501'
    or coalesce(failure_message, '') not like 'permission denied%' then
    raise exception 'Anon deletion ACL mismatch: % / %', failure_code, failure_message;
  end if;
  reset role;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Cross-scope templates behave as missing for both directions.
  perform set_config('request.jwt.claim.sub', demo_admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin_id, 'role', 'authenticated')::text, true);
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(sole_template, sole_version, sole_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Demo admin deleted real draft mismatch: % / %', failure_code, failure_message;
  end if;
  if public.checklist_template_v2_read(demo_version) is distinct from demo then
    raise exception 'Demo admin rejection changed the demo draft';
  end if;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(demo_template, demo_version, demo_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Real admin deleted demo draft mismatch: % / %', failure_code, failure_message;
  end if;

  -- Missing and mismatched ids, null arguments, wrong revision, schema 1,
  -- published, assignment-referenced and attempt-referenced drafts all reject.
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(missing_id, sole_version, sole_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Missing template deletion mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(keep_template, missing_id, later_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Expected draft version not found.' then
    raise exception 'Missing version deletion mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(sole_template, later_version, later_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Expected draft version not found.' then
    raise exception 'Mismatched id deletion mismatch: % / %', failure_code, failure_message;
  end if;

  for variant in 1..3 loop
    failure_code := null;
    failure_message := null;
    begin
      perform public.checklist_template_v2_delete_draft(
        case when variant = 1 then null else sole_template end,
        case when variant = 2 then null else sole_version end,
        case when variant = 3 then null else sole_revision end
      );
    exception when others then
      failure_code := sqlstate;
      failure_message := sqlerrm;
    end;
    if failure_code is distinct from '22023'
      or failure_message is distinct from 'A template, version and draft revision are required.' then
      raise exception 'Null argument deletion mismatch (%): % / %',
        variant, failure_code, failure_message;
    end if;
  end loop;

  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(sole_template, sole_version, wrong_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from '40001'
    or failure_message is distinct from 'Draft revision changed; reload it first.' then
    raise exception 'Wrong revision deletion mismatch: % / %', failure_code, failure_message;
  end if;

  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(legacy.template_id, legacy.id, wrong_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from '55000'
    or failure_message is distinct from 'Legacy checklist drafts cannot be deleted.' then
    raise exception 'Legacy draft deletion mismatch: % / %', failure_code, failure_message;
  end if;

  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(keep_template, keep_version, keep_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from '40001'
    or failure_message is distinct from 'Template version changed; reload it first.' then
    raise exception 'Published version deletion mismatch: % / %', failure_code, failure_message;
  end if;

  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(
      assign_template, assign_version, assign_revision
    );
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from '23503'
    or failure_message is distinct from 'Referenced checklist versions cannot be deleted.' then
    raise exception 'Assignment-referenced deletion mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(
      attempt_template, attempt_version, attempt_revision
    );
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from '23503'
    or failure_message is distinct from 'Referenced checklist versions cannot be deleted.' then
    raise exception 'Attempt-referenced deletion mismatch: % / %', failure_code, failure_message;
  end if;

  -- Public reads prove every rejected call left drafts, published rows and
  -- history untouched.
  list_snapshot := public.checklist_template_v2_list();
  if public.checklist_template_v2_read(sole_version) is distinct from sole
    or public.checklist_template_v2_read(later_version) is distinct from later
    or public.checklist_template_v2_read(assign_version) is distinct from assign_created
    or public.checklist_template_v2_read(attempt_version) is distinct from attempt_created
    or public.checklist_template_v2_read(keep_version) is distinct from keep_read_before then
    raise exception 'Rejected draft deletions changed readable drafts or published rows';
  end if;
  if (select count(*) from jsonb_array_elements(list_snapshot) e
      where e ->> 'id' in (
        sole_version::text, later_version::text, assign_version::text,
        attempt_version::text, legacy.id::text
      )) <> 5
    or not exists (
      select 1 from jsonb_array_elements(list_snapshot) e
      where e ->> 'id' = legacy.id::text
        and e -> 'answer_schema' = '1'::jsonb
        and e -> 'draft_revision' = 'null'::jsonb
    ) then
    raise exception 'Rejected draft deletions changed the visible template list';
  end if;
  select coalesce(jsonb_agg(to_jsonb(h) order by h.attempt_id), '[]'::jsonb) into history_after
    from public.checklist_inspection_history_v2() h;
  if history_after is distinct from history_before then
    raise exception 'Rejected draft deletions changed inspection history';
  end if;

  -- The exact revision rotates after an edit; old and unrelated revisions fail.
  later_edited := public.checklist_template_v2_save_draft(
    keep_template, later_version, 'Later draft edited', 'premises', definition, later_revision, null
  );
  later_revision_edited := (later_edited ->> 'draft_revision')::uuid;
  if later_revision_edited is null or later_revision_edited = later_revision
    or public.checklist_template_v2_read(later_version) is distinct from later_edited then
    raise exception 'Draft edit did not rotate its revision';
  end if;
  foreach revision_candidate in array array[later_revision, wrong_revision] loop
    failure_code := null;
    failure_message := null;
    begin
      perform public.checklist_template_v2_delete_draft(
        keep_template, later_version, revision_candidate
      );
    exception when others then
      failure_code := sqlstate;
      failure_message := sqlerrm;
    end;
    if failure_code is distinct from '40001'
      or failure_message is distinct from 'Draft revision changed; reload it first.' then
      raise exception 'Stale revision deletion mismatch: % / %', failure_code, failure_message;
    end if;
  end loop;
  if public.checklist_template_v2_read(later_version) is distinct from later_edited then
    raise exception 'Rejected stale revision deletion changed the draft';
  end if;

  -- Deleting a later draft keeps the template root, published version,
  -- assignment and inspection history untouched.
  deleted := public.checklist_template_v2_delete_draft(
    keep_template, later_version, later_revision_edited
  );
  if (select array_agg(k order by k) from jsonb_object_keys(deleted) k)
      is distinct from array['template_id', 'template_removed', 'version_id']
    or deleted ->> 'template_id' is distinct from keep_template::text
    or deleted ->> 'version_id' is distinct from later_version::text
    or deleted -> 'template_removed' is distinct from 'false'::jsonb then
    raise exception 'Later draft deletion response is incorrect: %', deleted;
  end if;
  list_snapshot := public.checklist_template_v2_list();
  if public.checklist_template_v2_read(later_version) is not null
    or public.checklist_template_v2_read(keep_version) is distinct from keep_read_before
    or public.checklist_template_v2_read(sole_version) is distinct from sole then
    raise exception 'Later draft deletion removed the wrong rows';
  end if;
  if exists (
      select 1 from jsonb_array_elements(list_snapshot) e
      where e ->> 'id' = later_version::text
    ) or not exists (
      select 1 from jsonb_array_elements(list_snapshot) e
      where e ->> 'id' = keep_version::text
        and e ->> 'published_at' is not null
        and e -> 'draft_revision' = 'null'::jsonb
    ) then
    raise exception 'Published version or list changed after later draft deletion';
  end if;
  select coalesce(jsonb_agg(to_jsonb(h) order by h.attempt_id), '[]'::jsonb) into history_after
    from public.checklist_inspection_history_v2() h;
  if history_after is distinct from history_before
    or not exists (
      select 1 from jsonb_array_elements(public.checklist_assignment_v2_published()) e
      where e ->> 'id' = keep_version::text
    ) then
    raise exception 'Published history or assignment catalog changed after later draft deletion';
  end if;
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  if public.checklist_inspection_v2_open(keep_assignment) is distinct from keep_opened_before then
    raise exception 'Pinned assignment changed after later draft deletion';
  end if;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(
      keep_template, later_version, later_revision_edited
    );
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Expected draft version not found.' then
    raise exception 'Repeated later draft deletion mismatch: % / %', failure_code, failure_message;
  end if;

  -- Deleting the sole draft removes the empty template root but preserves the
  -- original creation receipt fail-closed behavior and never resurrects it.
  deleted := public.checklist_template_v2_delete_draft(sole_template, sole_version, sole_revision);
  if (select array_agg(k order by k) from jsonb_object_keys(deleted) k)
      is distinct from array['template_id', 'template_removed', 'version_id']
    or deleted ->> 'template_id' is distinct from sole_template::text
    or deleted ->> 'version_id' is distinct from sole_version::text
    or deleted -> 'template_removed' is distinct from 'true'::jsonb then
    raise exception 'Sole draft deletion response is incorrect: %', deleted;
  end if;
  list_snapshot := public.checklist_template_v2_list();
  if public.checklist_template_v2_read(sole_version) is not null
    or exists (
      select 1 from jsonb_array_elements(list_snapshot) e
      where e ->> 'template_id' = sole_template::text
    ) or exists (
      select 1 from jsonb_array_elements(public.checklist_template_v2_lifecycle_list()) e
      where e ->> 'template_id' = sole_template::text
    ) then
    raise exception 'Sole draft removal left visible rows';
  end if;
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_delete_draft(sole_template, sole_version, sole_revision);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002' or failure_message is distinct from 'Template not found.' then
    raise exception 'Repeated sole draft deletion mismatch: % / %', failure_code, failure_message;
  end if;
  failure_code := null;
  failure_message := null;
  begin
    perform public.checklist_template_v2_save_draft(
      null, null, 'Sole draft', 'premises', definition, null, key_sole
    );
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from '22023'
    or failure_message is distinct from 'Creation key was already used with a different request.' then
    raise exception 'Original creation key replay did not fail closed: % / %',
      failure_code, failure_message;
  end if;
  if exists (
    select 1 from jsonb_array_elements(public.checklist_template_v2_list()) e
    where e ->> 'template_id' = sole_template::text
  ) then
    raise exception 'Original creation key replayed resurrected a deleted template';
  end if;
end;
$$;

rollback;
