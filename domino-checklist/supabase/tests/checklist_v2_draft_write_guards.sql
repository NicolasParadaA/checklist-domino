-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_v2_draft_write_guards.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('a1000000-0000-4000-8000-000000000011', 'authenticated', 'authenticated', 'guard-a@example.test'),
  ('b1000000-0000-4000-8000-000000000012', 'authenticated', 'authenticated', 'guard-b@example.test'),
  ('c1000000-0000-4000-8000-000000000013', 'authenticated', 'authenticated', 'guard-worker@example.test'),
  ('d1000000-0000-4000-8000-000000000014', 'authenticated', 'authenticated', 'guard-banned@example.test'),
  ('e1000000-0000-4000-8000-000000000015', 'authenticated', 'authenticated', 'guard-deleted@example.test');
insert into public.app_profiles (user_id, role) values
  ('a1000000-0000-4000-8000-000000000011', 'admin'),
  ('b1000000-0000-4000-8000-000000000012', 'admin'),
  ('c1000000-0000-4000-8000-000000000013', 'worker'),
  ('d1000000-0000-4000-8000-000000000014', 'admin'),
  ('e1000000-0000-4000-8000-000000000015', 'admin');
update auth.users set banned_until = '2099-01-01T00:00:00Z'
  where id = 'd1000000-0000-4000-8000-000000000014';
update auth.users set deleted_at = '2026-01-01T00:00:00Z'
  where id = 'e1000000-0000-4000-8000-000000000015';

do $$
declare
  admin_a constant uuid := 'a1000000-0000-4000-8000-000000000011';
  admin_b constant uuid := 'b1000000-0000-4000-8000-000000000012';
  worker_id constant uuid := 'c1000000-0000-4000-8000-000000000013';
  banned_id constant uuid := 'd1000000-0000-4000-8000-000000000014';
  deleted_id constant uuid := 'e1000000-0000-4000-8000-000000000015';
  create_key constant uuid := '91000000-0000-4000-8000-000000000001';
  failed_key constant uuid := '91000000-0000-4000-8000-000000000002';
  blocked_key constant uuid := '91000000-0000-4000-8000-000000000003';
  definition constant jsonb := jsonb_build_object(
    'default_options', '[
      {"id":"e1000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
      {"id":"e1000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
    ]'::jsonb,
    'questions', '[
      {"id":"f1000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":10}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  edited_definition constant jsonb := jsonb_build_object(
    'default_options', definition -> 'default_options',
    'questions', '[
      {"id":"f1000000-0000-4000-8000-000000000001","prompt":"Extintor recargado","weight":20}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":60}'::jsonb
  );
  template uuid;
  version_id uuid;
  rev1 uuid;
  rev2 uuid;
  created jsonb;
  edited jsonb;
  replay jsonb;
  result jsonb;
  cloned jsonb;
  saved_v1 public.checklist_template_versions;
  published_v1 public.checklist_template_versions;
  before_state jsonb;
  after_state jsonb;
  role_name text;
begin
  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- New template creation requires a creation key and returns one canonical draft.
  created := public.checklist_template_v2_save_draft(
    null, null, 'Guard v2', 'premises', definition, null, create_key
  );
  template := (created ->> 'template_id')::uuid;
  version_id := (created ->> 'id')::uuid;
  rev1 := (created ->> 'draft_revision')::uuid;
  if template is null or version_id is null or rev1 is null
    or created -> 'version' is distinct from '1'::jsonb
    or created -> 'published_at' is distinct from 'null'::jsonb
    or created -> 'answer_schema' is distinct from '2'::jsonb
    or created -> 'answer_model' is distinct from definition
    or (select array_agg(k order by k) from jsonb_object_keys(created) k)
      is distinct from array[
        'answer_model','answer_schema','area','draft_revision','id','items',
        'published_at','template_id','title','version'
      ] then
    raise exception 'New v2 draft payload is not canonical with draft_revision: %', created;
  end if;
  if public.checklist_template_v2_read(version_id) is distinct from created then
    raise exception 'Canonical v2 read differs from the save response';
  end if;

  -- Replaying the same actor/key/payload returns the exact original response.
  replay := public.checklist_template_v2_save_draft(
    null, null, 'Guard v2', 'premises', definition, null, create_key
  );
  if replay is distinct from created
    or (select count(*) from public.checklist_template_versions) <> 1 then
    raise exception 'Creation replay returned a different response or inserted duplicates';
  end if;

  -- Current revision edits rotate; title-only edits rotate too.
  edited := public.checklist_template_v2_save_draft(
    template, version_id, 'Guard edit A', 'premises', edited_definition, rev1, null
  );
  rev2 := (edited ->> 'draft_revision')::uuid;
  if rev2 is null or rev2 = rev1 or (edited ->> 'id')::uuid is distinct from version_id
    or edited -> 'answer_model' is distinct from edited_definition then
    raise exception 'Current-revision v2 save did not rotate draft_revision: %', edited;
  end if;
  edited := public.checklist_template_v2_save_draft(
    template, version_id, 'Guard retitle', 'vehicles', edited_definition, rev2, null
  );
  if (edited ->> 'draft_revision')::uuid is null
    or (edited ->> 'draft_revision')::uuid = rev2
    or edited -> 'answer_model' is distinct from edited_definition
    or edited -> 'title' is distinct from '"Guard retitle"'::jsonb
    or edited -> 'area' is distinct from '"vehicles"'::jsonb then
    raise exception 'Title/area-only v2 save did not rotate draft_revision';
  end if;
  if public.checklist_template_v2_read(version_id) is distinct from edited then
    raise exception 'Edited draft read differs from the save response';
  end if;

  -- A lost-response retry after later edits still returns the stored response.
  replay := public.checklist_template_v2_save_draft(
    null, null, 'Guard v2', 'premises', definition, null, create_key
  );
  if replay is distinct from created
    or public.checklist_template_v2_read(version_id) is distinct from edited
    or (select count(*) from public.checklist_template_versions) <> 1 then
    raise exception 'Creation replay after later edits duplicated or overwrote the draft';
  end if;

  reset role;
  select jsonb_build_object(
    'users', (select coalesce(jsonb_agg(to_jsonb(u) order by u.id), '[]'::jsonb) from auth.users u),
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'receipts', (select coalesce(jsonb_agg(to_jsonb(r) order by r.actor_id, r.creation_key), '[]'::jsonb) from public.checklist_template_v2_create_receipts r)
  ) into before_state;
  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Stale, missing and wrong revisions fail before writes with 40001.
  foreach role_name in array array[
    'stale', 'null', 'wrong'
  ] loop
    begin
      if role_name = 'stale' then
        perform public.checklist_template_v2_save_draft(
          template, version_id, 'Stale overwrite', 'premises', definition, rev1, null
        );
      elsif role_name = 'null' then
        perform public.checklist_template_v2_save_draft(
          template, version_id, 'Missing token', 'premises', definition, null, null
        );
      else
        perform public.checklist_template_v2_save_draft(
          template, version_id, 'Wrong token', 'premises', definition,
          '92000000-0000-4000-8000-000000000099'::uuid, null
        );
      end if;
      raise exception 'A noncurrent revision write was accepted (%)', role_name;
    exception when sqlstate '40001' then null; end;
  end loop;

  -- Same key with another payload rejects generically; failed creates leave no receipt.
  begin
    perform public.checklist_template_v2_save_draft(
      null, null, 'Guard different', 'premises', definition, null, create_key
    );
    raise exception 'A reused creation key accepted a different payload';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.checklist_template_v2_save_draft(null, null, 'No key', 'premises', definition, null, null);
    raise exception 'A new template was created without a creation key';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.checklist_template_v2_save_draft(
      null, null, 'Prior token', 'premises', definition,
      '92000000-0000-4000-8000-000000000098'::uuid, failed_key
    );
    raise exception 'A new template accepted an expected draft revision';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.checklist_template_v2_save_draft(
      template, version_id, 'Existing with key', 'premises', definition,
      (edited ->> 'draft_revision')::uuid, failed_key
    );
    raise exception 'An existing template save accepted a creation key';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.checklist_template_v2_save_draft(
      null, null, 'Failed create', 'premises',
      jsonb_set(definition, '{questions,0,weight}', '-1'::jsonb), null, failed_key
    );
    raise exception 'An invalid new definition was accepted';
  exception when sqlstate '22023' then null; end;

  reset role;
  select jsonb_build_object(
    'users', (select coalesce(jsonb_agg(to_jsonb(u) order by u.id), '[]'::jsonb) from auth.users u),
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'receipts', (select coalesce(jsonb_agg(to_jsonb(r) order by r.actor_id, r.creation_key), '[]'::jsonb) from public.checklist_template_v2_create_receipts r)
  ) into after_state;
  if after_state is distinct from before_state
    or exists (
      select 1 from public.checklist_template_v2_create_receipts r
      where r.creation_key = failed_key
    ) then
    raise exception 'Rejected revisions, payload mismatches or failed creates changed stored state';
  end if;
  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- The key left unused by the failed create is still available for one retry.
  result := public.checklist_template_v2_save_draft(
    null, null, 'Retry after failure', 'premises', definition, null, failed_key
  );
  reset role;
  if result ->> 'template_id' is null or (result ->> 'draft_revision')::uuid is null
    or (select count(*) from public.checklist_template_v2_create_receipts r
        where r.actor_id = admin_a and r.creation_key = failed_key) <> 1 then
    raise exception 'A failed create left a residual receipt';
  end if;
  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Legacy v1 draft shape is raw and unchanged, and v1 draft bootstraps with null revision.
  saved_v1 := public.checklist_template_save_draft(null, null, 'Guard legacy', 'premises', '["Uno","Dos"]');
  if saved_v1.version is distinct from 1 or saved_v1.published_at is not null
    or (select array_agg(k order by k) from jsonb_object_keys(to_jsonb(saved_v1)) k)
      is distinct from array['area','id','items','published_at','template_id','title','version'] then
    raise exception 'Legacy v1 draft shape changed';
  end if;
  result := public.checklist_template_v2_save_draft(
    saved_v1.template_id, saved_v1.id, 'Guard bootstrap', 'vehicles', definition, null, null
  );
  if (result ->> 'id')::uuid is distinct from saved_v1.id
    or (result ->> 'template_id')::uuid is distinct from saved_v1.template_id
    or (result ->> 'draft_revision')::uuid is null
    or public.checklist_template_v2_read(saved_v1.id) is distinct from result then
    raise exception 'v1 to v2 draft bootstrap did not start a revision-bound draft';
  end if;
  begin
    perform public.checklist_template_v2_save_draft(
      saved_v1.template_id, saved_v1.id, 'Bootstrap retry', 'premises', definition, null, null
    );
    raise exception 'An existing v2 draft accepted a null revision after bootstrap';
  exception when sqlstate '40001' then null; end;

  -- Legacy published shape stays raw; cloning starts a new draft and requires null revision.
  saved_v1 := public.checklist_template_save_draft(null, null, 'Guard publish', 'premises', '["Sol"]');
  published_v1 := public.checklist_template_publish(saved_v1.template_id, saved_v1.id);
  if published_v1.published_at is null
    or (select array_agg(k order by k) from jsonb_object_keys(to_jsonb(published_v1)) k)
      is distinct from array['area','id','items','published_at','template_id','title','version'] then
    raise exception 'Legacy v1 publish shape changed';
  end if;
  begin
    perform public.checklist_template_v2_save_draft(
      saved_v1.template_id, saved_v1.id, 'Bad clone token', 'premises', definition,
      '92000000-0000-4000-8000-000000000097'::uuid, null
    );
    raise exception 'Cloning a published version accepted a nonnull revision';
  exception when sqlstate '40001' then null; end;
  cloned := public.checklist_template_v2_save_draft(
    saved_v1.template_id, saved_v1.id, 'Guard clone', 'premises', definition, null, null
  );
  if (cloned ->> 'id')::uuid = saved_v1.id or cloned ->> 'version' is distinct from '2'
    or (cloned ->> 'draft_revision')::uuid is null
    or public.checklist_template_v2_read((cloned ->> 'id')::uuid) is distinct from cloned then
    raise exception 'Cloning a published version did not start a revision-bound draft';
  end if;

  -- Receipts are actor-scoped: another admin may reuse the same key independently.
  perform set_config('request.jwt.claim.sub', admin_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
  result := public.checklist_template_v2_save_draft(
    null, null, 'Guard v2', 'premises', definition, null, create_key
  );
  if result is not distinct from created
    or (result ->> 'template_id')::uuid = template
    or (result ->> 'draft_revision')::uuid = rev1 then
    raise exception 'Another actor reused a creation receipt or template identity';
  end if;
  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
  if public.checklist_template_v2_save_draft(
      null, null, 'Guard v2', 'premises', definition, null, create_key
    ) is distinct from created then
    raise exception 'Actor isolation changed the original creation response';
  end if;

  -- Non-admin, banned and deleted actors fail the gate before receipts or validation.
  perform set_config('request.jwt.claim.sub', worker_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  begin
    perform public.checklist_template_v2_save_draft(
      null, null, 'Guard v2', 'premises', definition, null, create_key
    );
    raise exception 'A worker replayed an administrator creation receipt';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from public.checklist_template_v2_create_receipts;
    raise exception 'An authenticated client read creation receipts directly';
  exception when insufficient_privilege then null; end;

  foreach role_name in array array[banned_id::text, deleted_id::text] loop
    perform set_config('request.jwt.claim.sub', role_name, true);
    perform set_config('request.jwt.claims', json_build_object('sub', role_name, 'role', 'authenticated')::text, true);
    begin
      perform public.checklist_template_v2_save_draft(
        null, null, 'Blocked', 'premises', definition, null, blocked_key
      );
      raise exception 'A banned or deleted administrator created a template (%)', role_name;
    exception when insufficient_privilege then null; end;
  end loop;
  reset role;

  -- ACLs: no 5-argument bypass, no client receipt DML, RLS enabled, anon denied.
  if to_regprocedure('public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb)') is not null
    or not has_function_privilege(
      'authenticated',
      'public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb,uuid,uuid)', 'EXECUTE'
    )
    or has_function_privilege(
      'anon',
      'public.checklist_template_v2_save_draft(uuid,uuid,text,text,jsonb,uuid,uuid)', 'EXECUTE'
    )
    or has_function_privilege(
      'authenticated', 'public.checklist_template_answer_model_draft_revision()', 'EXECUTE'
    ) then
    raise exception 'Versioned save function grants or signature changed unexpectedly';
  end if;
  foreach role_name in array array['anon', 'authenticated'] loop
    if has_table_privilege(role_name, 'public.checklist_template_v2_create_receipts', 'SELECT')
      or has_table_privilege(role_name, 'public.checklist_template_v2_create_receipts', 'INSERT')
      or has_table_privilege(role_name, 'public.checklist_template_v2_create_receipts', 'UPDATE')
      or has_table_privilege(role_name, 'public.checklist_template_v2_create_receipts', 'DELETE')
      or has_table_privilege(role_name, 'public.checklist_template_answer_models', 'SELECT') then
      raise exception 'Client role % has direct private table privileges', role_name;
    end if;
  end loop;
  if not (select c.relrowsecurity from pg_class c
      where c.oid = 'public.checklist_template_v2_create_receipts'::regclass)
    or (select count(*) from public.checklist_template_v2_create_receipts r
        where r.actor_id = admin_a and r.creation_key = create_key) <> 1
    or (select count(*) from public.checklist_template_v2_create_receipts r
        where r.actor_id = admin_b and r.creation_key = create_key) <> 1
    or exists (select 1 from public.checklist_template_v2_create_receipts r
        where r.creation_key = blocked_key) then
    raise exception 'Creation receipt isolation, RLS or uniqueness is wrong';
  end if;
  if (select r.response_payload from public.checklist_template_v2_create_receipts r
      where r.actor_id = admin_a and r.creation_key = create_key) is distinct from created then
    raise exception 'Stored creation receipt does not match the original response';
  end if;

  -- A published v2 sidecar returns draft_revision null without clearing storage.
  if not exists (
    select 1 from public.checklist_template_answer_models m
    where m.version_id = (cloned ->> 'id')::uuid and m.draft_revision is not null
  ) then
    raise exception 'Cloned draft sidecar has no stored draft_revision';
  end if;
  update public.checklist_template_versions set published_at = '2026-12-20T12:00:00Z'
    where id = (cloned ->> 'id')::uuid;
  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  result := public.checklist_template_v2_read((cloned ->> 'id')::uuid);
  if result -> 'draft_revision' is distinct from 'null'::jsonb then
    raise exception 'Published v2 read did not return a null draft_revision';
  end if;
  reset role;

  -- Anon has no EXECUTE and cannot probe receipts through the RPC.
  set local role anon;
  begin
    perform public.checklist_template_v2_save_draft(
      null, null, 'Guard v2', 'premises', definition, null, create_key
    );
    raise exception 'An anonymous caller reached a v2 creation receipt';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$$;

rollback;
