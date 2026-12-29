-- Run only against a disposable Supabase database after applying all migrations.
-- This test uses two real PostgreSQL sessions through dblink on the isolated
-- test database and commits its fixtures so both sessions can observe them.
-- It removes every fixture row before ending; the dblink extension itself is
-- additive test infrastructure and is not created by any migration.
do $$
begin
  if to_regprocedure('public.checklist_template_archive(uuid)') is null then
    raise exception 'Missing feature: public.checklist_template_archive(uuid)';
  end if;
  if to_regprocedure('public.checklist_template_v2_lifecycle_list()') is null then
    raise exception 'Missing feature: public.checklist_template_v2_lifecycle_list()';
  end if;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'dblink') then
    raise exception 'dblink extension is not available in the isolated test database';
  end if;
end;
$$;

create extension if not exists dblink;

-- Deterministic shared fixtures visible to both real connections.
begin;
insert into auth.users (id, aud, role, email) values
  ('a9100000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'concurrency-admin@example.test'),
  ('a9100000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'concurrency-worker@example.test');
insert into public.app_profiles (user_id, role) values
  ('a9100000-0000-4000-8000-000000000001', 'admin'),
  ('a9100000-0000-4000-8000-000000000002', 'worker');
insert into public.checklist_templates (id, data_scope) values
  ('c9100000-0000-4000-8000-000000000001', 'real'),
  ('c9100000-0000-4000-8000-000000000002', 'real'),
  ('c9100000-0000-4000-8000-000000000003', 'real'),
  ('c9100000-0000-4000-8000-000000000004', 'real'),
  ('c9100000-0000-4000-8000-000000000005', 'real');
insert into public.checklist_template_versions
  (id, template_id, version, title, area, items, published_at) values
  ('d9100000-0000-4000-8000-000000000001',
   'c9100000-0000-4000-8000-000000000001',
   1, 'V2 archive wins', 'vehicles', '["Extintor vigente"]'::jsonb, null),
  ('d9100000-0000-4000-8000-000000000002',
   'c9100000-0000-4000-8000-000000000002',
   1, 'Legacy archive wins', 'premises', '["Archivo"]'::jsonb, '2026-12-01T12:00:00Z'::timestamptz),
  ('d9100000-0000-4000-8000-000000000003',
   'c9100000-0000-4000-8000-000000000003',
   1, 'V2 assignment wins', 'vehicles', '["Extintor vigente"]'::jsonb, null),
  ('d9100000-0000-4000-8000-000000000004',
   'c9100000-0000-4000-8000-000000000004',
   1, 'Legacy assignment wins', 'premises', '["Asignación"]'::jsonb, '2026-12-01T12:00:00Z'::timestamptz),
  ('d9100000-0000-4000-8000-000000000005',
   'c9100000-0000-4000-8000-000000000005',
   1, 'Unrelated active', 'vehicles', '["Extintor vigente"]'::jsonb, null);
insert into public.checklist_template_answer_models (version_id, schema_version, definition) values
  ('d9100000-0000-4000-8000-000000000001', 2, '{
    "default_options": [
      {"id":"f9100000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
      {"id":"f9100000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
    ],
    "questions": [
      {"id":"f9200000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ],
    "audit": {"enabled":true,"passing_percent":80}
  }'::jsonb),
  ('d9100000-0000-4000-8000-000000000003', 2, '{
    "default_options": [
      {"id":"f9100000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
      {"id":"f9100000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
    ],
    "questions": [
      {"id":"f9200000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ],
    "audit": {"enabled":true,"passing_percent":80}
  }'::jsonb),
  ('d9100000-0000-4000-8000-000000000005', 2, '{
    "default_options": [
      {"id":"f9100000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
      {"id":"f9100000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
    ],
    "questions": [
      {"id":"f9200000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ],
    "audit": {"enabled":true,"passing_percent":80}
  }'::jsonb);
update public.checklist_template_versions
  set published_at = '2026-12-01T12:00:00Z'::timestamptz
  where id in (
    'd9100000-0000-4000-8000-000000000001',
    'd9100000-0000-4000-8000-000000000003',
    'd9100000-0000-4000-8000-000000000005'
  );
commit;

create function pg_temp.wait_for_lock_wait(p_pid integer, p_timeout interval)
returns void
language plpgsql
as $$
declare
  deadline timestamptz := clock_timestamp() + p_timeout;
begin
  loop
    exit when exists (
      select 1
      from pg_locks l
      join pg_stat_activity a on a.pid = l.pid
      where l.pid = p_pid
        and not l.granted
        and a.wait_event_type = 'Lock'
    );
    if clock_timestamp() > deadline then
      raise exception 'Timed out waiting for backend % to wait on a lock', p_pid;
    end if;
    perform pg_sleep(0.02);
  end loop;
end;
$$;

create function pg_temp.wait_async_done(p_conn text, p_timeout interval)
returns void
language plpgsql
as $$
declare
  deadline timestamptz := clock_timestamp() + p_timeout;
begin
  loop
    exit when dblink_is_busy(p_conn) = 0;
    if clock_timestamp() > deadline then
      raise exception 'Timed out waiting for dblink connection % query', p_conn;
    end if;
    perform pg_sleep(0.02);
  end loop;
end;
$$;

select dblink_connect('archive_conn', 'dbname=postgres');
select dblink_connect('create_conn', 'dbname=postgres');
select dblink_exec('archive_conn', 'set role authenticated');
select dblink_exec('create_conn', 'set role authenticated');

do $$
declare
  admin_id constant uuid := 'a9100000-0000-4000-8000-000000000001';
  worker_profile_id constant uuid := 'a9100000-0000-4000-8000-000000000002';
  v2_archive_template constant uuid := 'c9100000-0000-4000-8000-000000000001';
  v2_archive_version constant uuid := 'd9100000-0000-4000-8000-000000000001';
  legacy_archive_template constant uuid := 'c9100000-0000-4000-8000-000000000002';
  legacy_archive_version constant uuid := 'd9100000-0000-4000-8000-000000000002';
  v2_live_template constant uuid := 'c9100000-0000-4000-8000-000000000003';
  v2_live_version constant uuid := 'd9100000-0000-4000-8000-000000000003';
  legacy_live_template constant uuid := 'c9100000-0000-4000-8000-000000000004';
  legacy_live_version constant uuid := 'd9100000-0000-4000-8000-000000000004';
  unrelated_template constant uuid := 'c9100000-0000-4000-8000-000000000005';
  unrelated_version constant uuid := 'd9100000-0000-4000-8000-000000000005';
  v2_archive_key constant uuid := 'e9100000-0000-4000-8000-000000000001';
  v2_live_key constant uuid := 'e9100000-0000-4000-8000-000000000002';
  v2_live_fresh_key constant uuid := 'e9100000-0000-4000-8000-000000000003';
  definition jsonb := '{
    "default_options": [
      {"id":"f9100000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
      {"id":"f9100000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"}
    ],
    "questions": [
      {"id":"f9200000-0000-4000-8000-000000000001","prompt":"Extintor vigente","weight":10}
    ],
    "audit": {"enabled":true,"passing_percent":80}
  }'::jsonb;
  archive_pid integer;
  create_pid integer;
  archive_result jsonb;
  draft_result jsonb;
  created_id uuid;
  replay_id uuid;
  stored_at timestamptz;
  failure_code text;
  failure_message text;
begin
  perform * from dblink(
    'archive_conn',
    format('select set_config(%L, %L, false)', 'request.jwt.claim.sub', admin_id::text)
  ) as t(value text);
  perform * from dblink(
    'archive_conn',
    format('select set_config(%L, %L, false)', 'request.jwt.claims',
      json_build_object('sub', admin_id, 'role', 'authenticated')::text)
  ) as t(value text);
  perform * from dblink(
    'create_conn',
    format('select set_config(%L, %L, false)', 'request.jwt.claim.sub', admin_id::text)
  ) as t(value text);
  perform * from dblink(
    'create_conn',
    format('select set_config(%L, %L, false)', 'request.jwt.claims',
      json_build_object('sub', admin_id, 'role', 'authenticated')::text)
  ) as t(value text);
  select pid into archive_pid
    from dblink('archive_conn', 'select pg_backend_pid()') as t(pid integer);
  select pid into create_pid
    from dblink('create_conn', 'select pg_backend_pid()') as t(pid integer);
  if archive_pid is null or create_pid is null or archive_pid = create_pid then
    raise exception 'Could not establish two distinct real dblink sessions';
  end if;

  -- Scenario 1: archive wins. While the archive transaction holds the template
  -- row lock, unrelated draft maintenance on another template completes, then
  -- a fresh v2 assignment for the archived template waits and rejects after commit.
  perform dblink_exec('archive_conn', 'begin');
  select value::jsonb into archive_result
    from dblink(
      'archive_conn',
      format('select public.checklist_template_archive(%L::uuid)::text', v2_archive_template)
    ) as t(value text);
  if archive_result is null
    or archive_result ->> 'template_id' is distinct from v2_archive_template::text
    or archive_result ->> 'archived_at' is null then
    raise exception 'Concurrent archive result incorrect: %', archive_result;
  end if;
  if exists (
    select 1 from public.checklist_templates t
    where t.id = v2_archive_template and t.archived_at is not null
  ) then
    raise exception 'Uncommitted archive became visible to the orchestrator snapshot';
  end if;

  perform dblink_exec('create_conn', 'begin');
  perform dblink_send_query(
    'create_conn',
    format(
      'select public.checklist_template_v2_save_draft(%L::uuid, %L::uuid, %L, %L, %L::jsonb, null, null)::text',
      unrelated_template, unrelated_version, 'Unrelated maintained', 'vehicles', definition::text
    )
  );
  perform pg_temp.wait_async_done('create_conn', interval '5 seconds');
  select value::jsonb into draft_result
    from dblink_get_result('create_conn') as t(value text);
  perform * from dblink_get_result('create_conn') as t(value text);
  if draft_result is null
    or (draft_result ->> 'version')::integer is distinct from 2
    or draft_result ->> 'draft_revision' is null
    or draft_result ->> 'template_id' is distinct from unrelated_template::text then
    raise exception 'Unrelated draft maintenance blocked or failed under archive lock: %', draft_result;
  end if;
  perform dblink_exec('create_conn', 'rollback');

  perform dblink_exec('create_conn', 'begin');
  perform dblink_send_query(
    'create_conn',
    format(
      'select public.checklist_assignment_v2_create(%L::uuid, %L::uuid, date %L, %L::uuid)',
      v2_archive_version, worker_profile_id, '2026-12-27', v2_archive_key
    )
  );
  perform pg_temp.wait_for_lock_wait(create_pid, interval '5 seconds');
  if exists (
    select 1 from public.checklist_assignments a
    where a.template_version_id = v2_archive_version
  ) then
    raise exception 'Fresh assignment inserted while waiting on archive';
  end if;
  perform dblink_exec('archive_conn', 'commit');
  perform pg_temp.wait_async_done('create_conn', interval '5 seconds');
  failure_code := null; failure_message := null;
  begin
    perform * from dblink_get_result('create_conn') as t(id uuid);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published versioned checklist version not found.' then
    raise exception 'Archive-wins v2 wait did not reject correctly: % / %', failure_code, failure_message;
  end if;
  perform * from dblink_get_result('create_conn') as t(id uuid);
  perform dblink_exec('create_conn', 'rollback');
  select t.archived_at into stored_at
    from public.checklist_templates t where t.id = v2_archive_template;
  if stored_at is distinct from (archive_result ->> 'archived_at')::timestamptz
    or exists (select 1 from public.checklist_assignments a where a.template_version_id = v2_archive_version)
    or exists (select 1 from public.checklist_assignment_v2_create_receipts r where r.creation_key = v2_archive_key) then
    raise exception 'Archive-wins v2 rejection left assignment/receipt or wrong timestamp';
  end if;

  -- Scenario 2: archive wins for the legacy public assignment route.
  perform dblink_exec('archive_conn', 'begin');
  select value::jsonb into archive_result
    from dblink(
      'archive_conn',
      format('select public.checklist_template_archive(%L::uuid)::text', legacy_archive_template)
    ) as t(value text);
  if archive_result is null or archive_result ->> 'archived_at' is null then
    raise exception 'Legacy concurrent archive result incorrect: %', archive_result;
  end if;
  perform dblink_exec('create_conn', 'begin');
  perform dblink_send_query(
    'create_conn',
    format(
      'select public.checklist_assignment_create(%L::uuid, %L::uuid, date %L)',
      legacy_archive_version, worker_profile_id, '2026-12-27'
    )
  );
  perform pg_temp.wait_for_lock_wait(create_pid, interval '5 seconds');
  perform dblink_exec('archive_conn', 'commit');
  perform pg_temp.wait_async_done('create_conn', interval '5 seconds');
  failure_code := null; failure_message := null;
  begin
    perform * from dblink_get_result('create_conn') as t(id uuid);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published checklist version not found.' then
    raise exception 'Archive-wins legacy wait did not reject correctly: % / %', failure_code, failure_message;
  end if;
  perform * from dblink_get_result('create_conn') as t(id uuid);
  perform dblink_exec('create_conn', 'rollback');
  select t.archived_at into stored_at
    from public.checklist_templates t where t.id = legacy_archive_template;
  if stored_at is distinct from (archive_result ->> 'archived_at')::timestamptz
    or exists (select 1 from public.checklist_assignments a where a.template_version_id = legacy_archive_version) then
    raise exception 'Archive-wins legacy rejection left assignment or wrong timestamp';
  end if;

  -- Scenario 3: legacy assignment wins. The archive transaction waits until the
  -- create transaction commits, then archives without erasing the assignment.
  perform dblink_exec('create_conn', 'begin');
  select value::uuid into created_id
    from dblink(
      'create_conn',
      format(
        'select public.checklist_assignment_create(%L::uuid, %L::uuid, date %L)::text',
        legacy_live_version, worker_profile_id, '2026-12-28'
      )
    ) as t(value text);
  if created_id is null then
    raise exception 'Legacy assignment-wins create failed';
  end if;
  perform dblink_exec('archive_conn', 'begin');
  perform dblink_send_query(
    'archive_conn',
    format('select public.checklist_template_archive(%L::uuid)::text', legacy_live_template)
  );
  perform pg_temp.wait_for_lock_wait(archive_pid, interval '5 seconds');
  perform dblink_exec('create_conn', 'commit');
  perform pg_temp.wait_async_done('archive_conn', interval '5 seconds');
  select value::jsonb into archive_result
    from dblink_get_result('archive_conn') as t(value text);
  perform * from dblink_get_result('archive_conn') as t(value text);
  perform dblink_exec('archive_conn', 'commit');
  if archive_result is null
    or archive_result ->> 'template_id' is distinct from legacy_live_template::text
    or archive_result ->> 'archived_at' is null then
    raise exception 'Assignment-wins legacy archive result incorrect: %', archive_result;
  end if;
  select t.archived_at into stored_at
    from public.checklist_templates t where t.id = legacy_live_template;
  if stored_at is distinct from (archive_result ->> 'archived_at')::timestamptz
    or not exists (
      select 1 from public.checklist_assignments a
      where a.id = created_id
        and a.template_version_id = legacy_live_version
        and a.worker_id = worker_profile_id
        and a.due_on = date '2026-12-28'
        and a.title = 'Legacy assignment wins'
        and a.version = 1
    ) then
    raise exception 'Archive after legacy assignment creation erased or changed the existing assignment';
  end if;

  -- Scenario 4: v2 assignment wins, archive waits, assignment survives and its
  -- original idempotent request still replays after the archive commits.
  perform dblink_exec('create_conn', 'begin');
  select value::uuid into created_id
    from dblink(
      'create_conn',
      format(
        'select public.checklist_assignment_v2_create(%L::uuid, %L::uuid, date %L, %L::uuid)::text',
        v2_live_version, worker_profile_id, '2026-12-29', v2_live_key
      )
    ) as t(value text);
  if created_id is null then
    raise exception 'V2 assignment-wins create failed';
  end if;
  perform dblink_exec('archive_conn', 'begin');
  perform dblink_send_query(
    'archive_conn',
    format('select public.checklist_template_archive(%L::uuid)::text', v2_live_template)
  );
  perform pg_temp.wait_for_lock_wait(archive_pid, interval '5 seconds');
  perform dblink_exec('create_conn', 'commit');
  perform pg_temp.wait_async_done('archive_conn', interval '5 seconds');
  select value::jsonb into archive_result
    from dblink_get_result('archive_conn') as t(value text);
  perform * from dblink_get_result('archive_conn') as t(value text);
  perform dblink_exec('archive_conn', 'commit');
  if archive_result is null
    or archive_result ->> 'template_id' is distinct from v2_live_template::text
    or archive_result ->> 'archived_at' is null then
    raise exception 'Assignment-wins v2 archive result incorrect: %', archive_result;
  end if;
  select t.archived_at into stored_at
    from public.checklist_templates t where t.id = v2_live_template;
  if stored_at is distinct from (archive_result ->> 'archived_at')::timestamptz
    or not exists (
      select 1 from public.checklist_assignments a
      where a.id = created_id
        and a.template_version_id = v2_live_version
        and a.worker_id = worker_profile_id
        and a.due_on = date '2026-12-29'
        and a.title = 'V2 assignment wins'
        and a.version = 1
    ) then
    raise exception 'Archive after v2 assignment creation erased or changed the existing assignment';
  end if;
  select value::uuid into replay_id
    from dblink(
      'create_conn',
      format(
        'select public.checklist_assignment_v2_create(%L::uuid, %L::uuid, date %L, %L::uuid)::text',
        v2_live_version, worker_profile_id, '2026-12-29', v2_live_key
      )
    ) as t(value text);
  if replay_id is distinct from created_id then
    raise exception 'Assignment-wins v2 replay after archive returned a different id';
  end if;

  -- The ordinary fresh-selection route now refuses the committed archive with
  -- no lock wait or side effect.
  perform dblink_exec('create_conn', 'begin');
  perform dblink_send_query(
    'create_conn',
    format(
      'select public.checklist_assignment_v2_create(%L::uuid, %L::uuid, date %L, %L::uuid)',
      v2_live_version, worker_profile_id, '2026-12-30', v2_live_fresh_key
    )
  );
  perform pg_temp.wait_async_done('create_conn', interval '5 seconds');
  failure_code := null; failure_message := null;
  begin
    perform * from dblink_get_result('create_conn') as t(id uuid);
  exception when others then
    failure_code := sqlstate;
    failure_message := sqlerrm;
  end;
  if failure_code is distinct from 'P0002'
    or failure_message is distinct from 'Published versioned checklist version not found.' then
    raise exception 'Committed archive fresh v2 create mismatch: % / %', failure_code, failure_message;
  end if;
  perform * from dblink_get_result('create_conn') as t(id uuid);
  perform dblink_exec('create_conn', 'rollback');

  if (select count(*) from public.checklist_assignments a
      where a.template_version_id in (
        v2_archive_version, legacy_archive_version, legacy_live_version, v2_live_version
      )) is distinct from 2 then
    raise exception 'Concurrency scenarios left an unexpected assignment count';
  end if;
end;
$$;

select dblink_disconnect('archive_conn');
select dblink_disconnect('create_conn');

begin;
-- Fixtures were committed so both real sessions could observe them. The
-- published-model immutability trigger blocks test teardown deletes, so it is
-- disabled only inside this isolated cleanup transaction and restored before
-- commit.
alter table public.checklist_template_answer_models
  disable trigger checklist_template_answer_models_guard;
delete from public.checklist_assignment_v2_create_receipts
  where actor_id = 'a9100000-0000-4000-8000-000000000001';
delete from public.checklist_assignments
  where worker_id = 'a9100000-0000-4000-8000-000000000002'
    or template_version_id in (
      'd9100000-0000-4000-8000-000000000001',
      'd9100000-0000-4000-8000-000000000002',
      'd9100000-0000-4000-8000-000000000003',
      'd9100000-0000-4000-8000-000000000004',
      'd9100000-0000-4000-8000-000000000005'
    );
delete from public.checklist_template_answer_models
  where version_id in (
    'd9100000-0000-4000-8000-000000000001',
    'd9100000-0000-4000-8000-000000000003',
    'd9100000-0000-4000-8000-000000000005'
  );
alter table public.checklist_template_answer_models
  enable trigger checklist_template_answer_models_guard;
delete from public.checklist_template_versions
  where template_id in (
    'c9100000-0000-4000-8000-000000000001',
    'c9100000-0000-4000-8000-000000000002',
    'c9100000-0000-4000-8000-000000000003',
    'c9100000-0000-4000-8000-000000000004',
    'c9100000-0000-4000-8000-000000000005'
  );
delete from public.checklist_templates
  where id in (
    'c9100000-0000-4000-8000-000000000001',
    'c9100000-0000-4000-8000-000000000002',
    'c9100000-0000-4000-8000-000000000003',
    'c9100000-0000-4000-8000-000000000004',
    'c9100000-0000-4000-8000-000000000005'
  );
delete from public.app_profiles
  where user_id in (
    'a9100000-0000-4000-8000-000000000001',
    'a9100000-0000-4000-8000-000000000002'
  );
delete from auth.users
  where id in (
    'a9100000-0000-4000-8000-000000000001',
    'a9100000-0000-4000-8000-000000000002'
  );
commit;
