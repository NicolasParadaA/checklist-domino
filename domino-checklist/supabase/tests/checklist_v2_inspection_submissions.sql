-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_v2_inspection_submissions.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'submit-admin@example.test'),
  ('d0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'submit-worker-a@example.test'),
  ('d0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'submit-worker-b@example.test'),
  ('d0000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'submit-banned@example.test'),
  ('d0000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'submit-deleted@example.test');
insert into public.app_profiles (user_id, role) values
  ('d0000000-0000-4000-8000-000000000001', 'admin'),
  ('d0000000-0000-4000-8000-000000000002', 'worker'),
  ('d0000000-0000-4000-8000-000000000003', 'worker'),
  ('d0000000-0000-4000-8000-000000000004', 'worker'),
  ('d0000000-0000-4000-8000-000000000005', 'worker');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'd0000000-0000-4000-8000-000000000004';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'd0000000-0000-4000-8000-000000000005';

do $$
declare
  admin_id constant uuid := 'd0000000-0000-4000-8000-000000000001';
  worker_a constant uuid := 'd0000000-0000-4000-8000-000000000002';
  worker_b constant uuid := 'd0000000-0000-4000-8000-000000000003';
  banned_id constant uuid := 'd0000000-0000-4000-8000-000000000004';
  deleted_id constant uuid := 'd0000000-0000-4000-8000-000000000005';
  default_options constant jsonb := '[
    {"id":"d1000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"d1000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"},
    {"id":"d1000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
    {"id":"d1000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative","credit":"excluded"}
  ]'::jsonb;
  audit_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"d2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":25},
      {"id":"d2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":25},
      {"id":"d2000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":25},
      {"id":"d2000000-0000-4000-8000-000000000004","prompt":"Señalización","weight":25}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  newer_definition constant jsonb := jsonb_build_object(
    'default_options', '[
      {"id":"d1000000-0000-4000-8000-000000000001","label":"Conforme B","outcome":"favorable","credit":"full"},
      {"id":"d1000000-0000-4000-8000-000000000002","label":"No conforme B","outcome":"unfavorable","credit":"zero"},
      {"id":"d1000000-0000-4000-8000-000000000003","label":"No aplica B","outcome":"not_applicable","credit":"excluded"},
      {"id":"d1000000-0000-4000-8000-000000000004","label":"Informativo B","outcome":"informative","credit":"excluded"}
    ]'::jsonb,
    'questions', '[
      {"id":"d2000000-0000-4000-8000-000000000001","prompt":"Extintor B","weight":10},
      {"id":"d2000000-0000-4000-8000-000000000002","prompt":"Baliza B","weight":10},
      {"id":"d2000000-0000-4000-8000-000000000003","prompt":"Botiquín B","weight":10},
      {"id":"d2000000-0000-4000-8000-000000000004","prompt":"Señalización B","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":50}'::jsonb
  );
  zero_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"d2000000-0000-4000-8000-000000000011","prompt":"Extintor cero","weight":0},
      {"id":"d2000000-0000-4000-8000-000000000012","prompt":"Baliza cero","weight":0}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  disabled_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"d2000000-0000-4000-8000-000000000021","prompt":"Extintor sin auditoría","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":false,"passing_percent":null}'::jsonb
  );
  answers_v2_75 constant jsonb := '[
    {"question_id":"d2000000-0000-4000-8000-000000000002","option_id":"d1000000-0000-4000-8000-000000000001","observation":"Baliza revisada"},
    {"question_id":"d2000000-0000-4000-8000-000000000004","option_id":"d1000000-0000-4000-8000-000000000002","observation":"Falta presión"},
    {"question_id":"d2000000-0000-4000-8000-000000000001","option_id":"d1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"d2000000-0000-4000-8000-000000000003","option_id":"d1000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb;
  expected_audit constant jsonb := '{
    "answers": [
      {"question_id":"d2000000-0000-4000-8000-000000000001","option_id":"d1000000-0000-4000-8000-000000000001","prompt":"Extintor","label":"Conforme","outcome":"favorable","credit":"full","weight":25,"observation":null},
      {"question_id":"d2000000-0000-4000-8000-000000000002","option_id":"d1000000-0000-4000-8000-000000000001","prompt":"Baliza","label":"Conforme","outcome":"favorable","credit":"full","weight":25,"observation":"Baliza revisada"},
      {"question_id":"d2000000-0000-4000-8000-000000000003","option_id":"d1000000-0000-4000-8000-000000000001","prompt":"Botiquín","label":"Conforme","outcome":"favorable","credit":"full","weight":25,"observation":null},
      {"question_id":"d2000000-0000-4000-8000-000000000004","option_id":"d1000000-0000-4000-8000-000000000002","prompt":"Señalización","label":"No conforme","outcome":"unfavorable","credit":"zero","weight":25,"observation":"Falta presión"}
    ],
    "audit": {"earned_points":75,"max_points":100,"passing_percent":75,"percentage":75,"verdict":"passed"}
  }'::jsonb;
  answers_zero constant jsonb := '[
    {"question_id":"d2000000-0000-4000-8000-000000000011","option_id":"d1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"d2000000-0000-4000-8000-000000000012","option_id":"d1000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb;
  expected_zero_answers constant jsonb := '[
    {"question_id":"d2000000-0000-4000-8000-000000000011","option_id":"d1000000-0000-4000-8000-000000000001","prompt":"Extintor cero","label":"Conforme","outcome":"favorable","credit":"full","weight":0,"observation":null},
    {"question_id":"d2000000-0000-4000-8000-000000000012","option_id":"d1000000-0000-4000-8000-000000000001","prompt":"Baliza cero","label":"Conforme","outcome":"favorable","credit":"full","weight":0,"observation":null}
  ]'::jsonb;
  answers_disabled constant jsonb := '[
    {"question_id":"d2000000-0000-4000-8000-000000000021","option_id":"d1000000-0000-4000-8000-000000000001","observation":"Revisado"}
  ]'::jsonb;
  expected_disabled_answers constant jsonb := '[
    {"question_id":"d2000000-0000-4000-8000-000000000021","option_id":"d1000000-0000-4000-8000-000000000001","prompt":"Extintor sin auditoría","label":"Conforme","outcome":"favorable","credit":"full","weight":10,"observation":"Revisado"}
  ]'::jsonb;
  answers_v1_four constant jsonb := '[
    {"result":"conforme","observation":null},{"result":"conforme","observation":null},
    {"result":"conforme","observation":null},{"result":"conforme","observation":null}
  ]'::jsonb;
  template_audit constant uuid := 'd3000000-0000-4000-8000-000000000001';
  template_zero constant uuid := 'd3000000-0000-4000-8000-000000000002';
  template_disabled constant uuid := 'd3000000-0000-4000-8000-000000000003';
  template_unpub constant uuid := 'd3000000-0000-4000-8000-000000000004';
  version_audit constant uuid := 'd4000000-0000-4000-8000-000000000001';
  version_newer constant uuid := 'd4000000-0000-4000-8000-000000000002';
  version_zero constant uuid := 'd4000000-0000-4000-8000-000000000003';
  version_disabled constant uuid := 'd4000000-0000-4000-8000-000000000004';
  version_unpub constant uuid := 'd4000000-0000-4000-8000-000000000005';
  assignment_audit constant uuid := 'd5000000-0000-4000-8000-000000000001';
  assignment_audit_b constant uuid := 'd5000000-0000-4000-8000-000000000002';
  assignment_zero constant uuid := 'd5000000-0000-4000-8000-000000000003';
  assignment_disabled constant uuid := 'd5000000-0000-4000-8000-000000000004';
  assignment_unpub constant uuid := 'd5000000-0000-4000-8000-000000000005';
  saved public.checklist_template_versions;
  version_v1 uuid;
  assignment_v1 uuid;
  attempt_audit uuid;
  attempt_zero uuid;
  attempt_disabled uuid;
  attempt_v1 uuid;
  stored public.checklist_inspection_attempts;
  started_at timestamptz;
  finished_at timestamptz;
  before_attempts jsonb;
  after_attempts jsonb;
  bad_answers jsonb[];
  candidate jsonb;
  role_name text;
  function_source text;
  visible integer;
begin
  -- Supported legacy v1 fixture: only v2 published/assigned state is seeded directly.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  saved := public.checklist_template_save_draft(null, null, 'Legacy check', 'vehicles', '["Baliza"]'::jsonb);
  version_v1 := saved.id;
  perform public.checklist_template_publish(saved.template_id, saved.id);
  assignment_v1 := public.checklist_assignment_create(saved.id, worker_a, date '2020-01-01');
  reset role;

  insert into public.checklist_templates (id) values
    (template_audit), (template_zero), (template_disabled), (template_unpub);
  -- One draft per template: publish each version before adding a newer sibling.
  insert into public.checklist_template_versions
    (id, template_id, version, title, area, items, published_at) values
    (version_audit, template_audit, 1, 'Auditoría', 'premises',
      '["Extintor","Baliza","Botiquín","Señalización"]'::jsonb, null),
    (version_zero, template_zero, 1, 'Cero', 'premises',
      '["Extintor cero","Baliza cero"]'::jsonb, null),
    (version_disabled, template_disabled, 1, 'Sin auditoría', 'premises',
      '["Extintor sin auditoría"]'::jsonb, null),
    (version_unpub, template_unpub, 1, 'Borrador v2', 'premises',
      '["Extintor"]'::jsonb, null);
  insert into public.checklist_template_answer_models (version_id, schema_version, definition) values
    (version_audit, 2, audit_definition),
    (version_zero, 2, zero_definition),
    (version_disabled, 2, disabled_definition),
    (version_unpub, 2, audit_definition);
  update public.checklist_template_versions set published_at = clock_timestamp()
    where id in (version_audit, version_zero, version_disabled);
  insert into public.checklist_template_versions
    (id, template_id, version, title, area, items, published_at) values
    (version_newer, template_audit, 2, 'Auditoría nueva', 'premises',
      '["Extintor B","Baliza B","Botiquín B","Señalización B"]'::jsonb, null);
  insert into public.checklist_template_answer_models (version_id, schema_version, definition) values
    (version_newer, 2, newer_definition);
  update public.checklist_template_versions set published_at = clock_timestamp()
    where id = version_newer;
  insert into public.checklist_assignments
    (id, template_version_id, worker_id, due_on, title, area, version) values
    (assignment_audit, version_audit, worker_a, date '2020-01-05', 'Auditoría', 'premises', 1),
    (assignment_audit_b, version_audit, worker_b, date '2026-12-20', 'Auditoría', 'premises', 1),
    (assignment_zero, version_zero, worker_a, date '2026-12-20', 'Cero', 'premises', 1),
    (assignment_disabled, version_disabled, worker_a, date '2026-12-20', 'Sin auditoría', 'premises', 1),
    (assignment_unpub, version_unpub, worker_a, date '2026-12-20', 'Borrador v2', 'premises', 1);

  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into before_attempts
    from public.checklist_inspection_attempts t;

  -- v2 submit rejects own v1 and unpublished v2 lanes generically; foreign or
  -- missing assignments share the same P0002 before exposing any lane.
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_v2_submit(assignment_v1, answers_v2_75);
    raise exception 'The versioned submit accepted a legacy v1 assignment';
  exception when sqlstate '55000' then
    if sqlerrm is distinct from 'This assignment cannot use this inspection submission API.' then raise; end if;
  end;
  begin
    perform public.checklist_inspection_v2_submit(assignment_unpub, answers_v2_75);
    raise exception 'The versioned submit accepted an unpublished v2 assignment';
  exception when sqlstate '55000' then null; end;
  begin
    perform public.checklist_inspection_v2_submit(assignment_audit_b, answers_v2_75);
    raise exception 'A worker submitted another worker versioned assignment';
  exception when sqlstate 'P0002' then
    if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
  end;
  begin
    perform public.checklist_inspection_v2_submit(gen_random_uuid(), answers_v2_75);
    raise exception 'A worker submitted a missing versioned assignment';
  exception when sqlstate 'P0002' then
    if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
  end;

  -- Legacy v1 shape rejects an owned v2 sidecar after ownership/pinned checks
  -- and before v1 answer validation; other/missing assignments remain P0002.
  begin
    perform public.checklist_inspection_submit(assignment_audit, answers_v1_four);
    raise exception 'The legacy submit accepted an owned v2 assignment';
  exception when sqlstate '55000' then
    if sqlerrm is distinct from 'This assignment cannot use this inspection submission API.' then raise; end if;
  end;
  begin
    perform public.checklist_inspection_submit(assignment_audit, null);
    raise exception 'The legacy submit validated answers before the v2 sidecar gate';
  exception when sqlstate '55000' then null; end;
  begin
    perform public.checklist_inspection_submit(assignment_unpub, answers_v1_four);
    raise exception 'The legacy submit accepted an unpublished v2 sidecar assignment';
  exception when sqlstate '55000' then null; end;
  begin
    perform public.checklist_inspection_submit(assignment_audit_b, answers_v1_four);
    raise exception 'A worker sent another worker v2 assignment through legacy submit';
  exception when sqlstate 'P0002' then
    if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
  end;
  reset role;
  select count(*) into visible from public.checklist_inspection_attempts;
  if visible <> 0 then raise exception 'A rejected wrong-lane submission stored an attempt'; end if;

  -- Live role and auth account are checked before any assignment lookup.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_v2_submit(gen_random_uuid(), answers_v2_75);
    raise exception 'An administrator submitted a versioned inspection';
  exception when sqlstate '42501' then
    if sqlerrm is distinct from 'Only workers can send an inspection.' then raise; end if;
  end;
  reset role;
  foreach role_name in array array[banned_id::text, deleted_id::text] loop
    perform set_config('request.jwt.claim.sub', role_name, true);
    perform set_config('request.jwt.claims', json_build_object('sub', role_name, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform public.checklist_inspection_v2_submit(assignment_audit_b, answers_v2_75);
      raise exception 'A banned or deleted account submitted a versioned inspection (%)', role_name;
    exception when sqlstate '42501' then null; end;
    reset role;
  end loop;
  update public.app_profiles set role = 'admin' where user_id = worker_a;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_v2_submit(assignment_audit, answers_v2_75);
    raise exception 'A worker promoted to administrator submitted a versioned inspection';
  exception when sqlstate '42501' then null; end;
  reset role;
  update public.app_profiles set role = 'worker' where user_id = worker_a;
  set local role anon;
  begin
    perform public.checklist_inspection_v2_submit(assignment_audit, answers_v2_75);
    raise exception 'An anonymous caller reached the versioned submit API';
  exception when sqlstate '42501' then null; end;
  reset role;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into after_attempts
    from public.checklist_inspection_attempts t;
  if after_attempts is distinct from before_attempts then
    raise exception 'Denied worker, role or account calls changed stored attempts';
  end if;

  -- Malformed and forged v2 answers leave the assignment pending; the first
  -- valid submission then stores the authoritative server-evaluated snapshot.
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  bad_answers := array[
    null::jsonb,
    '[]'::jsonb,
    jsonb_set(answers_v2_75, '{0,question_id}', '"d2000000-0000-4000-8000-000000000099"'::jsonb),
    jsonb_set(answers_v2_75, '{0,option_id}', '"d1000000-0000-4000-8000-000000000099"'::jsonb),
    jsonb_set(answers_v2_75, '{0,weight}', '999'::jsonb),
    jsonb_set(answers_v2_75, '{1,observation}', 'null'::jsonb),
    jsonb_set(answers_v2_75, '{3,question_id}', '"D2000000-0000-4000-8000-000000000001"'::jsonb)
  ];
  foreach candidate in array bad_answers loop
    begin
      perform public.checklist_inspection_v2_submit(assignment_audit, candidate);
      raise exception 'A malformed or forged versioned answer list was accepted: %', candidate;
    exception when sqlstate '22023' then null; end;
  end loop;
  reset role;
  if exists (select 1 from public.checklist_inspection_attempts t
    where t.assignment_id = assignment_audit) then
    raise exception 'A rejected versioned submission stored an attempt';
  end if;

  started_at := clock_timestamp();
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  attempt_audit := public.checklist_inspection_v2_submit(assignment_audit, answers_v2_75);
  reset role;
  finished_at := clock_timestamp();
  if attempt_audit is null then raise exception 'Versioned submit returned no id'; end if;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_audit;
  if stored.assignment_id is distinct from assignment_audit
    or stored.attempt_no is distinct from 1
    or stored.template_version_id is distinct from version_audit
    or stored.worker_id is distinct from worker_a
    or stored.status is distinct from 'submitted'
    or stored.answer_schema is distinct from 2
    or stored.answers is distinct from (expected_audit -> 'answers')
    or stored.audit_result is distinct from (expected_audit -> 'audit') then
    raise exception 'Versioned attempt did not store the exact pinned evaluated snapshot: %', to_jsonb(stored);
  end if;
  if stored.submitted_at is null or stored.submitted_at < started_at
    or stored.submitted_at > finished_at
    or stored.submitted_at::date <= date '2020-01-05' then
    raise exception 'Versioned attempt did not store actual server time for a past due date';
  end if;

  -- Repeated valid submissions get the same stable 23505 conflict as v1 and
  -- leave the first attempt unchanged, even with different valid answers.
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into before_attempts
    from public.checklist_inspection_attempts t;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_v2_submit(assignment_audit, answers_v2_75);
    raise exception 'A repeated versioned submission was accepted';
  exception when sqlstate '23505' then
    if sqlerrm is distinct from 'This checklist was already sent.' then raise; end if;
  end;
  begin
    perform public.checklist_inspection_v2_submit(assignment_audit,
      jsonb_set(jsonb_set(answers_v2_75, '{1,option_id}',
        '"d1000000-0000-4000-8000-000000000001"'::jsonb), '{1,observation}', 'null'::jsonb));
    raise exception 'A different versioned repeat overwrote the first attempt';
  exception when sqlstate '23505' then
    if sqlerrm is distinct from 'This checklist was already sent.' then raise; end if;
  end;
  reset role;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into after_attempts
    from public.checklist_inspection_attempts t;
  if after_attempts is distinct from before_attempts then
    raise exception 'Repeated versioned submissions changed stored attempts';
  end if;

  -- Enabled zero-maximum audits persist a numeric/null audit object; disabled
  -- audits translate evaluator JSON null to a SQL null audit_result.
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  attempt_zero := public.checklist_inspection_v2_submit(assignment_zero, answers_zero);
  attempt_disabled := public.checklist_inspection_v2_submit(assignment_disabled, answers_disabled);
  reset role;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_zero;
  if stored.answer_schema is distinct from 2
    or stored.audit_result is distinct from
      '{"earned_points":0,"max_points":0,"passing_percent":75,"percentage":null,"verdict":null}'::jsonb
    or jsonb_typeof(stored.audit_result) is distinct from 'object'
    or stored.answers is distinct from expected_zero_answers then
    raise exception 'Enabled zero-max audit was not persisted as an audit object: %', to_jsonb(stored);
  end if;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_disabled;
  if stored.answer_schema is distinct from 2 or stored.audit_result is not null
    or stored.answers is distinct from expected_disabled_answers then
    raise exception 'Disabled audit did not persist SQL null audit with answers: %', to_jsonb(stored);
  end if;

  -- Legacy v1 submit keeps validation, normalization, duplicate behavior and
  -- stores its attempts with the v1 default schema and null audit result.
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_submit(assignment_v1, '[]'::jsonb);
    raise exception 'Legacy submit accepted an empty v1 answer list';
  exception when sqlstate '22023' then null; end;
  attempt_v1 := public.checklist_inspection_submit(
    assignment_v1, '[{"result":"conforme","observation":"  ok  "}]'::jsonb
  );
  reset role;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_v1;
  if stored.assignment_id is distinct from assignment_v1
    or stored.template_version_id is distinct from version_v1
    or stored.worker_id is distinct from worker_a
    or stored.attempt_no is distinct from 1
    or stored.status is distinct from 'submitted'
    or stored.answer_schema is distinct from 1
    or stored.audit_result is not null
    or stored.answers is distinct from '[{"result":"conforme","observation":"ok"}]'::jsonb then
    raise exception 'Legacy v1 submission behavior or stored shape changed: %', to_jsonb(stored);
  end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into before_attempts
    from public.checklist_inspection_attempts t;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_submit(
      assignment_v1, '[{"result":"conforme","observation":null}]'::jsonb
    );
    raise exception 'A repeated legacy v1 submission was accepted';
  exception when sqlstate '23505' then
    if sqlerrm is distinct from 'This checklist was already sent.' then raise; end if;
  end;
  reset role;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into after_attempts
    from public.checklist_inspection_attempts t;
  if after_attempts is distinct from before_attempts then
    raise exception 'A repeated legacy submission changed stored attempts';
  end if;

  -- Additive schema defaults and constraints reject invalid v1/v2 audit shapes
  -- without changing existing rows.
  if not exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.checklist_inspection_attempts'::regclass
      and a.attname = 'answer_schema' and a.atttypid = 'smallint'::regtype
      and a.attnotnull and a.atthasdef
  ) or not exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.checklist_inspection_attempts'::regclass
      and a.attname = 'audit_result' and a.atttypid = 'jsonb'::regtype
      and not a.attnotnull
  ) then
    raise exception 'Attempt answer_schema or audit_result column shape changed';
  end if;
  bad_answers := array[
    '{"schema":3}'::jsonb,
    '{"schema":1,"audit":{}}'::jsonb,
    '{"schema":1,"audit":null}'::jsonb,
    '{"schema":2,"audit":null}'::jsonb,
    '{"schema":2,"audit":[]}'::jsonb,
    '{"schema":2,"audit":7}'::jsonb
  ];
  foreach candidate in array bad_answers loop
    begin
      insert into public.checklist_inspection_attempts
        (assignment_id, attempt_no, template_version_id, worker_id, answers,
         answer_schema, audit_result)
      values
        (assignment_audit_b, 1, version_audit, worker_b, '[]'::jsonb,
         (candidate ->> 'schema')::smallint, candidate -> 'audit');
      raise exception 'An invalid answer_schema/audit_result shape was stored: %', candidate;
    exception when sqlstate '23514' then null; end;
  end loop;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into after_attempts
    from public.checklist_inspection_attempts t;
  if after_attempts is distinct from before_attempts then
    raise exception 'Rejected schema shapes changed stored attempts';
  end if;

  -- No client role can read or write the attempts table directly; ACLs expose
  -- only the two authenticated submission RPCs and never the evaluator.
  foreach role_name in array array['anon', 'authenticated'] loop
    execute format('set local role %I', role_name);
    begin
      perform count(*) from public.checklist_inspection_attempts;
      raise exception 'Role % read attempts directly', role_name;
    exception when sqlstate '42501' then null; end;
    begin
      insert into public.checklist_inspection_attempts
        (assignment_id, attempt_no, template_version_id, worker_id, answers)
      values (assignment_audit_b, 1, version_audit, worker_b, '[]'::jsonb);
      raise exception 'Role % inserted an attempt directly', role_name;
    exception when sqlstate '42501' then null; end;
    begin
      update public.checklist_inspection_attempts t set answers = '[]'::jsonb where t.id = attempt_audit;
      raise exception 'Role % updated an attempt directly', role_name;
    exception when sqlstate '42501' then null; end;
    begin
      delete from public.checklist_inspection_attempts t where t.id = attempt_audit;
      raise exception 'Role % deleted an attempt directly', role_name;
    exception when sqlstate '42501' then null; end;
    execute 'reset role';
  end loop;
  if not has_function_privilege('authenticated', 'public.checklist_inspection_v2_submit(uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_inspection_v2_submit(uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_inspection_submit(uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_inspection_submit(uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.checklist_inspection_v2_evaluate(jsonb,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_inspection_v2_evaluate(jsonb,jsonb)', 'EXECUTE') then
    raise exception 'Submission or evaluator grants are not authenticated-only';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_v2_submit(uuid,jsonb)')
      and p.prosecdef and p.prorettype = 'uuid'::regtype and p.pronargs = 2
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_submit(uuid,jsonb)')
      and p.prosecdef and p.prorettype = 'uuid'::regtype and p.pronargs = 2
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'Submission functions are not security definer with an empty search path';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'checklist_inspection_submit', 'checklist_inspection_v2_submit'
      )) <> 2 then
    raise exception 'Inspection submission functions have unexpected overloads';
  end if;
  if not (select c.relrowsecurity from pg_class c
      where c.oid = 'public.checklist_inspection_attempts'::regclass) then
    raise exception 'Inspection attempts lost row level security';
  end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into after_attempts
    from public.checklist_inspection_attempts t;
  if after_attempts is distinct from before_attempts then
    raise exception 'Denied direct client operations changed stored attempts';
  end if;

  -- Single-session tests cannot prove a live two-session race; inspect the
  -- source-level FOR UPDATE lock and the existing unique arbiter instead.
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.checklist_inspection_attempts'::regclass
      and c.contype = 'u'
      and (
        select array_agg(a.attname::text order by k.ord)
        from unnest(c.conkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
      ) = array['assignment_id', 'attempt_no']::text[]
  ) then
    raise exception 'The existing (assignment_id, attempt_no) unique arbiter is missing';
  end if;
  select p.prosrc into function_source from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_v2_submit(uuid,jsonb)');
  if function_source !~*
    'from public\.checklist_assignments a\s+where a\.id = p_assignment_id and a\.worker_id = auth\.uid\(\)\s+for update' then
    raise exception 'Versioned submission does not lock the owned assignment row for update';
  end if;
end;
$$;

rollback;
