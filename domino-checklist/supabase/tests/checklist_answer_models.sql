-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_answer_models.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'models-admin@example.test'),
  ('b0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'models-worker@example.test');
insert into public.app_profiles (user_id, role) values
  ('a0000000-0000-4000-8000-000000000001', 'admin'),
  ('b0000000-0000-4000-8000-000000000002', 'worker');

do $$
declare
  admin_id constant uuid := 'a0000000-0000-4000-8000-000000000001';
  worker_id constant uuid := 'b0000000-0000-4000-8000-000000000002';
  valid_definition constant jsonb := '{
    "default_options": [
      {"id":"10000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
      {"id":"10000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"},
      {"id":"10000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
      {"id":"10000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative","credit":"excluded"},
      {"id":"10000000-0000-4000-8000-000000000005","label":"Aplica","outcome":"informative","credit":"full"}
    ],
    "questions": [
      {"id":"20000000-0000-4000-8000-00000000000a","prompt":"¿Extintor vigente?","weight":10},
      {"id":"20000000-0000-4000-8000-00000000000b","prompt":"¿Baliza operativa?","weight":0,
       "options":[
         {"id":"10000000-0000-4000-8000-000000000001","label":"Aplica","outcome":"informative","credit":"full"},
         {"id":"30000000-0000-4000-8000-000000000002","label":"No aplica","outcome":"not_applicable","credit":"excluded"}
       ]},
      {"id":"20000000-0000-4000-8000-00000000000c","prompt":"Peso máximo","weight":2147483647}
    ],
    "audit":{"enabled":true,"passing_percent":75}
  }'::jsonb;
  disabled_definition constant jsonb := jsonb_build_object(
    'default_options', valid_definition -> 'default_options',
    'questions', '[]'::jsonb,
    'audit', '{"enabled":false,"passing_percent":null}'::jsonb
  );
  template_id uuid;
  v1_id uuid;
  v2_id uuid;
  draft2_id uuid;
  assignment_id uuid;
  attempt_id uuid;
  opened jsonb;
  saved public.checklist_template_versions;
  model public.checklist_template_answer_models;
  rejected jsonb;
  rejected_list jsonb[];
  before_model jsonb;
  after_model jsonb;
  role_name text;
  visible integer;
begin
  -- Existing v1 flow: publish without a sidecar and answer through the ordinary RPC.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  saved := public.checklist_template_save_draft(null, null, 'Montacargas', 'vehicles', '["Baliza"]');
  template_id := saved.template_id;
  v1_id := saved.id;
  perform public.checklist_template_publish(template_id, v1_id);
  assignment_id := public.checklist_assignment_create(v1_id, worker_id, date '2026-12-20');
  saved := public.checklist_template_save_draft(template_id, v1_id, 'Montacargas v2', 'vehicles', '["Extintor"]');
  v2_id := saved.id;
  if saved.version is distinct from 2 or saved.published_at is not null then
    raise exception 'Expected an unpublished version 2 draft';
  end if;
  saved := public.checklist_template_save_draft(null, null, 'Otra', 'premises', '["Señal"]');
  draft2_id := saved.id;

  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  opened := public.checklist_inspection_open(assignment_id);
  if opened -> 'items' is distinct from '["Baliza"]'::jsonb or opened ->> 'attempt_id' is not null then
    raise exception 'The ordinary v1 inspection changed without a sidecar';
  end if;
  attempt_id := public.checklist_inspection_submit(
    assignment_id, '[{"result":"conforme","observation":null}]'
  );
  opened := public.checklist_inspection_open(assignment_id);
  if (opened ->> 'attempt_id')::uuid is distinct from attempt_id then
    raise exception 'The ordinary v1 submission was affected by the answer model lane';
  end if;
  reset role;

  rejected_list := array[
    null::jsonb,
    '[]'::jsonb,
    '{}'::jsonb,
    valid_definition - 'default_options',
    valid_definition - 'questions',
    valid_definition - 'audit',
    valid_definition || '{"unexpected":true}'::jsonb,
    jsonb_set(valid_definition, '{default_options}', '{}'::jsonb),
    jsonb_set(valid_definition, '{default_options}', '[]'::jsonb),
    jsonb_set(valid_definition, '{default_options,0}', '[]'::jsonb),
    jsonb_set(valid_definition, '{default_options,0,id}', '"not-a-uuid"'::jsonb),
    jsonb_set(valid_definition, '{default_options,0,id}', '7'::jsonb),
    jsonb_set(valid_definition, '{default_options,0,label}', '"   "'::jsonb),
    jsonb_set(valid_definition, '{default_options,0,label}', '"\u00a0"'::jsonb),
    jsonb_set(valid_definition, '{default_options,0,label}', '7'::jsonb),
    jsonb_set(valid_definition, '{default_options,0}', (valid_definition -> 'default_options' -> 0) - 'credit'),
    jsonb_set(valid_definition, '{default_options,0,outcome}', '"unknown"'::jsonb),
    jsonb_set(valid_definition, '{default_options,0,outcome}', '7'::jsonb),
    jsonb_set(valid_definition, '{default_options,0,credit}', '"zero"'::jsonb),
    jsonb_set(valid_definition, '{default_options,1,credit}', '"full"'::jsonb),
    jsonb_set(valid_definition, '{default_options,2,credit}', '"full"'::jsonb),
    jsonb_set(valid_definition, '{default_options,3,credit}', '"zero"'::jsonb),
    jsonb_set(valid_definition, '{default_options,4,credit}', '"zero"'::jsonb),
    jsonb_set(
      jsonb_set(valid_definition, '{default_options,0,id}', '"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"'::jsonb),
      '{default_options,1,id}', '"AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"'::jsonb
    ),
    jsonb_set(valid_definition, '{questions}', '{}'::jsonb),
    jsonb_set(valid_definition, '{questions,0}', '[]'::jsonb),
    jsonb_set(valid_definition, '{questions,0}', (valid_definition -> 'questions' -> 0) - 'prompt'),
    jsonb_set(valid_definition, '{questions,0,extra}', 'true'::jsonb),
    jsonb_set(valid_definition, '{questions,0,id}', '"123"'::jsonb),
    jsonb_set(valid_definition, '{questions,0,id}', '7'::jsonb),
    jsonb_set(
      jsonb_set(valid_definition, '{questions,0,id}', '"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"'::jsonb),
      '{questions,1,id}', '"BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB"'::jsonb
    ),
    jsonb_set(valid_definition, '{questions,0,prompt}', '" \t\n "'::jsonb),
    jsonb_set(valid_definition, '{questions,0,prompt}', 'false'::jsonb),
    jsonb_set(valid_definition, '{questions,0,weight}', '"10"'::jsonb),
    jsonb_set(valid_definition, '{questions,0,weight}', 'null'::jsonb),
    jsonb_set(valid_definition, '{questions,0,weight}', '-1'::jsonb),
    jsonb_set(valid_definition, '{questions,0,weight}', '1.5'::jsonb),
    jsonb_set(valid_definition, '{questions,0,weight}', '2147483648'::jsonb),
    jsonb_set(valid_definition, '{questions,0,options}', 'null'::jsonb),
    jsonb_set(valid_definition, '{questions,0,options}', '{}'::jsonb),
    jsonb_set(valid_definition, '{questions,0,options}', '[]'::jsonb),
    jsonb_set(
      jsonb_set(valid_definition, '{questions,1,options,0,id}', '"cccccccc-cccc-4ccc-8ccc-cccccccccccc"'::jsonb),
      '{questions,1,options,1,id}', '"CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC"'::jsonb
    ),
    jsonb_set(valid_definition, '{questions,1,options,0,credit}', '"zero"'::jsonb),
    jsonb_set(valid_definition, '{questions,1,options,0,label}', '" "'::jsonb),
    jsonb_set(valid_definition, '{audit}', '[]'::jsonb),
    jsonb_set(valid_definition, '{audit}', (valid_definition -> 'audit') - 'enabled'),
    jsonb_set(valid_definition, '{audit}', (valid_definition -> 'audit') - 'passing_percent'),
    jsonb_set(valid_definition, '{audit}', (valid_definition -> 'audit') || '{"extra":1}'::jsonb),
    jsonb_set(valid_definition, '{audit,enabled}', '"true"'::jsonb),
    jsonb_set(valid_definition, '{audit,enabled}', 'null'::jsonb),
    jsonb_set(valid_definition, '{audit,passing_percent}', 'null'::jsonb),
    jsonb_set(valid_definition, '{audit,passing_percent}', '"75"'::jsonb),
    jsonb_set(valid_definition, '{audit,passing_percent}', '-0.1'::jsonb),
    jsonb_set(valid_definition, '{audit,passing_percent}', '100.1'::jsonb),
    jsonb_set(
      jsonb_set(valid_definition, '{audit,enabled}', 'false'::jsonb),
      '{audit,passing_percent}', '75'::jsonb
    )
  ];

  foreach rejected in array rejected_list loop
    begin
      insert into public.checklist_template_answer_models (version_id, schema_version, definition)
        values (v2_id, 2, rejected);
      raise exception 'An invalid definition was accepted: %', rejected;
    exception when invalid_parameter_value then null; end;
  end loop;
  begin
    insert into public.checklist_template_answer_models (version_id, schema_version, definition)
      values (v2_id, 3, valid_definition);
    raise exception 'Schema version 3 was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.checklist_template_answer_models (version_id, schema_version, definition)
      values ('ffffffff-ffff-4fff-8fff-ffffffffffff', 2, valid_definition);
    raise exception 'A sidecar for an unknown version was accepted';
  exception when foreign_key_violation then null; end;
  select count(*) into visible from public.checklist_template_answer_models;
  if visible is distinct from 0 then
    raise exception 'A rejected sidecar insert stored a row';
  end if;

  -- A valid draft model with inherited and overriding options is stored intact.
  insert into public.checklist_template_answer_models (version_id, schema_version, definition)
    values (v2_id, 2, valid_definition);
  select * into model from public.checklist_template_answer_models m where m.version_id = v2_id;
  if model.schema_version is distinct from 2 or model.definition is distinct from valid_definition then
    raise exception 'The valid draft answer model was not stored as supplied';
  end if;
  if not exists (select 1 from public.checklist_template_versions v
    where v.id = v2_id and v.published_at is null) then
    raise exception 'Storing an answer model published the draft';
  end if;

  -- Inclusive threshold boundaries, empty draft questions and disabled null threshold.
  update public.checklist_template_answer_models
    set definition = jsonb_set(valid_definition, '{audit,passing_percent}', '0'::jsonb)
    where version_id = v2_id;
  update public.checklist_template_answer_models
    set definition = jsonb_set(valid_definition, '{audit,passing_percent}', '100'::jsonb)
    where version_id = v2_id;
  update public.checklist_template_answer_models
    set definition = disabled_definition where version_id = v2_id;
  select definition into before_model from public.checklist_template_answer_models where version_id = v2_id;
  if before_model is distinct from disabled_definition then
    raise exception 'A valid draft update was not stored';
  end if;

  foreach rejected in array rejected_list loop
    begin
      update public.checklist_template_answer_models
        set definition = rejected where version_id = v2_id;
      raise exception 'An invalid update was accepted: %', rejected;
    exception when invalid_parameter_value then null; end;
  end loop;
  select definition into after_model from public.checklist_template_answer_models where version_id = v2_id;
  if after_model is distinct from before_model then
    raise exception 'A rejected update changed the stored answer model';
  end if;

  -- Rebinding a sidecar to another version is refused even while both are drafts.
  begin
    update public.checklist_template_answer_models
      set version_id = draft2_id where version_id = v2_id;
    raise exception 'An answer model was rebound to another version';
  exception when invalid_parameter_value then null; end;
  if not exists (select 1 from public.checklist_template_answer_models m where m.version_id = v2_id) then
    raise exception 'The rejected rebind removed the draft answer model';
  end if;

  -- No late insert against an already published version.
  begin
    insert into public.checklist_template_answer_models (version_id, schema_version, definition)
      values (v1_id, 2, valid_definition);
    raise exception 'A sidecar was added to a published version';
  exception when sqlstate '55000' then null; end;

  -- The sidecar stays editable on the draft and becomes immutable with its parent.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  saved := public.checklist_template_publish(template_id, v2_id);
  if saved.published_at is null then
    raise exception 'Publishing a draft with an answer model failed';
  end if;
  reset role;

  select to_jsonb(m) into before_model
    from public.checklist_template_answer_models m where m.version_id = v2_id;
  begin
    update public.checklist_template_answer_models
      set definition = valid_definition where version_id = v2_id;
    raise exception 'A published version answer model was mutated';
  exception when sqlstate '55000' then null; end;
  begin
    delete from public.checklist_template_answer_models m where m.version_id = v2_id;
    raise exception 'A published version answer model was deleted';
  exception when sqlstate '55000' then null; end;
  begin
    insert into public.checklist_template_answer_models (version_id, schema_version, definition)
      values (v1_id, 2, valid_definition);
    raise exception 'A published version accepted a late sidecar insert';
  exception when sqlstate '55000' then null; end;
  select to_jsonb(m) into after_model
    from public.checklist_template_answer_models m where m.version_id = v2_id;
  if after_model is distinct from before_model then
    raise exception 'A rejected immutable operation changed the published answer model';
  end if;

  -- Private table, default-deny RLS and unexposed helper/trigger functions.
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'checklist_template_answer_models' and c.relrowsecurity
  ) then
    raise exception 'Answer models are not protected by row level security';
  end if;
  if exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = 'checklist_template_answer_models'
  ) then
    raise exception 'Answer models unexpectedly define a permissive policy';
  end if;
  foreach role_name in array array['anon', 'authenticated'] loop
    if has_table_privilege(role_name, 'public.checklist_template_answer_models', 'SELECT')
      or has_table_privilege(role_name, 'public.checklist_template_answer_models', 'INSERT')
      or has_table_privilege(role_name, 'public.checklist_template_answer_models', 'UPDATE')
      or has_table_privilege(role_name, 'public.checklist_template_answer_models', 'DELETE')
      or has_function_privilege(
        role_name, 'public.checklist_template_answer_options_validate(jsonb)', 'EXECUTE'
      )
      or has_function_privilege(
        role_name, 'public.checklist_template_answer_model_validate(jsonb)', 'EXECUTE'
      )
      or has_function_privilege(
        role_name, 'public.checklist_template_answer_model_guard()', 'EXECUTE'
      ) then
      raise exception 'Answer model internals are reachable by %', role_name;
    end if;
  end loop;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'checklist_template_answer_options_validate',
        'checklist_template_answer_model_validate',
        'checklist_template_answer_model_guard'
      )
      and not (
        coalesce(array_length(p.proconfig, 1), 0) = 1
        and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
      )
  ) then
    raise exception 'Answer model functions do not keep an empty search path';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'checklist_template_answer_options_validate',
        'checklist_template_answer_model_validate',
        'checklist_template_answer_model_guard'
      )) <> 3 then
    raise exception 'Answer model functions are missing';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'checklist_template_answer_model_guard' and p.prosecdef
  ) or exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'checklist_template_answer_options_validate',
      'checklist_template_answer_model_validate'
    ) and p.prosecdef
  ) then
    raise exception 'Answer model trigger boundary is not least-privilege';
  end if;

  foreach role_name in array array['anon', 'authenticated'] loop
    execute format('set local role %I', role_name);
    begin
      perform count(*) from public.checklist_template_answer_models;
      raise exception 'Role % read answer models directly', role_name;
    exception when insufficient_privilege then null; end;
    begin
      insert into public.checklist_template_answer_models (version_id, schema_version, definition)
        values (draft2_id, 2, valid_definition);
      raise exception 'Role % inserted an answer model directly', role_name;
    exception when insufficient_privilege then null; end;
    begin
      update public.checklist_template_answer_models
        set definition = valid_definition where version_id = v2_id;
      raise exception 'Role % updated an answer model directly', role_name;
    exception when insufficient_privilege then null; end;
    begin
      delete from public.checklist_template_answer_models where version_id = v2_id;
      raise exception 'Role % deleted an answer model directly', role_name;
    exception when insufficient_privilege then null; end;
    begin
      perform public.checklist_template_answer_options_validate(valid_definition -> 'default_options');
      raise exception 'Role % executed the option validator', role_name;
    exception when insufficient_privilege then null; end;
    begin
      perform public.checklist_template_answer_model_validate(valid_definition);
      raise exception 'Role % executed the answer model validator', role_name;
    exception when insufficient_privilege then null; end;
    begin
      perform public.checklist_template_answer_model_guard();
      raise exception 'Role % executed the answer model guard', role_name;
    exception when insufficient_privilege then null; end;
    execute 'reset role';
  end loop;

  select count(*) into visible from public.checklist_template_answer_models;
  if visible is distinct from 1 then
    raise exception 'A denied sidecar operation stored or removed a row';
  end if;
  select to_jsonb(m) into after_model
    from public.checklist_template_answer_models m where m.version_id = v2_id;
  if after_model is distinct from before_model then
    raise exception 'Denied operations changed the stored answer model';
  end if;
end;
$$;

rollback;
