-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_demo_isolation.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'isolation-real-admin@example.test'),
  ('a0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'isolation-real-worker@example.test'),
  ('a0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'isolation-demo-admin@example.test'),
  ('a0000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'isolation-demo-worker@example.test');
insert into public.app_profiles (user_id, role) values
  ('a0000000-0000-4000-8000-000000000001', 'admin'),
  ('a0000000-0000-4000-8000-000000000002', 'worker');
insert into public.app_profiles (user_id, role, data_scope) values
  ('a0000000-0000-4000-8000-000000000003', 'admin', 'demo'),
  ('a0000000-0000-4000-8000-000000000004', 'worker', 'demo');

-- Rows inserted without data_scope simulate data that predates migration 016.
insert into public.checklist_templates (id) values
  ('b0000000-0000-4000-8000-000000000001');
insert into public.checklist_template_versions
  (id, template_id, version, title, area, items, published_at) values
  ('b0000000-0000-4000-8000-000000000002',
   'b0000000-0000-4000-8000-000000000001',
   1, 'Legacy real', 'premises', '["Legacy item"]'::jsonb, '2026-12-01T12:00:00Z');
insert into public.checklist_assignments
  (id, template_version_id, worker_id, due_on, title, area, version) values
  ('b0000000-0000-4000-8000-000000000003',
   'b0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000002',
   date '2026-12-05', 'Legacy real', 'premises', 1);

do $$
declare
  real_admin constant uuid := 'a0000000-0000-4000-8000-000000000001';
  real_worker constant uuid := 'a0000000-0000-4000-8000-000000000002';
  demo_admin constant uuid := 'a0000000-0000-4000-8000-000000000003';
  demo_worker constant uuid := 'a0000000-0000-4000-8000-000000000004';
  legacy_template constant uuid := 'b0000000-0000-4000-8000-000000000001';
  legacy_version constant uuid := 'b0000000-0000-4000-8000-000000000002';
  legacy_assignment constant uuid := 'b0000000-0000-4000-8000-000000000003';
  template_key constant uuid := 'e0000000-0000-4000-8000-000000000001';
  assignment_key constant uuid := 'e0000000-0000-4000-8000-000000000002';
  cross_key_one constant uuid := 'e0000000-0000-4000-8000-000000000003';
  cross_key_two constant uuid := 'e0000000-0000-4000-8000-000000000004';
  cross_key_three constant uuid := 'e0000000-0000-4000-8000-000000000005';
  fixture_scope constant uuid := 'f0000000-0000-4000-8000-000000000001';
  fixture_template constant uuid := 'f0000000-0000-4000-8000-000000000002';
  default_options constant jsonb := '[
    {"id":"d0000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"d0000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
  ]'::jsonb;
  definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"c0000000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":80}'::jsonb
  );
  v1_answers constant jsonb := '[{"result":"conforme","observation":null}]'::jsonb;
  v2_answers constant jsonb := '[
    {"question_id":"c0000000-0000-4000-8000-000000000001",
     "option_id":"d0000000-0000-4000-8000-000000000001",
     "observation":null}
  ]'::jsonb;
  real_v1 public.checklist_template_versions;
  demo_v1 public.checklist_template_versions;
  real_v2 jsonb;
  demo_v2 jsonb;
  published_v2 jsonb;
  real_v2_id uuid;
  real_v2_template uuid;
  real_v2_revision uuid;
  demo_v2_id uuid;
  demo_v2_template uuid;
  demo_v2_revision uuid;
  real_assign_v1 uuid;
  real_assign_v2 uuid;
  real_assign_v2_replay uuid;
  demo_assign_v1 uuid;
  demo_assign_v2 uuid;
  demo_assign_v2_replay uuid;
  attempt_real_v1 uuid;
  attempt_real_v2 uuid;
  attempt_legacy uuid;
  attempt_demo_v1 uuid;
  attempt_demo_v2 uuid;
  opened jsonb;
  listed jsonb;
  catalog jsonb;
  real_templates_before jsonb;
  real_versions_before jsonb;
  real_assignments_before jsonb;
  rejected boolean;
  function_signature text;
begin
  -- Existing rows defaulted to real while demo profiles keep their explicit scope.
  if (select data_scope from public.app_profiles where user_id = real_admin) is distinct from 'real'
    or (select data_scope from public.app_profiles where user_id = real_worker) is distinct from 'real'
    or (select data_scope from public.app_profiles where user_id = demo_admin) is distinct from 'demo'
    or (select data_scope from public.app_profiles where user_id = demo_worker) is distinct from 'demo'
    or (select data_scope from public.checklist_templates where id = legacy_template) is distinct from 'real'
    or (select data_scope from public.checklist_assignments where id = legacy_assignment) is distinct from 'real' then
    raise exception 'Existing rows or profile scopes are not stored as expected';
  end if;

  perform set_config('request.jwt.claim.sub', real_admin::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', real_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  listed := public.checklist_template_v2_list();
  if not exists (
    select 1 from jsonb_array_elements(listed) e where e ->> 'id' = legacy_version::text
  ) then
    raise exception 'Real administrator cannot see pre-existing real template versions';
  end if;

  real_v1 := public.checklist_template_save_draft(null, null, 'Real legacy API', 'premises', '["Uno"]');
  real_v1 := public.checklist_template_publish(real_v1.template_id, real_v1.id);

  real_v2 := public.checklist_template_v2_save_draft(
    null, null, 'Isolation v2', 'vehicles', definition, null, template_key
  );
  real_v2_id := (real_v2 ->> 'id')::uuid;
  real_v2_template := (real_v2 ->> 'template_id')::uuid;
  real_v2_revision := (real_v2 ->> 'draft_revision')::uuid;
  if (public.checklist_template_v2_save_draft(
      null, null, 'Isolation v2', 'vehicles', definition, null, template_key
    ) ->> 'id')::uuid is distinct from real_v2_id then
    raise exception 'Real template creation receipt did not replay within its scope';
  end if;
  published_v2 := public.checklist_template_v2_publish(real_v2_template, real_v2_id, real_v2_revision);
  if (published_v2 ->> 'published_at') is null
    or (published_v2 ->> 'draft_revision') is not null then
    raise exception 'Real v2 template publication failed';
  end if;
  if (public.checklist_template_v2_read(real_v2_id) -> 'answer_model') is distinct from definition then
    raise exception 'Real administrator cannot read own v2 version';
  end if;

  real_assign_v1 := public.checklist_assignment_create(real_v1.id, real_worker, date '2026-12-10');
  real_assign_v2 := public.checklist_assignment_v2_create(
    real_v2_id, real_worker, date '2026-12-11', assignment_key
  );
  real_assign_v2_replay := public.checklist_assignment_v2_create(
    real_v2_id, real_worker, date '2026-12-11', assignment_key
  );
  if real_assign_v1 is null or real_assign_v2 is null
    or real_assign_v2_replay is distinct from real_assign_v2 then
    raise exception 'Real assignment creation or scoped receipt replay failed';
  end if;

  if exists (select 1 from public.checklist_assignment_workers() w where w.id <> real_worker)
    or not exists (
      select 1 from public.checklist_assignment_workers() w
      where w.id = real_worker and w.email = 'isolation-real-worker@example.test'
    ) then
    raise exception 'Real worker directory leaked another scope or missed its worker';
  end if;

  listed := public.checklist_template_v2_list();
  if not exists (select 1 from jsonb_array_elements(listed) e where e ->> 'id' = real_v1.id::text)
    or not exists (select 1 from jsonb_array_elements(listed) e where e ->> 'id' = real_v2_id::text)
    or not exists (select 1 from jsonb_array_elements(listed) e where e ->> 'id' = legacy_version::text) then
    raise exception 'Real template list misses real versions';
  end if;
  catalog := public.checklist_assignment_v2_published();
  if not exists (select 1 from jsonb_array_elements(catalog) e where e ->> 'id' = real_v2_id::text)
    or exists (select 1 from jsonb_array_elements(catalog) e
      where e ->> 'id' in (real_v1.id::text, legacy_version::text)) then
    raise exception 'Real v2 assignment catalog is incorrect';
  end if;
  if (select count(*) from public.checklist_template_versions v
      where v.id in (legacy_version, real_v1.id, real_v2_id)) <> 3 then
    raise exception 'Real template version RLS visibility incorrect';
  end if;

  reset role;
  if (select count(*) from public.checklist_templates t
      where t.id in (legacy_template, real_v1.template_id, real_v2_template)
        and t.data_scope = 'real') <> 3
    or (select count(*) from public.checklist_assignments a
      where a.id in (legacy_assignment, real_assign_v1, real_assign_v2)
        and a.data_scope = 'real') <> 3 then
    raise exception 'Real templates or assignments were not stored in real scope';
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)
    into real_templates_before
    from public.checklist_templates t where t.data_scope = 'real';
  select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
    into real_versions_before
    from public.checklist_template_versions v
    join public.checklist_templates t on t.id = v.template_id
    where t.data_scope = 'real';
  select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)
    into real_assignments_before
    from public.checklist_assignments a where a.data_scope = 'real';

  perform set_config('request.jwt.claim.sub', demo_admin::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  demo_v1 := public.checklist_template_save_draft(null, null, 'Demo legacy API', 'prevention', '["Demo item"]');
  demo_v1 := public.checklist_template_publish(demo_v1.template_id, demo_v1.id);

  demo_v2 := public.checklist_template_v2_save_draft(
    null, null, 'Isolation v2', 'vehicles', definition, null, template_key
  );
  demo_v2_id := (demo_v2 ->> 'id')::uuid;
  demo_v2_template := (demo_v2 ->> 'template_id')::uuid;
  demo_v2_revision := (demo_v2 ->> 'draft_revision')::uuid;
  if (public.checklist_template_v2_save_draft(
      null, null, 'Isolation v2', 'vehicles', definition, null, template_key
    ) ->> 'id')::uuid is distinct from demo_v2_id then
    raise exception 'Demo template creation receipt did not replay within its scope';
  end if;
  if demo_v2_id = real_v2_id or demo_v2_template = real_v2_template then
    raise exception 'Demo template creation reused a real template or version';
  end if;
  published_v2 := public.checklist_template_v2_publish(demo_v2_template, demo_v2_id, demo_v2_revision);
  if (published_v2 ->> 'published_at') is null then
    raise exception 'Demo v2 template publication failed';
  end if;
  if (public.checklist_template_v2_read(demo_v2_id) -> 'answer_model') is distinct from definition then
    raise exception 'Demo administrator cannot read own v2 version';
  end if;
  if public.checklist_template_v2_read(real_v2_id) is not null then
    raise exception 'Demo administrator can read a real v2 version by id';
  end if;

  listed := public.checklist_template_v2_list();
  if (select count(*) from jsonb_array_elements(listed) e
      where e ->> 'id' in (demo_v1.id::text, demo_v2_id::text)) <> 2
    or exists (select 1 from jsonb_array_elements(listed) e
      where e ->> 'id' in (real_v1.id::text, real_v2_id::text, legacy_version::text)) then
    raise exception 'Demo template list exposed real versions or missed demo versions';
  end if;
  catalog := public.checklist_assignment_v2_published();
  if not exists (select 1 from jsonb_array_elements(catalog) e where e ->> 'id' = demo_v2_id::text)
    or exists (select 1 from jsonb_array_elements(catalog) e where e ->> 'id' = real_v2_id::text) then
    raise exception 'Demo v2 assignment catalog leaked real versions or missed demo versions';
  end if;
  if (select count(*) from public.checklist_template_versions v
      where v.id in (demo_v1.id, demo_v2_id)) <> 2
    or exists (select 1 from public.checklist_template_versions v
      where v.id in (legacy_version, real_v1.id, real_v2_id)) then
    raise exception 'Demo template version RLS visibility incorrect';
  end if;

  if exists (select 1 from public.checklist_assignment_workers() w where w.id <> demo_worker)
    or not exists (
      select 1 from public.checklist_assignment_workers() w
      where w.id = demo_worker and w.email = 'isolation-demo-worker@example.test'
    ) then
    raise exception 'Demo worker directory leaked another scope or missed its worker';
  end if;

  demo_assign_v1 := public.checklist_assignment_create(demo_v1.id, demo_worker, date '2026-12-10');
  demo_assign_v2 := public.checklist_assignment_v2_create(
    demo_v2_id, demo_worker, date '2026-12-11', assignment_key
  );
  demo_assign_v2_replay := public.checklist_assignment_v2_create(
    demo_v2_id, demo_worker, date '2026-12-11', assignment_key
  );
  if demo_assign_v1 is null or demo_assign_v2 is null
    or demo_assign_v2_replay is distinct from demo_assign_v2
    or demo_assign_v2 in (real_assign_v1, real_assign_v2) then
    raise exception 'Demo assignment creation or scoped receipt replay failed';
  end if;

  -- Cross-scope template reads, edits and publications behave as missing.
  rejected := false;
  begin
    perform public.checklist_template_save_draft(
      real_v1.template_id, real_v1.id, 'Demo hijack', 'premises', '["Hijack"]'
    );
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Template not found.' then
      raise exception 'Legacy cross-scope save message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator edited a real template'; end if;

  rejected := false;
  begin
    perform public.checklist_template_publish(real_v1.template_id, real_v1.id);
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Template not found.' then
      raise exception 'Legacy cross-scope publish message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator published a real template'; end if;

  rejected := false;
  begin
    perform public.checklist_template_v2_save_draft(
      real_v2_template, real_v2_id, 'Demo hijack', 'vehicles', definition, null, null
    );
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Template not found.' then
      raise exception 'V2 cross-scope save message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator edited a real v2 template'; end if;

  rejected := false;
  begin
    perform public.checklist_template_v2_publish(
      real_v2_template, real_v2_id, 'ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid
    );
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Template not found.' then
      raise exception 'V2 cross-scope publish message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator published a real v2 template'; end if;

  -- Cross-scope assignment creation rejects versions and workers from another scope.
  rejected := false;
  begin
    perform public.checklist_assignment_create(real_v1.id, demo_worker, date '2026-12-12');
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Published checklist version not found.' then
      raise exception 'Legacy cross-scope version message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator assigned a real v1 version'; end if;

  rejected := false;
  begin
    perform public.checklist_assignment_create(real_v2_id, demo_worker, date '2026-12-12');
  exception when no_data_found then rejected := true;
  end;
  if not rejected then raise exception 'Legacy assignment exposed a real v2 version'; end if;

  rejected := false;
  begin
    perform public.checklist_assignment_create(demo_v1.id, real_worker, date '2026-12-12');
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Worker not found.' then
      raise exception 'Legacy cross-scope worker message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator assigned to a real worker'; end if;

  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(
      real_v2_id, demo_worker, date '2026-12-12', cross_key_one
    );
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Published versioned checklist version not found.' then
      raise exception 'V2 cross-scope version message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator assigned a real v2 version'; end if;

  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(
      demo_v2_id, real_worker, date '2026-12-12', cross_key_two
    );
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Worker not found.' then
      raise exception 'V2 cross-scope worker message changed: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'Demo administrator assigned to a real worker via v2'; end if;

  rejected := false;
  begin
    perform public.checklist_assignment_v2_create(
      real_v1.id, demo_worker, date '2026-12-12', cross_key_three
    );
  exception when no_data_found then
    rejected := true;
    if sqlerrm is distinct from 'Published versioned checklist version not found.' then
      raise exception 'V2 assignment leaked legacy guidance for a real v1 version: %', sqlerrm;
    end if;
  end;
  if not rejected then raise exception 'V2 assignment accepted a real legacy version'; end if;

  reset role;
  if (select count(*) from public.checklist_templates t
      where t.id in (demo_v1.template_id, demo_v2_template) and t.data_scope = 'demo') <> 2
    or (select count(*) from public.checklist_assignments a
      where a.id in (demo_assign_v1, demo_assign_v2) and a.data_scope = 'demo') <> 2 then
    raise exception 'Demo templates or assignments were not stored in demo scope';
  end if;
  if (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)
        from public.checklist_templates t where t.data_scope = 'real') is distinct from real_templates_before
    or (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb)
        from public.checklist_template_versions v
        join public.checklist_templates t on t.id = v.template_id
        where t.data_scope = 'real') is distinct from real_versions_before
    or (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)
        from public.checklist_assignments a where a.data_scope = 'real') is distinct from real_assignments_before then
    raise exception 'Rejected cross-scope operations modified real data';
  end if;
  if (select count(*) from public.checklist_template_v2_create_receipts r
      where r.creation_key = template_key) <> 2
    or (select r.response_payload ->> 'id' from public.checklist_template_v2_create_receipts r
        where r.actor_id = real_admin and r.creation_key = template_key) is distinct from real_v2_id::text
    or (select r.response_payload ->> 'id' from public.checklist_template_v2_create_receipts r
        where r.actor_id = demo_admin and r.creation_key = template_key) is distinct from demo_v2_id::text
    or (select count(*) from public.checklist_assignment_v2_create_receipts r
        where r.creation_key = assignment_key) <> 2
    or (select r.assignment_id from public.checklist_assignment_v2_create_receipts r
        where r.actor_id = real_admin and r.creation_key = assignment_key) is distinct from real_assign_v2
    or (select r.assignment_id from public.checklist_assignment_v2_create_receipts r
        where r.actor_id = demo_admin and r.creation_key = assignment_key) is distinct from demo_assign_v2
    or exists (select 1 from public.checklist_assignment_v2_create_receipts r
        where r.creation_key in (cross_key_one, cross_key_two, cross_key_three)) then
    raise exception 'Scoped idempotency receipts or rejected receipt cleanup incorrect';
  end if;

  -- Inconsistent fixtures prove worker defense in depth beyond list filtering:
  -- one owned assignment in another assignment scope and one demo-scoped
  -- assignment pinned to a real-scope template.
  insert into public.checklist_assignments
    (id, template_version_id, worker_id, due_on, title, area, version, data_scope) values
    (fixture_scope, real_v1.id, demo_worker, date '2026-12-20',
     'Cross scope assignment', 'premises', 1, 'real'),
    (fixture_template, real_v1.id, demo_worker, date '2026-12-21',
     'Cross scope template', 'premises', 1, 'demo');

  perform set_config('request.jwt.claim.sub', real_worker::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', real_worker, 'role', 'authenticated')::text, true);
  set local role authenticated;

  if (select count(*) from public.checklist_assignments) <> 3
    or exists (select 1 from public.checklist_assignments a
      where a.id in (demo_assign_v1, demo_assign_v2, fixture_scope, fixture_template)) then
    raise exception 'Real worker assignment RLS visibility incorrect';
  end if;
  if not exists (select 1 from public.checklist_inspection_pending() p where p.id = legacy_assignment)
    or not exists (select 1 from public.checklist_inspection_pending() p where p.id = real_assign_v1)
    or exists (select 1 from public.checklist_inspection_pending() p
      where p.id in (real_assign_v2, demo_assign_v1, fixture_scope, fixture_template)) then
    raise exception 'Real worker legacy pending inbox incorrect';
  end if;
  if (select count(*) from public.checklist_inspection_v2_pending() p
      where p.id in (legacy_assignment, real_assign_v1, real_assign_v2)) <> 3
    or exists (select 1 from public.checklist_inspection_v2_pending() p
      where p.id in (demo_assign_v1, demo_assign_v2, fixture_scope, fixture_template)) then
    raise exception 'Real worker dual pending inbox incorrect';
  end if;

  opened := public.checklist_inspection_open(real_assign_v1);
  if (opened ->> 'id')::uuid is distinct from real_assign_v1
    or (opened ->> 'items')::jsonb is distinct from '["Uno"]'::jsonb
    or opened ->> 'attempt_id' is not null then
    raise exception 'Real worker v1 open incorrect';
  end if;
  opened := public.checklist_inspection_v2_open(real_assign_v2);
  if (opened ->> 'id')::uuid is distinct from real_assign_v2
    or (opened ->> 'answer_schema')::integer is distinct from 2
    or not (opened ? 'questions')
    or opened ->> 'attempt_id' is not null then
    raise exception 'Real worker v2 open incorrect';
  end if;

  rejected := false;
  begin
    perform public.checklist_inspection_open(demo_assign_v1);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Real worker opened a demo v1 assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_v2_open(demo_assign_v2);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Real worker opened a demo v2 assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_submit(demo_assign_v1, v1_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Real worker submitted a demo v1 assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_v2_submit(demo_assign_v2, v2_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Real worker submitted a demo v2 assignment'; end if;

  attempt_real_v1 := public.checklist_inspection_submit(real_assign_v1, v1_answers);
  attempt_real_v2 := public.checklist_inspection_v2_submit(real_assign_v2, v2_answers);
  attempt_legacy := public.checklist_inspection_submit(legacy_assignment, v1_answers);
  if attempt_real_v1 is null or attempt_real_v2 is null or attempt_legacy is null
    or attempt_real_v1 in (attempt_real_v2, attempt_legacy)
    or attempt_real_v2 = attempt_legacy then
    raise exception 'Real worker submissions failed';
  end if;
  if exists (select 1 from public.checklist_inspection_pending())
    or exists (select 1 from public.checklist_inspection_v2_pending()) then
    raise exception 'Real worker still has pending assignments after submission';
  end if;
  if (public.checklist_inspection_open(real_assign_v1) ->> 'attempt_id')::uuid is distinct from attempt_real_v1
    or (public.checklist_inspection_v2_open(real_assign_v2) ->> 'attempt_id')::uuid is distinct from attempt_real_v2 then
    raise exception 'Real worker cannot read back submitted attempts';
  end if;

  perform set_config('request.jwt.claim.sub', demo_worker::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_worker, 'role', 'authenticated')::text, true);

  if not exists (select 1 from public.checklist_assignments a where a.id = demo_assign_v1)
    or not exists (select 1 from public.checklist_assignments a where a.id = demo_assign_v2)
    or exists (select 1 from public.checklist_assignments a
      where a.id in (legacy_assignment, real_assign_v1, real_assign_v2, fixture_scope, fixture_template)) then
    raise exception 'Demo worker assignment RLS visibility incorrect';
  end if;
  if not public.checklist_assignment_scope_allows(demo_assign_v1)
    or not public.checklist_assignment_scope_allows(demo_assign_v2)
    or public.checklist_assignment_scope_allows(fixture_scope)
    or public.checklist_assignment_scope_allows(fixture_template)
    or public.checklist_assignment_scope_allows(legacy_assignment)
    or public.checklist_assignment_scope_allows(real_assign_v1)
    or public.checklist_assignment_scope_allows(real_assign_v2)
    or public.checklist_assignment_scope_allows('ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid)
  then
    raise exception 'Assignment scope helper leaked or rejected assignments';
  end if;
  if not exists (select 1 from public.checklist_inspection_pending() p where p.id = demo_assign_v1)
    or exists (select 1 from public.checklist_inspection_pending() p
      where p.id in (demo_assign_v2, real_assign_v1, legacy_assignment, fixture_scope, fixture_template)) then
    raise exception 'Demo worker legacy pending inbox incorrect';
  end if;
  if (select count(*) from public.checklist_inspection_v2_pending() p
      where p.id in (demo_assign_v1, demo_assign_v2)) <> 2
    or exists (select 1 from public.checklist_inspection_v2_pending() p
      where p.id in (real_assign_v1, real_assign_v2, legacy_assignment, fixture_scope, fixture_template)) then
    raise exception 'Demo worker dual pending inbox incorrect';
  end if;

  opened := public.checklist_inspection_open(demo_assign_v1);
  if (opened ->> 'id')::uuid is distinct from demo_assign_v1 then
    raise exception 'Demo worker v1 open incorrect';
  end if;
  opened := public.checklist_inspection_v2_open(demo_assign_v2);
  if (opened ->> 'id')::uuid is distinct from demo_assign_v2
    or (opened ->> 'answer_schema')::integer is distinct from 2 then
    raise exception 'Demo worker v2 open incorrect';
  end if;

  rejected := false;
  begin
    perform public.checklist_inspection_open(real_assign_v1);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker opened a real v1 assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_open(legacy_assignment);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker opened a legacy real assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_open(fixture_scope);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker opened an other-scope owned assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_open(fixture_template);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker opened an assignment pinned to another-scope template'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_v2_open(real_assign_v2);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker opened a real v2 assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_v2_open(fixture_template);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker v2-opened a cross-template assignment'; end if;

  rejected := false;
  begin
    perform public.checklist_inspection_submit(real_assign_v1, v1_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker submitted a real v1 assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_submit(legacy_assignment, v1_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker submitted a legacy real assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_submit(fixture_scope, v1_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker submitted an other-scope owned assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_submit(fixture_template, v1_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker submitted an assignment pinned to another-scope template'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_v2_submit(real_assign_v2, v2_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker submitted a real v2 assignment'; end if;
  rejected := false;
  begin
    perform public.checklist_inspection_v2_submit(fixture_scope, v2_answers);
  exception when no_data_found then rejected := true; end;
  if not rejected then raise exception 'Demo worker v2-submitted an other-scope owned assignment'; end if;

  attempt_demo_v1 := public.checklist_inspection_submit(demo_assign_v1, v1_answers);
  attempt_demo_v2 := public.checklist_inspection_v2_submit(demo_assign_v2, v2_answers);
  if attempt_demo_v1 is null or attempt_demo_v2 is null
    or attempt_demo_v1 = attempt_demo_v2 then
    raise exception 'Demo worker submissions failed';
  end if;
  if exists (select 1 from public.checklist_inspection_pending())
    or exists (select 1 from public.checklist_inspection_v2_pending()) then
    raise exception 'Demo worker still has pending assignments after submission';
  end if;

  perform set_config('request.jwt.claim.sub', real_admin::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', real_admin, 'role', 'authenticated')::text, true);

  listed := public.checklist_template_v2_list();
  if (select count(*) from jsonb_array_elements(listed) e
      where e ->> 'id' in (legacy_version::text, real_v1.id::text, real_v2_id::text)) <> 3
    or exists (select 1 from jsonb_array_elements(listed) e
      where e ->> 'id' in (demo_v1.id::text, demo_v2_id::text)) then
    raise exception 'Real template list leaked demo versions or missed real ones';
  end if;
  catalog := public.checklist_assignment_v2_published();
  if not exists (select 1 from jsonb_array_elements(catalog) e where e ->> 'id' = real_v2_id::text)
    or exists (select 1 from jsonb_array_elements(catalog) e where e ->> 'id' = demo_v2_id::text) then
    raise exception 'Real v2 catalog leaked demo versions';
  end if;
  if public.checklist_template_v2_read(demo_v2_id) is not null then
    raise exception 'Real administrator can read a demo v2 version';
  end if;
  if (select count(*) from public.checklist_template_versions v
      where v.id in (legacy_version, real_v1.id, real_v2_id)) <> 3
    or exists (select 1 from public.checklist_template_versions v
      where v.id in (demo_v1.id, demo_v2_id)) then
    raise exception 'Real administrator version RLS visibility incorrect';
  end if;

  if not exists (select 1 from public.checklist_inspection_history() h where h.attempt_id = attempt_real_v1)
    or not exists (select 1 from public.checklist_inspection_history() h where h.attempt_id = attempt_legacy)
    or exists (select 1 from public.checklist_inspection_history() h
      where h.attempt_id in (attempt_real_v2, attempt_demo_v1, attempt_demo_v2)) then
    raise exception 'Real v1 history scope filtering incorrect';
  end if;
  if (select count(*) from public.checklist_inspection_history_v2() h
      where h.attempt_id in (attempt_real_v1, attempt_real_v2, attempt_legacy)) <> 3
    or exists (select 1 from public.checklist_inspection_history_v2() h
      where h.attempt_id in (attempt_demo_v1, attempt_demo_v2))
    or exists (select 1 from public.checklist_inspection_history_v2(p_worker_id => demo_worker) h)
    or exists (select 1 from public.checklist_inspection_history(p_worker_id => demo_worker) h) then
    raise exception 'Real v2 history scope filtering incorrect';
  end if;

  perform set_config('request.jwt.claim.sub', demo_admin::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', demo_admin, 'role', 'authenticated')::text, true);

  listed := public.checklist_template_v2_list();
  if (select count(*) from jsonb_array_elements(listed) e
      where e ->> 'id' in (demo_v1.id::text, demo_v2_id::text)) <> 2
    or exists (select 1 from jsonb_array_elements(listed) e
      where e ->> 'id' in (legacy_version::text, real_v1.id::text, real_v2_id::text)) then
    raise exception 'Demo template list leaked real versions or missed demo ones';
  end if;
  catalog := public.checklist_assignment_v2_published();
  if not exists (select 1 from jsonb_array_elements(catalog) e where e ->> 'id' = demo_v2_id::text)
    or exists (select 1 from jsonb_array_elements(catalog) e where e ->> 'id' = real_v2_id::text) then
    raise exception 'Demo v2 catalog leaked real versions';
  end if;
  if public.checklist_template_v2_read(real_v2_id) is not null then
    raise exception 'Demo administrator can read a real v2 version';
  end if;
  if (select count(*) from public.checklist_template_versions v
      where v.id in (demo_v1.id, demo_v2_id)) <> 2
    or exists (select 1 from public.checklist_template_versions v
      where v.id in (legacy_version, real_v1.id, real_v2_id)) then
    raise exception 'Demo administrator version RLS visibility incorrect';
  end if;

  if not exists (select 1 from public.checklist_inspection_history() h where h.attempt_id = attempt_demo_v1)
    or exists (select 1 from public.checklist_inspection_history() h
      where h.attempt_id in (attempt_demo_v2, attempt_real_v1, attempt_real_v2, attempt_legacy)) then
    raise exception 'Demo v1 history scope filtering incorrect';
  end if;
  if (select count(*) from public.checklist_inspection_history_v2() h
      where h.attempt_id in (attempt_demo_v1, attempt_demo_v2)) <> 2
    or exists (select 1 from public.checklist_inspection_history_v2() h
      where h.attempt_id in (attempt_real_v1, attempt_real_v2, attempt_legacy))
    or exists (select 1 from public.checklist_inspection_history_v2(p_worker_id => real_worker) h)
    or exists (select 1 from public.checklist_inspection_history(p_worker_id => real_worker) h) then
    raise exception 'Demo v2 history scope filtering incorrect';
  end if;

  reset role;
  if (select count(*) from public.checklist_inspection_attempts) <> 5 then
    raise exception 'Rejected cross-scope submissions created attempts';
  end if;
  if (select count(*) from information_schema.columns
      where table_schema = 'public'
        and table_name in ('app_profiles', 'checklist_templates', 'checklist_assignments')
        and column_name = 'data_scope'
        and data_type = 'text'
        and is_nullable = 'NO') <> 3 then
    raise exception 'data_scope columns are missing or nullable';
  end if;
  rejected := false;
  begin
    update public.app_profiles set data_scope = 'mixed' where user_id = real_admin;
  exception when check_violation then rejected := true; end;
  if not rejected then raise exception 'Invalid data_scope value was accepted'; end if;
  if (select data_scope from public.app_profiles where user_id = real_admin) is distinct from 'real' then
    raise exception 'Rejected data_scope update changed stored value';
  end if;
  if (select count(*) from pg_class c
      where c.oid in (
        'public.app_profiles'::regclass,
        'public.checklist_templates'::regclass,
        'public.checklist_assignments'::regclass
      ) and c.relrowsecurity) <> 3 then
    raise exception 'RLS is disabled on a scoped table';
  end if;
  if to_regprocedure('public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb)') is not null
    or to_regprocedure('public.checklist_assignment_v2_create(uuid,uuid,date)') is not null then
    raise exception 'A removed legacy overload reappeared';
  end if;
  foreach function_signature in array array[
    'public.checklist_template_save_draft(uuid,uuid,text,text,jsonb)',
    'public.checklist_template_publish(uuid,uuid)',
    'public.checklist_assignment_create(uuid,uuid,date)',
    'public.checklist_assignment_workers()',
    'public.checklist_inspection_submit(uuid,jsonb)',
    'public.checklist_inspection_open(uuid)',
    'public.checklist_inspection_pending()',
    'public.checklist_inspection_history(text,timestamptz,timestamptz,uuid)',
    'public.checklist_template_v2_read(uuid)',
    'public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb,uuid,uuid)',
    'public.checklist_inspection_v2_submit(uuid,jsonb)',
    'public.checklist_inspection_v2_open(uuid)',
    'public.checklist_inspection_v2_pending()',
    'public.checklist_inspection_history_v2(text,timestamptz,timestamptz,uuid)',
    'public.checklist_template_v2_list()',
    'public.checklist_template_v2_publish(uuid,uuid,uuid)',
    'public.checklist_assignment_v2_published()',
    'public.checklist_assignment_v2_create(uuid,uuid,date,uuid)'
  ] loop
    if to_regprocedure(function_signature) is null then
      raise exception 'Missing expected function signature %', function_signature;
    end if;
    if has_function_privilege('anon', function_signature, 'EXECUTE')
      or not has_function_privilege('authenticated', function_signature, 'EXECUTE') then
      raise exception 'Unexpected grants for %', function_signature;
    end if;
  end loop;
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_assignment_scope_allows(uuid)')
      and p.prosecdef
      and p.provolatile = 's'
      and p.pronargs = 1
      and p.proargnames = array['p_assignment_id']
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'Assignment scope helper boundary incorrect';
  end if;
  if has_function_privilege('anon', 'public.checklist_assignment_scope_allows(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_assignment_scope_allows(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_version_scope_allows(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_template_version_scope_allows(uuid)', 'EXECUTE') then
    raise exception 'Scoped RLS helper grants incorrect';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proargnames is not null
      and 'data_scope' = any(p.proargnames)
  ) then
    raise exception 'A public function accepts data_scope from a client';
  end if;
end;
$$;

rollback;
