-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_v2_worker_reads.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('e0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'reads2-admin@example.test'),
  ('e0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'reads2-worker-a@example.test'),
  ('e0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'reads2-worker-b@example.test'),
  ('e0000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'reads2-banned@example.test'),
  ('e0000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'reads2-deleted@example.test');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'e0000000-0000-4000-8000-000000000004';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'e0000000-0000-4000-8000-000000000005';
insert into public.app_profiles (user_id, role) values
  ('e0000000-0000-4000-8000-000000000001', 'admin'),
  ('e0000000-0000-4000-8000-000000000002', 'worker'),
  ('e0000000-0000-4000-8000-000000000003', 'worker'),
  ('e0000000-0000-4000-8000-000000000004', 'worker'),
  ('e0000000-0000-4000-8000-000000000005', 'worker');

do $$
declare
  admin_id constant uuid := 'e0000000-0000-4000-8000-000000000001';
  worker_a constant uuid := 'e0000000-0000-4000-8000-000000000002';
  worker_b constant uuid := 'e0000000-0000-4000-8000-000000000003';
  banned_id constant uuid := 'e0000000-0000-4000-8000-000000000004';
  deleted_id constant uuid := 'e0000000-0000-4000-8000-000000000005';
  default_options constant jsonb := '[
    {"id":"E6000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"e6000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"},
    {"id":"e6000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
    {"id":"e6000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative","credit":"excluded"}
  ]'::jsonb;
  projected_defaults constant jsonb := '[
    {"id":"e6000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable"},
    {"id":"e6000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable"},
    {"id":"e6000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable"},
    {"id":"e6000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative"}
  ]'::jsonb;
  projected_override constant jsonb := '[
    {"id":"e6000000-0000-4000-8000-000000000011","label":"Aplica","outcome":"informative"},
    {"id":"e6000000-0000-4000-8000-000000000012","label":"No aplica","outcome":"not_applicable"}
  ]'::jsonb;
  v2_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"E7000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":50},
      {"id":"e7000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":25,
       "options":[
         {"id":"e6000000-0000-4000-8000-000000000011","label":"Aplica","outcome":"informative","credit":"full"},
         {"id":"e6000000-0000-4000-8000-000000000012","label":"No aplica","outcome":"not_applicable","credit":"excluded"}
       ]},
      {"id":"e7000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":25}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  newer_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[{"id":"e7000000-0000-4000-8000-000000000099","prompt":"Solo nueva","weight":10}]'::jsonb,
    'audit', '{"enabled":false,"passing_percent":null}'::jsonb
  );
  zero_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[{"id":"e7000000-0000-4000-8000-000000000011","prompt":"Extintor cero","weight":0}]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  disabled_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[{"id":"e7000000-0000-4000-8000-000000000012","prompt":"Extintor sin auditoría","weight":10}]'::jsonb,
    'audit', '{"enabled":false,"passing_percent":null}'::jsonb
  );
  answers_v1 constant jsonb := '[
    {"result":"conforme","observation":null},
    {"result":"no_conforme","observation":"Hebilla"}
  ]'::jsonb;
  answers_v2 constant jsonb := '[
    {"question_id":"e7000000-0000-4000-8000-000000000001","option_id":"e6000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"e7000000-0000-4000-8000-000000000002","option_id":"e6000000-0000-4000-8000-000000000011","observation":"Revisado"},
    {"question_id":"e7000000-0000-4000-8000-000000000003","option_id":"e6000000-0000-4000-8000-000000000002","observation":"Falta presión"}
  ]'::jsonb;
  answers_zero constant jsonb := '[
    {"question_id":"e7000000-0000-4000-8000-000000000011","option_id":"e6000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb;
  answers_disabled constant jsonb := '[
    {"question_id":"e7000000-0000-4000-8000-000000000012","option_id":"e6000000-0000-4000-8000-000000000001","observation":"Revisado"}
  ]'::jsonb;
  expected_questions constant jsonb := jsonb_build_array(
    jsonb_build_object('id', 'e7000000-0000-4000-8000-000000000001', 'prompt', 'Extintor',
      'options', projected_defaults),
    jsonb_build_object('id', 'e7000000-0000-4000-8000-000000000002', 'prompt', 'Baliza',
      'options', projected_override),
    jsonb_build_object('id', 'e7000000-0000-4000-8000-000000000003', 'prompt', 'Botiquín',
      'options', projected_defaults)
  );
  sentinel_audit constant jsonb :=
    '{"earned_points":1,"max_points":10,"passing_percent":50,"percentage":10,"verdict":"failed"}'::jsonb;
  template_v1 constant uuid := 'e1000000-0000-4000-8000-000000000001';
  template_v2 constant uuid := 'e1000000-0000-4000-8000-000000000002';
  template_zero constant uuid := 'e1000000-0000-4000-8000-000000000003';
  template_disabled constant uuid := 'e1000000-0000-4000-8000-000000000004';
  version_v1 constant uuid := 'e2000000-0000-4000-8000-000000000001';
  version_v2 constant uuid := 'e2000000-0000-4000-8000-000000000002';
  version_v2_newer constant uuid := 'e2000000-0000-4000-8000-000000000003';
  version_zero constant uuid := 'e2000000-0000-4000-8000-000000000004';
  version_disabled constant uuid := 'e2000000-0000-4000-8000-000000000005';
  version_unpublished constant uuid := 'e2000000-0000-4000-8000-000000000006';
  assignment_v1_old constant uuid := 'e5000000-0000-4000-8000-000000000001';
  assignment_v2 constant uuid := 'e5000000-0000-4000-8000-000000000002';
  assignment_zero constant uuid := 'e5000000-0000-4000-8000-000000000003';
  assignment_disabled constant uuid := 'e5000000-0000-4000-8000-000000000004';
  assignment_contradict_v2 constant uuid := 'e5000000-0000-4000-8000-000000000005';
  assignment_v2_b constant uuid := 'e5000000-0000-4000-8000-000000000006';
  assignment_contradict_v1 constant uuid := 'e5000000-0000-4000-8000-000000000007';
  assignment_unpublished constant uuid := 'e5000000-0000-4000-8000-000000000008';
  attempt_contradict_v2 constant uuid := 'e8000000-0000-4000-8000-000000000001';
  attempt_contradict_v1 constant uuid := 'e8000000-0000-4000-8000-000000000002';
  attempt_v1 uuid;
  attempt_v2 uuid;
  attempt_zero uuid;
  attempt_disabled uuid;
  opened jsonb;
  legacy jsonb;
  pending_docs jsonb;
  legacy_pending jsonb;
  expected_pending jsonb;
  keys text[];
  before_state jsonb;
  after_state jsonb;
  stored public.checklist_inspection_attempts;
  denied_state text;
  caller text;
  unowned_id uuid;
  function_count integer;
begin
  -- Private fixture: published v2 templates/versions/sidecars and assignments are
  -- seeded directly; no v2 state is created through legacy publish or assign APIs.
  insert into public.checklist_templates (id) values
    (template_v1), (template_v2), (template_zero), (template_disabled);
  insert into public.checklist_template_versions (id, template_id, version, title, area, items, published_at) values
    (version_v1, template_v1, 1, 'Legacy', 'vehicles', '["Baliza","Extintor"]'::jsonb, clock_timestamp());
  insert into public.checklist_template_versions (id, template_id, version, title, area, items, published_at) values
    (version_v2, template_v2, 1, 'Auditoría', 'premises', '["Extintor","Baliza","Botiquín"]'::jsonb, null),
    (version_zero, template_zero, 1, 'Cero', 'premises', '["Extintor cero"]'::jsonb, null),
    (version_disabled, template_disabled, 1, 'Sin auditoría', 'premises', '["Extintor sin auditoría"]'::jsonb, null);
  insert into public.checklist_template_answer_models (version_id, schema_version, definition) values
    (version_v2, 2, v2_definition),
    (version_zero, 2, zero_definition),
    (version_disabled, 2, disabled_definition);
  update public.checklist_template_versions set published_at = clock_timestamp()
    where id in (version_v2, version_zero, version_disabled);
  insert into public.checklist_template_versions
    (id, template_id, version, title, area, items, published_at) values
    (version_v2_newer, template_v2, 2, 'Auditoría nueva', 'premises', '["Solo nueva"]'::jsonb, null);
  insert into public.checklist_template_answer_models (version_id, schema_version, definition) values
    (version_v2_newer, 2, newer_definition);
  update public.checklist_template_versions set published_at = clock_timestamp()
    where id = version_v2_newer;
  -- An inconsistent assignment manufactured by a privileged fixture must not expose a draft.
  insert into public.checklist_template_versions
    (id, template_id, version, title, area, items, published_at) values
    (version_unpublished, template_v2, 3, 'Borrador privado', 'premises', '["Solo nueva"]'::jsonb, null);
  insert into public.checklist_template_answer_models (version_id, schema_version, definition)
    values (version_unpublished, 2, newer_definition);
  insert into public.checklist_assignments
    (id, template_version_id, worker_id, due_on, title, area, version) values
    (assignment_v1_old, version_v1, worker_a, date '2020-01-05', 'Legacy', 'vehicles', 1),
    (assignment_v2, version_v2, worker_a, date '2026-12-01', 'Auditoría', 'premises', 1),
    (assignment_zero, version_zero, worker_a, date '2026-12-20', 'Cero', 'premises', 1),
    (assignment_disabled, version_disabled, worker_a, date '2026-12-20', 'Sin auditoría', 'premises', 1),
    (assignment_v2_b, version_v2, worker_b, date '2026-12-20', 'Auditoría', 'premises', 1),
    (assignment_contradict_v2, version_v2, worker_a, date '2027-01-10', 'Contradicción v2', 'premises', 1),
    (assignment_contradict_v1, version_v1, worker_a, date '2027-01-15', 'Contradicción v1', 'vehicles', 1),
    (assignment_unpublished, version_unpublished, worker_a, date '2027-01-20', 'Borrador privado', 'premises', 3);
  insert into public.checklist_inspection_attempts
    (id, assignment_id, attempt_no, template_version_id, worker_id, answers, answer_schema) values
    (attempt_contradict_v2, assignment_contradict_v2, 1, version_v2, worker_a, '[]'::jsonb, 1),
    (attempt_contradict_v1, assignment_contradict_v1, 1, version_v1, worker_a, '[]'::jsonb, 2);

  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'assignments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) from public.checklist_assignments a),
    'attempts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_inspection_attempts t)
  ) into before_state;

  -- Worker A reads both lanes in the new pending inbox, ordered by due date then id.
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_v2_pending() with ordinality
    as f(id, title, area, version, due_on, answer_schema, position);
  expected_pending := jsonb_build_array(
    jsonb_build_object('id', assignment_v1_old, 'title', 'Legacy', 'area', 'vehicles',
      'version', 1, 'due_on', date '2020-01-05', 'answer_schema', 1),
    jsonb_build_object('id', assignment_v2, 'title', 'Auditoría', 'area', 'premises',
      'version', 1, 'due_on', date '2026-12-01', 'answer_schema', 2),
    jsonb_build_object('id', assignment_zero, 'title', 'Cero', 'area', 'premises',
      'version', 1, 'due_on', date '2026-12-20', 'answer_schema', 2),
    jsonb_build_object('id', assignment_disabled, 'title', 'Sin auditoría', 'area', 'premises',
      'version', 1, 'due_on', date '2026-12-20', 'answer_schema', 2)
  );
  if pending_docs is distinct from expected_pending then
    raise exception 'The dual pending inbox did not list both lanes in order: %', pending_docs;
  end if;
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_pending() with ordinality as f(id, title, area, version, due_on, position);
  expected_pending := jsonb_build_array(
    jsonb_build_object('id', assignment_v1_old, 'title', 'Legacy', 'area', 'vehicles',
      'version', 1, 'due_on', date '2020-01-05')
  );
  if pending_docs is distinct from expected_pending then
    raise exception 'Legacy pending leaked sidecar v2 assignments: %', pending_docs;
  end if;

  -- Legacy parity: new open on a v1 assignment is the legacy payload plus answer_schema=1.
  legacy := public.checklist_inspection_open(assignment_v1_old);
  opened := public.checklist_inspection_v2_open(assignment_v1_old);
  select array_agg(k order by k) into keys from jsonb_object_keys(opened) k;
  if keys is distinct from array[
      'answer_schema', 'area', 'attempt_id', 'due_on', 'id', 'items',
      'submitted_at', 'template_version_id', 'title', 'version'
    ]
    or legacy -> 'items' is distinct from '["Baliza","Extintor"]'::jsonb
    or legacy -> 'attempt_id' is distinct from 'null'::jsonb
    or opened is distinct from legacy || jsonb_build_object('answer_schema', 1) then
    raise exception 'The v1 open document did not preserve legacy parity: %', opened;
  end if;

  begin
    perform public.checklist_inspection_v2_open(assignment_unpublished);
    raise exception 'The v2 open served an unpublished sidecar';
  exception when sqlstate 'P0002' then
    if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
  end;

  -- Pre-submit v2 open exposes only pinned prompts/effective options, with null
  -- answers/audit and no weights, credit or threshold; the newer version is ignored.
  opened := public.checklist_inspection_v2_open(assignment_v2);
  if opened is distinct from jsonb_build_object(
      'id', assignment_v2, 'title', 'Auditoría', 'area', 'premises', 'version', 1,
      'due_on', date '2026-12-01', 'template_version_id', version_v2,
      'attempt_id', null::uuid, 'submitted_at', null::timestamptz,
      'answer_schema', 2, 'questions', expected_questions,
      'answers', null::jsonb, 'audit_result', null::jsonb
    ) then
    raise exception 'The pre-submit v2 open document was not the pinned DTO: %', opened;
  end if;

  -- Legacy open refuses a sidecar v2 assignment; foreign/missing ids are P0002.
  begin
    perform public.checklist_inspection_open(assignment_v2);
    raise exception 'The legacy open served a sidecar v2 assignment';
  exception when sqlstate '55000' then
    if sqlerrm is distinct from 'This assignment cannot use this inspection read API.' then raise; end if;
  end;
  for unowned_id in select unnest(array[assignment_v2_b, gen_random_uuid()]) loop
    begin
      perform public.checklist_inspection_v2_open(unowned_id);
      raise exception 'A worker opened an unowned assignment: %', unowned_id;
    exception when no_data_found then
      if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
    end;
    begin
      perform public.checklist_inspection_open(unowned_id);
      raise exception 'Legacy open revealed an unowned v2 assignment: %', unowned_id;
    exception when no_data_found then
      if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
    end;
  end loop;

  -- A stored attempt whose lane contradicts the pinned model fails closed.
  begin
    perform public.checklist_inspection_v2_open(assignment_contradict_v2);
    raise exception 'A v2 model read a v1 attempt as unsent';
  exception when sqlstate '55000' then
    if sqlerrm is distinct from 'Stored inspection attempt does not match this checklist answer schema.' then
      raise;
    end if;
  end;
  begin
    perform public.checklist_inspection_v2_open(assignment_contradict_v1);
    raise exception 'A v1 model read a v2 attempt as unsent';
  exception when sqlstate '55000' then
    if sqlerrm is distinct from 'Stored inspection attempt does not match this checklist answer schema.' then
      raise;
    end if;
  end;
  reset role;

  -- Worker B sees only their own v2 pending row and can open it.
  perform set_config('request.jwt.claim.sub', worker_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_v2_pending() with ordinality
    as f(id, title, area, version, due_on, answer_schema, position);
  expected_pending := jsonb_build_array(
    jsonb_build_object('id', assignment_v2_b, 'title', 'Auditoría', 'area', 'premises',
      'version', 1, 'due_on', date '2026-12-20', 'answer_schema', 2)
  );
  if pending_docs is distinct from expected_pending then
    raise exception 'Worker B pending mixed ownership or lane: %', pending_docs;
  end if;
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_pending() with ordinality as f(id, title, area, version, due_on, position);
  if pending_docs is not null then
    raise exception 'Legacy pending showed worker B a v2 assignment: %', pending_docs;
  end if;
  opened := public.checklist_inspection_v2_open(assignment_v2_b);
  if opened ->> 'id' is distinct from assignment_v2_b::text
    or opened -> 'answer_schema' is distinct from '2'::jsonb
    or opened -> 'questions' is distinct from expected_questions then
    raise exception 'Worker B could not open their own v2 assignment: %', opened;
  end if;
  begin
    perform public.checklist_inspection_v2_open(assignment_v2);
    raise exception 'Worker B opened worker A assignment';
  exception when no_data_found then
    if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
  end;
  reset role;

  -- Static admin/banned/deleted accounts and dynamic live worker eligibility states
  -- are denied before any ownership lookup.
  foreach caller in array array[admin_id::text, banned_id::text, deleted_id::text] loop
    perform set_config('request.jwt.claim.sub', caller, true);
    perform set_config('request.jwt.claims', json_build_object('sub', caller, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform public.checklist_inspection_v2_open(assignment_v2);
      raise exception 'An ineligible account opened a v2 inspection (%)', caller;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only workers can open an inspection.' then raise; end if;
    end;
    begin
      perform count(*) from public.checklist_inspection_v2_pending();
      raise exception 'An ineligible account read v2 pending (%)', caller;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only workers can read their pending checklists.' then raise; end if;
    end;
    reset role;
  end loop;
  foreach denied_state in array array['admin', 'profile', 'banned', 'deleted'] loop
    if denied_state = 'admin' then
      update public.app_profiles set role = 'admin' where user_id = worker_a;
    elsif denied_state = 'profile' then
      delete from public.app_profiles where user_id = worker_a;
    elsif denied_state = 'banned' then
      update auth.users set banned_until = clock_timestamp() + interval '1 hour' where id = worker_a;
    else
      update auth.users set deleted_at = clock_timestamp() where id = worker_a;
    end if;
    perform set_config('request.jwt.claim.sub', worker_a::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform public.checklist_inspection_v2_open(assignment_v2);
      raise exception 'A live ineligible worker opened a v2 inspection: %', denied_state;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only workers can open an inspection.' then raise; end if;
    end;
    begin
      perform count(*) from public.checklist_inspection_v2_pending();
      raise exception 'A live ineligible worker read v2 pending: %', denied_state;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only workers can read their pending checklists.' then raise; end if;
    end;
    reset role;
    insert into public.app_profiles (user_id, role) values (worker_a, 'worker')
      on conflict (user_id) do update set role = 'worker';
    update auth.users set banned_until = null, deleted_at = null where id = worker_a;
  end loop;
  set local role anon;
  begin
    perform public.checklist_inspection_v2_open(assignment_v2);
    raise exception 'An anonymous caller reached the v2 open API';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from public.checklist_inspection_v2_pending();
    raise exception 'An anonymous caller reached the v2 pending API';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Grants and signatures are authenticated-only, stable, definer-owned with an
  -- empty search path; legacy return shapes and overload counts stay intact.
  if not has_function_privilege('authenticated', 'public.checklist_inspection_v2_open(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_inspection_v2_open(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_inspection_v2_pending()', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_inspection_v2_pending()', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'SELECT')
    or has_table_privilege('authenticated', 'public.checklist_template_answer_models', 'SELECT')
    or has_table_privilege('anon', 'public.checklist_assignments', 'SELECT')
    or has_table_privilege('authenticated', 'public.checklist_assignments', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_template_versions', 'UPDATE') then
    raise exception 'The v2 worker reads broadened grants or direct table access';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_v2_open(uuid)')
      and p.prosecdef and p.provolatile = 's'
      and p.prorettype = 'jsonb'::regtype
      and array_length(p.proconfig, 1) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_v2_pending()')
      and p.prosecdef and p.provolatile = 's'
      and pg_get_function_result(p.oid)
        = 'TABLE(id uuid, title text, area text, version integer, due_on date, answer_schema smallint)'
      and array_length(p.proconfig, 1) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_open(uuid)')
      and p.prosecdef and p.provolatile = 's'
      and p.prorettype = 'jsonb'::regtype
      and array_length(p.proconfig, 1) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_pending()')
      and p.prosecdef and p.provolatile = 's'
      and pg_get_function_result(p.oid)
        = 'TABLE(id uuid, title text, area text, version integer, due_on date)'
      and array_length(p.proconfig, 1) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'Worker read signatures, volatility, definer or search path changed';
  end if;
  select count(*) into function_count
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('checklist_inspection_open', 'checklist_inspection_v2_open');
  if function_count <> 2 then raise exception 'Inspection open functions have unexpected overloads'; end if;
  select count(*) into function_count
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('checklist_inspection_pending', 'checklist_inspection_v2_pending');
  if function_count <> 2 then raise exception 'Inspection pending functions have unexpected overloads'; end if;

  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'assignments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) from public.checklist_assignments a),
    'attempts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_inspection_attempts t)
  ) into after_state;
  if after_state is distinct from before_state then
    raise exception 'Reads or denied calls changed stored rows';
  end if;

  -- Submit v1 first: pending excludes it while both lanes stay visible to the new
  -- inbox, and the new open keeps legacy parity with sent metadata.
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  attempt_v1 := public.checklist_inspection_submit(assignment_v1_old, answers_v1);
  legacy := public.checklist_inspection_open(assignment_v1_old);
  opened := public.checklist_inspection_v2_open(assignment_v1_old);
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_v2_pending() with ordinality
    as f(id, title, area, version, due_on, answer_schema, position);
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into legacy_pending
  from public.checklist_inspection_pending() with ordinality as f(id, title, area, version, due_on, position);
  reset role;
  expected_pending := jsonb_build_array(
    jsonb_build_object('id', assignment_v2, 'title', 'Auditoría', 'area', 'premises',
      'version', 1, 'due_on', date '2026-12-01', 'answer_schema', 2),
    jsonb_build_object('id', assignment_zero, 'title', 'Cero', 'area', 'premises',
      'version', 1, 'due_on', date '2026-12-20', 'answer_schema', 2),
    jsonb_build_object('id', assignment_disabled, 'title', 'Sin auditoría', 'area', 'premises',
      'version', 1, 'due_on', date '2026-12-20', 'answer_schema', 2)
  );
  if opened is distinct from legacy || jsonb_build_object('answer_schema', 1)
    or opened ->> 'attempt_id' is distinct from attempt_v1::text
    or pending_docs is distinct from expected_pending
    or legacy_pending is not null then
    raise exception 'Submitted v1 pending exclusion or legacy parity failed: %, %', opened, pending_docs;
  end if;

  -- Save v2 audit/zero-max/disabled submissions, then read back only stored data.
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  attempt_v2 := public.checklist_inspection_v2_submit(assignment_v2, answers_v2);
  attempt_zero := public.checklist_inspection_v2_submit(assignment_zero, answers_zero);
  attempt_disabled := public.checklist_inspection_v2_submit(assignment_disabled, answers_disabled);
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_v2_pending() with ordinality
    as f(id, title, area, version, due_on, answer_schema, position);
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into legacy_pending
  from public.checklist_inspection_pending() with ordinality as f(id, title, area, version, due_on, position);
  reset role;
  if pending_docs is not null or legacy_pending is not null then
    raise exception 'Submitted v2 assignments stayed pending: %, %', pending_docs, legacy_pending;
  end if;

  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_v2;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  opened := public.checklist_inspection_v2_open(assignment_v2);
  reset role;
  if stored.audit_result is distinct from
      '{"earned_points":75,"max_points":100,"passing_percent":75,"percentage":75,"verdict":"passed"}'::jsonb
    or opened ->> 'attempt_id' is distinct from attempt_v2::text
    or (opened ->> 'submitted_at')::timestamptz is distinct from stored.submitted_at
    or opened -> 'questions' is distinct from expected_questions
    or opened -> 'answers' is distinct from stored.answers
    or opened -> 'audit_result' is distinct from stored.audit_result then
    raise exception 'The submitted v2 open did not return the stored snapshot: %', opened;
  end if;

  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_zero;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  opened := public.checklist_inspection_v2_open(assignment_zero);
  reset role;
  if stored.audit_result is distinct from
      '{"earned_points":0,"max_points":0,"passing_percent":75,"percentage":null,"verdict":null}'::jsonb
    or opened ->> 'attempt_id' is distinct from attempt_zero::text
    or opened -> 'questions' is distinct from jsonb_build_array(
      jsonb_build_object('id', 'e7000000-0000-4000-8000-000000000011',
        'prompt', 'Extintor cero', 'options', projected_defaults))
    or opened -> 'answers' is distinct from stored.answers
    or opened -> 'audit_result' is distinct from stored.audit_result then
    raise exception 'The zero-max v2 open did not return the stored audit: %', opened;
  end if;

  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_disabled;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  opened := public.checklist_inspection_v2_open(assignment_disabled);
  reset role;
  if stored.audit_result is not null
    or opened ->> 'attempt_id' is distinct from attempt_disabled::text
    or opened -> 'questions' is distinct from jsonb_build_array(
      jsonb_build_object('id', 'e7000000-0000-4000-8000-000000000012',
        'prompt', 'Extintor sin auditoría', 'options', projected_defaults))
    or opened -> 'answers' is distinct from stored.answers
    or opened -> 'audit_result' is distinct from 'null'::jsonb then
    raise exception 'The disabled-audit v2 open did not return stored answers/null: %', opened;
  end if;

  -- A privately changed stored audit is served verbatim without recalculation,
  -- and the submitted-lane reads leave every table unchanged.
  update public.checklist_inspection_attempts t set audit_result = sentinel_audit
    where t.id = attempt_v2 returning * into stored;
  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'assignments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) from public.checklist_assignments a),
    'attempts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_inspection_attempts t)
  ) into before_state;
  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  opened := public.checklist_inspection_v2_open(assignment_v2);
  legacy := public.checklist_inspection_open(assignment_v1_old);
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_v2_pending() with ordinality
    as f(id, title, area, version, due_on, answer_schema, position);
  reset role;
  if opened -> 'audit_result' is distinct from stored.audit_result
    or opened -> 'answers' is distinct from stored.answers
    or legacy ->> 'attempt_id' is distinct from attempt_v1::text
    or pending_docs is not null then
    raise exception 'The stored snapshot was recalculated or reads mutated state: %', opened;
  end if;
  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'assignments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) from public.checklist_assignments a),
    'attempts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_inspection_attempts t)
  ) into after_state;
  if after_state is distinct from before_state then
    raise exception 'Submitted-lane reads changed stored rows';
  end if;
end;
$$;

rollback;
