-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_v2_drafts.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-4000-8000-000000000011', 'authenticated', 'authenticated', 'v2-admin@example.test'),
  ('b0000000-0000-4000-8000-000000000012', 'authenticated', 'authenticated', 'v2-worker@example.test'),
  ('c0000000-0000-4000-8000-000000000013', 'authenticated', 'authenticated', 'v2-banned@example.test'),
  ('d0000000-0000-4000-8000-000000000014', 'authenticated', 'authenticated', 'v2-deleted@example.test');
insert into public.app_profiles (user_id, role) values
  ('a0000000-0000-4000-8000-000000000011', 'admin'),
  ('b0000000-0000-4000-8000-000000000012', 'worker'),
  ('c0000000-0000-4000-8000-000000000013', 'admin'),
  ('d0000000-0000-4000-8000-000000000014', 'admin');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'c0000000-0000-4000-8000-000000000013';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'd0000000-0000-4000-8000-000000000014';

do $$
declare
  admin_id constant uuid := 'a0000000-0000-4000-8000-000000000011';
  worker_id constant uuid := 'b0000000-0000-4000-8000-000000000012';
  banned_id constant uuid := 'c0000000-0000-4000-8000-000000000013';
  deleted_id constant uuid := 'd0000000-0000-4000-8000-000000000014';
  missing_version constant uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  default_options constant jsonb := '[
    {"id":"e0000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"e0000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"},
    {"id":"e0000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
    {"id":"e0000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative","credit":"excluded"},
    {"id":"e0000000-0000-4000-8000-000000000005","label":"Aplica","outcome":"informative","credit":"full"}
  ]'::jsonb;
  definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"f0000000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10},
      {"id":"f0000000-0000-4000-8000-000000000002","prompt":"Baliza operativa","weight":10,"options":[
        {"id":"e0000000-0000-4000-8000-000000000005","label":"Aplica","outcome":"informative","credit":"full"},
        {"id":"e0000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
        {"id":"e0000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"}
      ]},
      {"id":"f0000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":0}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  edited_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"f0000000-0000-4000-8000-000000000001","prompt":"Extintor recargado","weight":20},
      {"id":"f0000000-0000-4000-8000-000000000002","prompt":"Baliza revisada","weight":10,"options":[
        {"id":"e0000000-0000-4000-8000-000000000005","label":"Aplica","outcome":"informative","credit":"full"},
        {"id":"e0000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative","credit":"excluded"},
        {"id":"e0000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
      ]},
      {"id":"f0000000-0000-4000-8000-000000000003","prompt":"Botiquín completo","weight":0},
      {"id":"f0000000-0000-4000-8000-000000000004","prompt":"Señalización","weight":5}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":60.5}'::jsonb
  );
  empty_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[]'::jsonb,
    'audit', '{"enabled":false,"passing_percent":null}'::jsonb
  );
  saved_v1 public.checklist_template_versions;
  published_v1 public.checklist_template_versions;
  published_v2 jsonb;
  published_v2_model jsonb;
  payload jsonb;
  viewed jsonb;
  clone_payload jsonb;
  before_state jsonb;
  after_state jsonb;
  rejected jsonb;
  role_name text;
  v1_template uuid;
  v1_id uuid;
  clone_from_v1 uuid;
  v2_template uuid;
  v2_id uuid;
  empty_template uuid;
  empty_v2_id uuid;
  clone_from_v2 uuid;
begin
  -- Existing v1 draft/save/publish keeps its exact record shape and exposes no v2 read.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  saved_v1 := public.checklist_template_save_draft(null, null, 'Legacy', 'premises', '["Uno","Dos"]');
  v1_template := saved_v1.template_id;
  v1_id := saved_v1.id;
  if saved_v1.version is distinct from 1 or saved_v1.published_at is not null
    or saved_v1.items is distinct from '["Uno","Dos"]'::jsonb
    or (select array_agg(k order by k) from jsonb_object_keys(to_jsonb(saved_v1)) k)
      is distinct from array['area','id','items','published_at','template_id','title','version'] then
    raise exception 'Legacy v1 draft shape changed';
  end if;
  saved_v1 := public.checklist_template_save_draft(
    v1_template, v1_id, 'Legacy edited', 'premises', '["Uno","Dos","Tres"]'
  );
  if saved_v1.id is distinct from v1_id or saved_v1.items is distinct from '["Uno","Dos","Tres"]'::jsonb then
    raise exception 'Legacy v1 draft edit changed identity or shape';
  end if;
  published_v1 := public.checklist_template_publish(v1_template, v1_id);
  if published_v1.published_at is null or published_v1.id is distinct from v1_id
    or (select array_agg(k order by k) from jsonb_object_keys(to_jsonb(published_v1)) k)
      is distinct from array['area','id','items','published_at','template_id','title','version'] then
    raise exception 'Legacy v1 publish shape changed';
  end if;
  if public.checklist_template_v2_read(v1_id) is not null
    or public.checklist_template_v2_read(missing_version) is not null then
    raise exception 'v2 read did not return SQL null for a v1 or missing version';
  end if;

  -- Clone a published v1 into a new v2 draft, preserving the published row.
  payload := public.checklist_template_v2_save_draft(v1_template, v1_id, 'Legacy v2', 'vehicles', definition, null, null);
  clone_from_v1 := (payload ->> 'id')::uuid;
  if clone_from_v1 is null or clone_from_v1 = v1_id
    or (payload ->> 'template_id')::uuid is distinct from v1_template
    or payload ->> 'version' is distinct from '2'
    or payload -> 'published_at' is distinct from 'null'::jsonb
    or payload -> 'answer_schema' is distinct from '2'::jsonb
    or payload -> 'answer_model' is distinct from definition
    or payload -> 'items' is distinct from '["Extintor vigente","Baliza operativa","Botiquín"]'::jsonb then
    raise exception 'Cloning a published v1 returned an unexpected draft payload: %', payload;
  end if;
  viewed := public.checklist_template_v2_read(clone_from_v1);
  if viewed is distinct from payload then
    raise exception 'v2 read did not return the canonical row plus sidecar payload';
  end if;
  clone_payload := payload;
  if not exists (
      select 1 from public.checklist_template_versions v
      where v.id = v1_id and to_jsonb(v) = to_jsonb(published_v1)
    )
    or public.checklist_template_v2_read(v1_id) is not null then
    raise exception 'Cloning a published v1 altered it or attached a sidecar';
  end if;

  -- Editing the same v2 draft reuses its id and stores the exact edited definition.
  payload := public.checklist_template_v2_save_draft(
    v1_template, clone_from_v1, 'Legacy v2 rev', 'premises', edited_definition,
    (clone_payload ->> 'draft_revision')::uuid, null
  );
  if (payload ->> 'id')::uuid is distinct from clone_from_v1
    or payload ->> 'version' is distinct from '2'
    or payload -> 'title' is distinct from '"Legacy v2 rev"'::jsonb
    or payload -> 'area' is distinct from '"premises"'::jsonb
    or payload -> 'answer_model' is distinct from edited_definition
    or payload -> 'items' is distinct from '["Extintor recargado","Baliza revisada","Botiquín completo","Señalización"]'::jsonb then
    raise exception 'Updating a v2 draft did not reuse its id or persist metadata: %', payload;
  end if;
  viewed := public.checklist_template_v2_read(clone_from_v1);
  if viewed is distinct from payload then
    raise exception 'Reloading an edited v2 draft did not return the exact definition';
  end if;
  clone_payload := payload;

  -- Brand-new v2 template insert, edit and reload; overrides keep informative/full rules.
  payload := public.checklist_template_v2_save_draft(
    null, null, 'Nueva v2', 'prevention', definition, null,
    '90000000-0000-4000-8000-000000000001'
  );
  v2_template := (payload ->> 'template_id')::uuid;
  v2_id := (payload ->> 'id')::uuid;
  if payload -> 'version' is distinct from '1'::jsonb
    or payload -> 'published_at' is distinct from 'null'::jsonb
    or payload -> 'answer_schema' is distinct from '2'::jsonb
    or payload -> 'answer_model' is distinct from definition
    or payload -> 'items' is distinct from '["Extintor vigente","Baliza operativa","Botiquín"]'::jsonb then
    raise exception 'Creating a v2 template returned an unexpected payload: %', payload;
  end if;
  if public.checklist_template_v2_read(v2_id) is distinct from payload then
    raise exception 'A new v2 template did not reload the exact definition';
  end if;
  payload := public.checklist_template_v2_save_draft(
    v2_template, v2_id, 'Nueva v2 editada', 'vehicles', edited_definition,
    (payload ->> 'draft_revision')::uuid, null
  );
  if (payload ->> 'id')::uuid is distinct from v2_id
    or payload ->> 'version' is distinct from '1'
    or payload -> 'answer_model' is distinct from edited_definition
    or payload -> 'items' is distinct from '["Extintor recargado","Baliza revisada","Botiquín completo","Señalización"]'::jsonb
    or public.checklist_template_v2_read(v2_id) is distinct from payload then
    raise exception 'Editing a version 1 v2 draft did not reuse its id or definition';
  end if;

  -- Disabled audit with a null threshold and an empty draft question list is valid.
  payload := public.checklist_template_v2_save_draft(
    null, null, 'Vacía v2', 'premises', empty_definition, null,
    '90000000-0000-4000-8000-000000000002'
  );
  empty_template := (payload ->> 'template_id')::uuid;
  empty_v2_id := (payload ->> 'id')::uuid;
  if payload -> 'items' is distinct from '[]'::jsonb
    or payload -> 'answer_model' is distinct from empty_definition then
    raise exception 'An empty v2 draft did not persist its disabled audit definition';
  end if;

  -- Seed a synthetic published v2 fixture (no public v2 publish exists yet).
  reset role;
  update public.checklist_template_versions set published_at = '2026-12-20T12:00:00Z' where id = v2_id;
  select to_jsonb(v) into published_v2 from public.checklist_template_versions v where v.id = v2_id;
  select m.definition into published_v2_model
    from public.checklist_template_answer_models m where m.version_id = v2_id;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.checklist_template_v2_read(v2_id) is distinct from (
    published_v2 || jsonb_build_object(
      'answer_schema', 2, 'answer_model', published_v2_model, 'draft_revision', null::uuid
    )
  ) then
    raise exception 'Reading a published v2 version did not return its exact payload';
  end if;
  begin
    perform public.checklist_template_save_draft(v2_template, v2_id, 'Old clone', 'premises', '["x"]');
    raise exception 'Legacy save cloned a published v2 version';
  exception when sqlstate '55000' then null; end;
  if exists (select 1 from public.checklist_template_versions v where v.template_id = v2_template and v.version > 1) then
    raise exception 'Rejected legacy clone stored a new version';
  end if;
  payload := public.checklist_template_v2_save_draft(v2_template, v2_id, 'Clon publicada v2', 'prevention', definition, null, null);
  clone_from_v2 := (payload ->> 'id')::uuid;
  if clone_from_v2 is null or clone_from_v2 = v2_id
    or (payload ->> 'template_id')::uuid is distinct from v2_template
    or payload ->> 'version' is distinct from '2'
    or payload -> 'published_at' is distinct from 'null'::jsonb
    or payload -> 'answer_model' is distinct from definition
    or payload -> 'items' is distinct from '["Extintor vigente","Baliza operativa","Botiquín"]'::jsonb then
    raise exception 'Cloning a published v2 returned an unexpected draft payload: %', payload;
  end if;
  if not exists (
      select 1 from public.checklist_template_versions v
      where v.id = v2_id and to_jsonb(v) = published_v2
    )
    or public.checklist_template_v2_read(v2_id) is distinct from (
      published_v2 || jsonb_build_object(
        'answer_schema', 2, 'answer_model', published_v2_model, 'draft_revision', null::uuid
      )
    ) then
    raise exception 'Cloning a published v2 altered the published version or its sidecar';
  end if;

  -- Snapshot all stored state before invalid, stale and legacy-guard rejections.
  reset role;
  if (select to_jsonb(v) || jsonb_build_object(
      'answer_schema', 2, 'answer_model', m.definition, 'draft_revision', m.draft_revision)
      from public.checklist_template_versions v
      join public.checklist_template_answer_models m
        on m.version_id = v.id and m.schema_version = 2
      where v.id = clone_from_v1) is distinct from clone_payload then
    raise exception 'v2 read did not return the canonical row plus sidecar payload';
  end if;
  if exists (select 1 from public.checklist_template_answer_models m where m.version_id = v1_id) then
    raise exception 'Cloning a published v1 altered it or attached a sidecar';
  end if;
  if (select m.definition from public.checklist_template_answer_models m where m.version_id = v2_id)
    is distinct from published_v2_model then
    raise exception 'Cloning a published v2 altered the published version or its sidecar';
  end if;
  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m)
  ) into before_state;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  foreach rejected in array array[
    null::jsonb,
    '{}'::jsonb,
    jsonb_set(definition, '{default_options,0,outcome}', '"unknown"'::jsonb),
    jsonb_set(definition, '{questions,0,weight}', '-1'::jsonb),
    jsonb_set(definition, '{audit,passing_percent}', '100.1'::jsonb)
  ] loop
    begin
      perform public.checklist_template_v2_save_draft(
        v1_template, clone_from_v1, 'Legacy v2 rev', 'premises', rejected,
        (clone_payload ->> 'draft_revision')::uuid, null
      );
      raise exception 'An invalid definition updated a v2 draft: %', rejected;
    exception when invalid_parameter_value then null; end;
    begin
      perform public.checklist_template_v2_save_draft(
        null, null, 'Invalid new', 'premises', rejected, null,
        '90000000-0000-4000-8000-000000000003'
      );
      raise exception 'An invalid definition created a v2 template: %', rejected;
    exception when invalid_parameter_value then null; end;
  end loop;
  begin
    perform public.checklist_template_v2_save_draft(
      v1_template, clone_from_v1, '   ', 'premises', definition,
      (clone_payload ->> 'draft_revision')::uuid, null
    );
    raise exception 'A blank v2 title was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.checklist_template_v2_save_draft(
      v1_template, clone_from_v1, 'Valid', 'other', definition,
      (clone_payload ->> 'draft_revision')::uuid, null
    );
    raise exception 'An invalid v2 area was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.checklist_template_v2_save_draft(
      null, v1_id, 'Valid', 'premises', definition, null,
      '90000000-0000-4000-8000-000000000004'
    );
    raise exception 'A new v2 template accepted an expected prior version';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.checklist_template_v2_save_draft(v1_template, v1_id, 'Stale', 'premises', definition, null, null);
    raise exception 'A stale v2 draft update was accepted';
  exception when sqlstate '40001' then null; end;
  begin
    perform public.checklist_template_v2_save_draft(missing_version, null, 'Missing', 'premises', definition, null, null);
    raise exception 'A missing v2 template update was accepted';
  exception when no_data_found then null; end;
  begin
    perform public.checklist_template_save_draft(v1_template, clone_from_v1, 'Old overwrite', 'premises', '["x"]');
    raise exception 'Legacy save overwrote a v2 draft';
  exception when sqlstate '55000' then null; end;
  begin
    perform public.checklist_template_save_draft(v1_template, v1_id, 'Old stale', 'premises', '["x"]');
    raise exception 'Legacy save stale validation did not precede the v2 guard';
  exception when sqlstate '40001' then null; end;
  begin
    perform public.checklist_template_save_draft(missing_version, null, 'Old missing', 'premises', '["x"]');
    raise exception 'Legacy save missing-template validation did not precede the v2 guard';
  exception when no_data_found then null; end;
  begin
    perform public.checklist_template_publish(v1_template, clone_from_v1);
    raise exception 'Legacy publish accepted a v2 draft with prompts';
  exception when sqlstate '55000' then null; end;
  begin
    perform public.checklist_template_publish(empty_template, empty_v2_id);
    raise exception 'Legacy publish accepted an empty v2 draft instead of the v2 guard';
  exception when sqlstate '55000' then null; end;
  begin
    perform public.checklist_template_publish(v2_template, v2_id);
    raise exception 'Legacy publish accepted an already published v2 version';
  exception when no_data_found then null; end;
  begin
    perform public.checklist_template_publish(missing_version, v2_id);
    raise exception 'Legacy publish accepted a missing template';
  exception when no_data_found then null; end;

  reset role;
  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m)
  ) into after_state;
  if after_state is distinct from before_state then
    raise exception 'Rejected v2 or legacy operations changed stored rows';
  end if;

  -- Worker, banned and deleted administrators are denied before existence or validation.
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_template_v2_read(clone_from_v1);
    raise exception 'A worker read an existing v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_read(missing_version);
    raise exception 'A worker probed a missing v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(v1_template, clone_from_v1, 'Worker', 'premises', definition, null, null);
    raise exception 'A worker saved an existing v2 draft';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(null, null, 'Worker', 'invalid', '{}'::jsonb, null, null);
    raise exception 'A worker reached validation before the admin gate';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claim.sub', banned_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', banned_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_template_v2_read(clone_from_v1);
    raise exception 'A banned administrator read an existing v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_read(missing_version);
    raise exception 'A banned administrator probed a missing v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(v1_template, clone_from_v1, 'Banned', 'premises', definition, null, null);
    raise exception 'A banned administrator saved an existing v2 draft';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(null, null, 'Banned', 'premises', definition, null, null);
    raise exception 'A banned administrator created a v2 template';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claim.sub', deleted_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', deleted_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_template_v2_read(clone_from_v1);
    raise exception 'A deleted administrator read an existing v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_read(missing_version);
    raise exception 'A deleted administrator probed a missing v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(v1_template, clone_from_v1, 'Deleted', 'premises', definition, null, null);
    raise exception 'A deleted administrator saved an existing v2 draft';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(null, null, 'Deleted', 'premises', definition, null, null);
    raise exception 'A deleted administrator created a v2 template';
  exception when insufficient_privilege then null; end;
  reset role;

  -- A past ban is no longer active, while demotion or a missing profile denies live.
  update auth.users set banned_until = clock_timestamp() - interval '1 hour' where id = banned_id;
  perform set_config('request.jwt.claim.sub', banned_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', banned_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.checklist_template_v2_read(clone_from_v1) is null
    or public.checklist_template_v2_read(clone_from_v1) -> 'answer_model' is distinct from edited_definition
    or public.checklist_template_v2_read(missing_version) is not null then
    raise exception 'A past-ban active administrator was not allowed to read';
  end if;
  reset role;
  update auth.users set banned_until = '2099-01-01T00:00:00Z' where id = banned_id;

  update public.app_profiles set role = 'worker' where user_id = admin_id;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_template_v2_read(clone_from_v1);
    raise exception 'A demoted administrator read a v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(v1_template, clone_from_v1, 'Demoted', 'premises', definition, null, null);
    raise exception 'A demoted administrator saved a v2 draft';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.app_profiles set role = 'admin' where user_id = admin_id;

  delete from public.app_profiles where user_id = admin_id;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_template_v2_read(missing_version);
    raise exception 'An administrator without a profile probed a v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(null, null, 'No profile', 'premises', definition, null, null);
    raise exception 'An administrator without a profile created a v2 template';
  exception when insufficient_privilege then null; end;
  reset role;
  insert into public.app_profiles (user_id, role) values (admin_id, 'admin');

  -- Anonymous role lacks EXECUTE and cannot reach the RPCs.
  reset role;
  if has_function_privilege('anon', 'public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb,uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_v2_read(uuid)', 'EXECUTE') then
    raise exception 'The anonymous role can execute v2 template RPCs';
  end if;
  set local role anon;
  begin
    perform public.checklist_template_v2_read(clone_from_v1);
    raise exception 'An anonymous caller read an existing v2 version';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_v2_save_draft(null, null, 'Anonymous', 'premises', definition, null, null);
    raise exception 'An anonymous caller created a v2 template';
  exception when insufficient_privilege then null; end;
  reset role;

  -- No client role gains direct sidecar access.
  foreach role_name in array array['anon', 'authenticated'] loop
    if has_table_privilege(role_name, 'public.checklist_template_answer_models', 'SELECT')
      or has_table_privilege(role_name, 'public.checklist_template_answer_models', 'INSERT')
      or has_table_privilege(role_name, 'public.checklist_template_answer_models', 'UPDATE')
      or has_table_privilege(role_name, 'public.checklist_template_answer_models', 'DELETE') then
      raise exception 'Role % has direct answer model privileges', role_name;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform count(*) from public.checklist_template_answer_models;
    raise exception 'An administrator read the answer model table directly';
  exception when insufficient_privilege then null; end;
  reset role;

  -- Exact function roles and hardened boundaries, including unchanged legacy API.
  if not has_function_privilege('authenticated', 'public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb,uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_template_v2_read(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.checklist_template_v2_admin_guard()', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_v2_admin_guard()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_template_save_draft(uuid,uuid,text,text,jsonb)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_template_publish(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_save_draft(uuid,uuid,text,text,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_publish(uuid,uuid)', 'EXECUTE') then
    raise exception 'Function execution grants are not least-privilege';
  end if;
  if exists (
    select 1 from pg_proc p
    where p.oid in (
      'public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb,uuid,uuid)'::regprocedure,
      'public.checklist_template_v2_read(uuid)'::regprocedure,
      'public.checklist_template_v2_admin_guard()'::regprocedure,
      'public.checklist_template_save_draft(uuid,uuid,text,text,jsonb)'::regprocedure,
      'public.checklist_template_publish(uuid,uuid)'::regprocedure
    )
      and (p.proacl is null or exists (
        select 1 from unnest(p.proacl) acl where acl::text like '=X%'
      ))
  ) then
    raise exception 'A template function is executable by PUBLIC';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb,uuid,uuid)'::regprocedure
      and p.prosecdef and p.prorettype = 'jsonb'::regtype
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = 'public.checklist_template_v2_read(uuid)'::regprocedure
      and p.prosecdef and p.prorettype = 'jsonb'::regtype
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = 'public.checklist_template_v2_admin_guard()'::regprocedure
      and not p.prosecdef and p.prorettype = 'void'::regtype
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = 'public.checklist_template_save_draft(uuid,uuid,text,text,jsonb)'::regprocedure
      and p.prosecdef and p.prorettype = 'public.checklist_template_versions'::regtype
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = 'public.checklist_template_publish(uuid,uuid)'::regprocedure
      and p.prosecdef and p.prorettype = 'public.checklist_template_versions'::regtype
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'Versioned admin boundaries or legacy signatures changed';
  end if;
  if has_table_privilege('authenticated', 'public.checklist_template_versions', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_template_versions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.checklist_template_versions', 'DELETE')
    or not has_table_privilege('authenticated', 'public.checklist_template_versions', 'SELECT')
    or has_table_privilege('anon', 'public.checklist_template_versions', 'SELECT') then
    raise exception 'Template version table grants changed';
  end if;
  if (select array_agg(p.proname::text order by p.proname::text)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname ~ 'v2')
    is distinct from array[
      'checklist_assignment_v2_create',
      'checklist_assignment_v2_published',
      'checklist_inspection_history_v2',
      'checklist_inspection_v2_evaluate',
      'checklist_inspection_v2_open',
      'checklist_inspection_v2_pending',
      'checklist_inspection_v2_submit',
      'checklist_template_v2_admin_guard',
      'checklist_template_v2_delete_draft',
      'checklist_template_v2_lifecycle_list',
      'checklist_template_v2_list',
      'checklist_template_v2_publish',
      'checklist_template_v2_read',
      'checklist_template_v2_save_draft'
    ] then
    raise exception 'Unexpected versioned public functions exist';
  end if;

  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m)
  ) into after_state;
  if after_state is distinct from before_state then
    raise exception 'Denied v2 operations changed stored rows';
  end if;
end;
$$;

rollback;
