-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_v2_inspection_history.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('e0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'v2-history-admin@example.test'),
  ('e0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'v2-history-worker-a@example.test'),
  ('e0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'v2-history-worker-b@example.test'),
  ('e0000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'v2-history-banned@example.test'),
  ('e0000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'v2-history-deleted@example.test');
insert into public.app_profiles (user_id, role) values
  ('e0000000-0000-4000-8000-000000000001', 'admin'),
  ('e0000000-0000-4000-8000-000000000002', 'worker'),
  ('e0000000-0000-4000-8000-000000000003', 'worker'),
  ('e0000000-0000-4000-8000-000000000004', 'worker'),
  ('e0000000-0000-4000-8000-000000000005', 'worker');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'e0000000-0000-4000-8000-000000000004';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'e0000000-0000-4000-8000-000000000005';

do $$
declare
  admin_id constant uuid := 'e0000000-0000-4000-8000-000000000001';
  worker_a constant uuid := 'e0000000-0000-4000-8000-000000000002';
  worker_b constant uuid := 'e0000000-0000-4000-8000-000000000003';
  items_v1 constant jsonb := '["Baliza","Cinturón y hebilla"]';
  answers_v1_raw constant jsonb := '[{"result":"conforme","observation":"  ok  "},{"result":"no_conforme","observation":"Hebilla vencida"}]';
  answers_v1 constant jsonb := '[{"result":"conforme","observation":"ok"},{"result":"no_conforme","observation":"Hebilla vencida"}]';
  default_options constant jsonb := '[
    {"id":"e1000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"e1000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"},
    {"id":"e1000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
    {"id":"e1000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative","credit":"excluded"}
  ]'::jsonb;
  audit_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"e2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":25},
      {"id":"e2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":25},
      {"id":"e2000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":25},
      {"id":"e2000000-0000-4000-8000-000000000004","prompt":"Señalización","weight":25}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  zero_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"e2000000-0000-4000-8000-000000000011","prompt":"Extintor cero","weight":0},
      {"id":"e2000000-0000-4000-8000-000000000012","prompt":"Baliza cero","weight":0}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  disabled_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"e2000000-0000-4000-8000-000000000021","prompt":"Extintor sin auditoría","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":false,"passing_percent":null}'::jsonb
  );
  audit_items constant jsonb := '["Extintor","Baliza","Botiquín","Señalización"]';
  answers_audit constant jsonb := '[
    {"question_id":"e2000000-0000-4000-8000-000000000002","option_id":"e1000000-0000-4000-8000-000000000002","observation":"  Falta presión  "},
    {"question_id":"e2000000-0000-4000-8000-000000000004","option_id":"e1000000-0000-4000-8000-000000000004","observation":"Revisado"},
    {"question_id":"e2000000-0000-4000-8000-000000000001","option_id":"e1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"e2000000-0000-4000-8000-000000000003","option_id":"e1000000-0000-4000-8000-000000000003","observation":null}
  ]'::jsonb;
  expected_audit_answers constant jsonb := '[
    {"question_id":"e2000000-0000-4000-8000-000000000001","option_id":"e1000000-0000-4000-8000-000000000001","prompt":"Extintor","label":"Conforme","outcome":"favorable","credit":"full","weight":25,"observation":null},
    {"question_id":"e2000000-0000-4000-8000-000000000002","option_id":"e1000000-0000-4000-8000-000000000002","prompt":"Baliza","label":"No conforme","outcome":"unfavorable","credit":"zero","weight":25,"observation":"  Falta presión  "},
    {"question_id":"e2000000-0000-4000-8000-000000000003","option_id":"e1000000-0000-4000-8000-000000000003","prompt":"Botiquín","label":"No aplica","outcome":"not_applicable","credit":"excluded","weight":25,"observation":null},
    {"question_id":"e2000000-0000-4000-8000-000000000004","option_id":"e1000000-0000-4000-8000-000000000004","prompt":"Señalización","label":"Informativo","outcome":"informative","credit":"excluded","weight":25,"observation":"Revisado"}
  ]'::jsonb;
  expected_audit constant jsonb := '{"earned_points":25,"max_points":50,"passing_percent":75,"percentage":50,"verdict":"failed"}';
  answers_zero constant jsonb := '[
    {"question_id":"e2000000-0000-4000-8000-000000000011","option_id":"e1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"e2000000-0000-4000-8000-000000000012","option_id":"e1000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb;
  expected_zero_answers constant jsonb := '[
    {"question_id":"e2000000-0000-4000-8000-000000000011","option_id":"e1000000-0000-4000-8000-000000000001","prompt":"Extintor cero","label":"Conforme","outcome":"favorable","credit":"full","weight":0,"observation":null},
    {"question_id":"e2000000-0000-4000-8000-000000000012","option_id":"e1000000-0000-4000-8000-000000000001","prompt":"Baliza cero","label":"Conforme","outcome":"favorable","credit":"full","weight":0,"observation":null}
  ]'::jsonb;
  expected_zero_audit constant jsonb := '{"earned_points":0,"max_points":0,"passing_percent":75,"percentage":null,"verdict":null}';
  answers_disabled constant jsonb := '[
    {"question_id":"e2000000-0000-4000-8000-000000000021","option_id":"e1000000-0000-4000-8000-000000000001","observation":"Revisado"}
  ]'::jsonb;
  expected_disabled_answers constant jsonb := '[
    {"question_id":"e2000000-0000-4000-8000-000000000021","option_id":"e1000000-0000-4000-8000-000000000001","prompt":"Extintor sin auditoría","label":"Conforme","outcome":"favorable","credit":"full","weight":10,"observation":"Revisado"}
  ]'::jsonb;
  template_audit constant uuid := 'e3000000-0000-4000-8000-000000000001';
  template_zero constant uuid := 'e3000000-0000-4000-8000-000000000002';
  template_disabled constant uuid := 'e3000000-0000-4000-8000-000000000003';
  version_audit constant uuid := 'e4000000-0000-4000-8000-000000000001';
  version_zero constant uuid := 'e4000000-0000-4000-8000-000000000002';
  version_disabled constant uuid := 'e4000000-0000-4000-8000-000000000003';
  assignment_audit constant uuid := 'e5000000-0000-4000-8000-000000000001';
  assignment_zero constant uuid := 'e5000000-0000-4000-8000-000000000002';
  assignment_disabled constant uuid := 'e5000000-0000-4000-8000-000000000003';
  time_08 constant timestamptz := '2026-12-10 08:00:00+00';
  time_09 constant timestamptz := '2026-12-10 09:00:00+00';
  time_10 constant timestamptz := '2026-12-10 10:00:00+00';
  time_11 constant timestamptz := '2026-12-10 11:00:00+00';
  saved public.checklist_template_versions;
  version_v1 uuid;
  assignment_v1_a uuid;
  assignment_v1_b uuid;
  attempt_v1_a uuid;
  attempt_v1_b uuid;
  attempt_v2_audit uuid;
  attempt_v2_zero uuid;
  attempt_v2_disabled uuid;
  tie_first uuid;
  tie_second uuid;
  stored public.checklist_inspection_attempts;
  h record;
  snapshot jsonb;
  snapshot_legacy jsonb;
  result_shape text;
  denial text;
  visible bigint;
begin
  -- Supported legacy v1 fixtures through the public submit endpoint.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  saved := public.checklist_template_save_draft(null, null, 'Montacargas', 'vehicles', items_v1);
  version_v1 := saved.id;
  perform public.checklist_template_publish(saved.template_id, saved.id);
  assignment_v1_a := public.checklist_assignment_create(saved.id, worker_a, date '2020-01-02');
  assignment_v1_b := public.checklist_assignment_create(saved.id, worker_b, date '2020-01-03');
  reset role;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  set local role authenticated;
  attempt_v1_a := public.checklist_inspection_submit(assignment_v1_a, answers_v1_raw);
  reset role;
  perform set_config('request.jwt.claim.sub', worker_b::text, true);
  set local role authenticated;
  attempt_v1_b := public.checklist_inspection_submit(assignment_v1_b, answers_v1_raw);
  reset role;

  -- Private fixture setup for the published v2 assignments (no public publish/assign API).
  insert into public.checklist_templates (id) values (template_audit), (template_zero), (template_disabled);
  insert into public.checklist_template_versions
    (id, template_id, version, title, area, items, published_at) values
    (version_audit, template_audit, 1, 'Auditoría', 'vehicles', audit_items, null),
    (version_zero, template_zero, 1, 'Cero', 'premises', '["Extintor cero","Baliza cero"]'::jsonb, null),
    (version_disabled, template_disabled, 1, 'Sin auditoría', 'prevention', '["Extintor sin auditoría"]'::jsonb, null);
  insert into public.checklist_template_answer_models (version_id, schema_version, definition) values
    (version_audit, 2, audit_definition),
    (version_zero, 2, zero_definition),
    (version_disabled, 2, disabled_definition);
  update public.checklist_template_versions set published_at = clock_timestamp()
    where id in (version_audit, version_zero, version_disabled);
  insert into public.checklist_assignments
    (id, template_version_id, worker_id, due_on, title, area, version) values
    (assignment_audit, version_audit, worker_a, date '2026-12-20', 'Auditoría', 'vehicles', 1),
    (assignment_zero, version_zero, worker_b, date '2026-12-20', 'Cero', 'premises', 1),
    (assignment_disabled, version_disabled, worker_a, date '2026-12-20', 'Sin auditoría', 'prevention', 1);
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  set local role authenticated;
  attempt_v2_audit := public.checklist_inspection_v2_submit(assignment_audit, answers_audit);
  attempt_v2_disabled := public.checklist_inspection_v2_submit(assignment_disabled, answers_disabled);
  reset role;
  perform set_config('request.jwt.claim.sub', worker_b::text, true);
  set local role authenticated;
  attempt_v2_zero := public.checklist_inspection_v2_submit(assignment_zero, answers_zero);
  reset role;
  if attempt_v1_a is null or attempt_v1_b is null or attempt_v2_audit is null
    or attempt_v2_zero is null or attempt_v2_disabled is null then
    raise exception 'Fixture submissions did not return attempt ids';
  end if;

  -- Deterministic timestamps, a strict id tie at time_10 and a later mutable
  -- template item source prove history uses stored attempt snapshots.
  update public.checklist_inspection_attempts t
    set submitted_at = case t.id
      when attempt_v1_a then time_08
      when attempt_v2_zero then time_09
      when attempt_v1_b then time_10
      when attempt_v2_audit then time_10
      when attempt_v2_disabled then time_11
    end
    where t.id in (attempt_v1_a, attempt_v1_b, attempt_v2_audit, attempt_v2_zero, attempt_v2_disabled);
  update public.checklist_template_versions set items = '["Mutado"]'::jsonb where id = version_audit;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_v2_audit;
  if attempt_v1_b > attempt_v2_audit then
    tie_first := attempt_v1_b;
    tie_second := attempt_v2_audit;
  else
    tie_first := attempt_v2_audit;
    tie_second := attempt_v1_b;
  end if;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;

  -- Mixed v2 history: order, tie, half-open ranges, area/worker filters.
  if array(select v.attempt_id from public.checklist_inspection_history_v2() v)
    is distinct from array[attempt_v2_disabled, tie_first, tie_second, attempt_v2_zero, attempt_v1_a] then
    raise exception 'Mixed history order, id tie-break or ledger contents changed';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_area => 'vehicles') v)
    is distinct from array[tie_first, tie_second, attempt_v1_a] then
    raise exception 'Area filter did not return mixed vehicles attempts newest first';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_area => 'premises') v)
    is distinct from array[attempt_v2_zero] then
    raise exception 'Premises filter did not isolate the v2 zero-max attempt';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_area => 'prevention') v)
    is distinct from array[attempt_v2_disabled] then
    raise exception 'Prevention filter did not isolate the disabled-audit attempt';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_from => time_10) v)
    is distinct from array[attempt_v2_disabled, tie_first, tie_second] then
    raise exception 'Lower range boundary must include attempts at that instant';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_to => time_10) v)
    is distinct from array[attempt_v2_zero, attempt_v1_a] then
    raise exception 'Upper range boundary must exclude attempts at that instant';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_from => time_10, p_to => time_11) v)
    is distinct from array[tie_first, tie_second] then
    raise exception 'Half-open range did not exclude the upper boundary';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_worker_id => worker_b) v)
    is distinct from array[attempt_v1_b, attempt_v2_zero] then
    raise exception 'Worker filter did not isolate mixed worker attempts';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2(p_worker_id => worker_a) v)
    is distinct from array[attempt_v2_disabled, attempt_v2_audit, attempt_v1_a] then
    raise exception 'Worker filter did not isolate administrator target worker';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2('vehicles', time_10, time_11, worker_a) v)
    is distinct from array[attempt_v2_audit] then
    raise exception 'Combined filters did not preserve the exact v2 attempt';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history_v2() v
      where v.attempt_id = attempt_v2_audit) is distinct from array[attempt_v2_audit] then
    raise exception 'Exact attempt_id filter did not return only the selected v2 attempt';
  end if;

  -- Legacy v2-lane shape: v1 rows keep the exact old items/answers with
  -- answer_schema 1 and SQL null audit; v2 rows come from stored snapshots.
  select * into strict h from public.checklist_inspection_history_v2('vehicles', time_10, time_11, worker_b);
  if h.worker_id is distinct from worker_b or h.assignment_id is distinct from assignment_v1_b
    or h.attempt_id is distinct from attempt_v1_b or h.attempt_no is distinct from 1
    or h.template_version_id is distinct from version_v1 or h.title is distinct from 'Montacargas'
    or h.area is distinct from 'vehicles' or h.version is distinct from 1
    or h.items is distinct from items_v1 or h.answers is distinct from answers_v1
    or h.status is distinct from 'submitted' or h.submitted_at is distinct from time_10
    or h.answer_schema is distinct from 1 or h.audit_result is not null then
    raise exception 'v2 history changed the legacy v1 row shape or values';
  end if;
  if (select count(*) from jsonb_object_keys(to_jsonb(h))) <> 14
    or not (to_jsonb(h) ?& array['worker_id','assignment_id','attempt_id','attempt_no',
      'template_version_id','title','area','version','items','answers','status','submitted_at',
      'answer_schema','audit_result']) then
    raise exception 'v2 history return columns changed';
  end if;

  select * into strict h from public.checklist_inspection_history_v2('vehicles', time_10, time_11, worker_a);
  if h.worker_id is distinct from worker_a or h.assignment_id is distinct from assignment_audit
    or h.attempt_id is distinct from attempt_v2_audit or h.attempt_no is distinct from 1
    or h.template_version_id is distinct from version_audit or h.title is distinct from 'Auditoría'
    or h.area is distinct from 'vehicles' or h.version is distinct from 1
    or h.items is distinct from audit_items
    or h.answers is distinct from expected_audit_answers
    or h.answers is distinct from stored.answers
    or h.status is distinct from 'submitted' or h.submitted_at is distinct from time_10
    or h.answer_schema is distinct from 2
    or h.answer_schema is distinct from stored.answer_schema
    or h.audit_result is distinct from expected_audit
    or h.audit_result is distinct from stored.audit_result then
    raise exception 'v2 audit row did not expose exact stored prompts, labels, outcomes, observations, weights or verdict';
  end if;

  select * into strict h from public.checklist_inspection_history_v2('premises');
  if h.worker_id is distinct from worker_b or h.assignment_id is distinct from assignment_zero
    or h.attempt_id is distinct from attempt_v2_zero or h.template_version_id is distinct from version_zero
    or h.title is distinct from 'Cero' or h.area is distinct from 'premises' or h.version is distinct from 1
    or h.items is distinct from '["Extintor cero","Baliza cero"]'::jsonb
    or h.answers is distinct from expected_zero_answers
    or h.answer_schema is distinct from 2
    or h.audit_result is null
    or h.audit_result is distinct from expected_zero_audit
    or jsonb_typeof(h.audit_result) is distinct from 'object' then
    raise exception 'Enabled zero-max audit did not return its stored audit object';
  end if;

  select * into strict h from public.checklist_inspection_history_v2('prevention');
  if h.worker_id is distinct from worker_a or h.assignment_id is distinct from assignment_disabled
    or h.attempt_id is distinct from attempt_v2_disabled or h.template_version_id is distinct from version_disabled
    or h.title is distinct from 'Sin auditoría' or h.area is distinct from 'prevention'
    or h.version is distinct from 1
    or h.items is distinct from '["Extintor sin auditoría"]'::jsonb
    or h.answers is distinct from expected_disabled_answers
    or h.answer_schema is distinct from 2 or h.audit_result is not null then
    raise exception 'Disabled audit did not return SQL null audit_result with its stored answers';
  end if;

  -- Legacy history keeps the old v1-only ledger, order, filters and shape.
  if array(select v.attempt_id from public.checklist_inspection_history() v)
    is distinct from array[attempt_v1_b, attempt_v1_a] then
    raise exception 'Legacy history did not hide v2 attempts or preserve v1 order';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_area => 'vehicles') v)
    is distinct from array[attempt_v1_b, attempt_v1_a] then
    raise exception 'Legacy area filter changed for v1 attempts';
  end if;
  if exists (select 1 from public.checklist_inspection_history(p_area => 'premises') v)
    or exists (select 1 from public.checklist_inspection_history(p_area => 'prevention') v) then
    raise exception 'Legacy history exposed v2-only areas';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_from => time_10) v)
    is distinct from array[attempt_v1_b] then
    raise exception 'Legacy lower range filter exposed v2 rows or changed v1 inclusion';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_to => time_10) v)
    is distinct from array[attempt_v1_a] then
    raise exception 'Legacy upper range filter exposed v2 rows or changed v1 exclusion';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_worker_id => worker_b) v)
    is distinct from array[attempt_v1_b] then
    raise exception 'Legacy worker filter exposed v2 or changed v1 isolation';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history('vehicles', time_10, time_11, worker_b) v)
    is distinct from array[attempt_v1_b] then
    raise exception 'Legacy combined filter changed for v1 attempts';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history() v
      where v.attempt_id = attempt_v1_b) is distinct from array[attempt_v1_b]
    or exists (select 1 from public.checklist_inspection_history() v where v.attempt_id = attempt_v2_audit) then
    raise exception 'Legacy exact attempt_id filter changed or exposed v2';
  end if;
  select * into strict h from public.checklist_inspection_history('vehicles', time_10, time_11, worker_b);
  if h.worker_id is distinct from worker_b or h.assignment_id is distinct from assignment_v1_b
    or h.attempt_id is distinct from attempt_v1_b or h.attempt_no is distinct from 1
    or h.template_version_id is distinct from version_v1 or h.title is distinct from 'Montacargas'
    or h.area is distinct from 'vehicles' or h.version is distinct from 1
    or h.items is distinct from items_v1 or h.answers is distinct from answers_v1
    or h.status is distinct from 'submitted' or h.submitted_at is distinct from time_10 then
    raise exception 'Legacy history row shape or v1 values changed';
  end if;
  if (select count(*) from jsonb_object_keys(to_jsonb(h))) <> 12
    or to_jsonb(h) ? 'answer_schema' or to_jsonb(h) ? 'audit_result' then
    raise exception 'Legacy history return shape changed';
  end if;

  select jsonb_agg(to_jsonb(v) order by v.submitted_at desc, v.attempt_id desc) into snapshot
    from public.checklist_inspection_history_v2() v;
  select jsonb_agg(to_jsonb(v) order by v.submitted_at desc, v.attempt_id desc) into snapshot_legacy
    from public.checklist_inspection_history() v;
  reset role;

  -- ACLs, catalog properties and the exact ordered return table.
  if has_function_privilege('anon', 'public.checklist_inspection_history_v2(text,timestamptz,timestamptz,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_inspection_history_v2(text,timestamptz,timestamptz,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_inspection_history(text,timestamptz,timestamptz,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_inspection_history(text,timestamptz,timestamptz,uuid)', 'EXECUTE') then
    raise exception 'History functions must be authenticated-only';
  end if;
  if has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'SELECT')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'UPDATE')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'DELETE')
    or has_table_privilege('anon', 'public.checklist_inspection_attempts', 'SELECT') then
    raise exception 'History must not grant direct attempt table access';
  end if;
  if (select count(*) from pg_proc p
      where p.oid in (
        to_regprocedure('public.checklist_inspection_history(text,timestamptz,timestamptz,uuid)'),
        to_regprocedure('public.checklist_inspection_history_v2(text,timestamptz,timestamptz,uuid)')
      )
      and p.prosecdef and p.provolatile = 's' and p.pronargs = 4 and p.pronargdefaults = 4
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = '') <> 2 then
    raise exception 'History functions must be stable security definers with an empty search path';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('checklist_inspection_history', 'checklist_inspection_history_v2')) <> 2 then
    raise exception 'History functions have unexpected overloads';
  end if;
  select pg_get_function_result(p.oid) into result_shape from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_history_v2(text,timestamptz,timestamptz,uuid)');
  if result_shape is null
    or regexp_replace(result_shape, '\s+', ' ', 'g') is distinct from
      'TABLE(worker_id uuid, assignment_id uuid, attempt_id uuid, attempt_no integer, template_version_id uuid, title text, area text, version integer, items jsonb, answers jsonb, status text, submitted_at timestamp with time zone, answer_schema smallint, audit_result jsonb)' then
    raise exception 'Versioned history return shape is not the ordered dual-lane table: %', result_shape;
  end if;

  set local role anon;
  begin
    perform * from public.checklist_inspection_history_v2();
    raise exception 'An anonymous caller could read versioned inspection history';
  exception when insufficient_privilege then null;
  end;
  reset role;

  foreach denial in array array['worker', 'profile', 'banned', 'deleted'] loop
    case denial
      when 'worker' then update public.app_profiles set role = 'worker' where user_id = admin_id;
      when 'profile' then delete from public.app_profiles where user_id = admin_id;
      when 'banned' then update auth.users set banned_until = clock_timestamp() + interval '1 hour' where id = admin_id;
      when 'deleted' then update auth.users set deleted_at = clock_timestamp() where id = admin_id;
    end case;
    perform set_config('request.jwt.claim.sub', admin_id::text, true);
    set local role authenticated;
    begin
      select count(*) into visible from public.checklist_inspection_history_v2();
      raise exception 'An ineligible authenticated caller counted versioned history: %', denial;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only administrators can read inspection history.' then raise; end if;
    end;
    begin
      perform * from public.checklist_inspection_history();
      raise exception 'An ineligible authenticated caller read legacy history: %', denial;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only administrators can read inspection history.' then raise; end if;
    end;
    reset role;
    insert into public.app_profiles (user_id, role) values (admin_id, 'admin')
      on conflict (user_id) do update set role = 'admin';
    update auth.users set banned_until = null, deleted_at = null where id = admin_id;
  end loop;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  if (select jsonb_agg(to_jsonb(v) order by v.submitted_at desc, v.attempt_id desc)
      from public.checklist_inspection_history_v2() v) is distinct from snapshot then
    raise exception 'Denied calls changed the versioned history visible to an eligible administrator';
  end if;
  if (select jsonb_agg(to_jsonb(v) order by v.submitted_at desc, v.attempt_id desc)
      from public.checklist_inspection_history() v) is distinct from snapshot_legacy then
    raise exception 'Denied calls changed the legacy history visible to an eligible administrator';
  end if;
  reset role;
end;
$$;

rollback;
