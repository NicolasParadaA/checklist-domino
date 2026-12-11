-- Run only on a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_inspection_attempts.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('66666666-6666-4666-8666-666666666666', 'authenticated', 'authenticated', 'inspection-admin@example.test'),
  ('77777777-7777-4777-8777-777777777777', 'authenticated', 'authenticated', 'inspection-worker-a@example.test'),
  ('88888888-8888-4888-8888-888888888888', 'authenticated', 'authenticated', 'inspection-worker-b@example.test');
insert into public.app_profiles (user_id, role) values
  ('66666666-6666-4666-8666-666666666666', 'admin'),
  ('77777777-7777-4777-8777-777777777777', 'worker'),
  ('88888888-8888-4888-8888-888888888888', 'worker');

do $$
declare
  admin_id constant text := '66666666-6666-4666-8666-666666666666';
  worker_a constant text := '77777777-7777-4777-8777-777777777777';
  worker_b constant text := '88888888-8888-4888-8888-888888888888';
  first_items constant jsonb := '["Baliza", "Cinturón y hebilla", "Extintor"]';
  second_items constant jsonb := '["Baliza"]';
  answers_a constant jsonb := '[{"result": "conforme", "observation": null},
    {"result": "conforme", "observation": "  En orden  "},
    {"result": "no_conforme", "observation": "Falta presión"}]';
  expected_a constant jsonb := '[{"result": "conforme", "observation": null},
    {"result": "conforme", "observation": "En orden"},
    {"result": "no_conforme", "observation": "Falta presión"}]';
  saved public.checklist_template_versions;
  template_id uuid;
  first_version uuid;
  second_version uuid;
  assignment_a uuid;
  assignment_b uuid;
  assignment_c uuid;
  attempt_a uuid;
  attempt_c uuid;
  started_at timestamptz;
  finished_at timestamptz;
  stored public.checklist_inspection_attempts;
  rejected jsonb;
  visible integer;
  before_attempts jsonb;
  after_attempts jsonb;
  denied_status text;
begin
  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select * into saved from public.checklist_template_save_draft(null, null, 'Montacargas', 'vehicles', first_items);
  template_id := saved.template_id;
  first_version := saved.id;
  select * into saved from public.checklist_template_publish(template_id, first_version);
  assignment_a := public.checklist_assignment_create(first_version, worker_a::uuid, date '2020-01-05');
  assignment_b := public.checklist_assignment_create(first_version, worker_b::uuid, date '2026-12-20');
  select * into saved from public.checklist_template_save_draft(
    template_id, first_version, 'Montacargas 2027', 'premises', second_items
  );
  second_version := saved.id;
  select * into saved from public.checklist_template_publish(template_id, second_version);
  assignment_c := public.checklist_assignment_create(second_version, worker_a::uuid, date '2027-01-31');
  if assignment_a is null or assignment_b is null or assignment_c is null
    or first_version = second_version then
    raise exception 'The inspection fixtures were not created';
  end if;

  -- Submission is limited to the addressed worker; a foreign or unknown
  -- assignment is reported as missing rather than confirmed.
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_submit(assignment_b, answers_a);
    raise exception 'A worker sent the checklist of another worker';
  exception when no_data_found then null; end;
  begin
    perform public.checklist_inspection_submit(gen_random_uuid(), answers_a);
    raise exception 'A worker sent an unknown assignment';
  exception when no_data_found then null; end;

  -- Malformed, incomplete and non-conforming answers are rejected.
  for rejected in select unnest(array[
    null::jsonb,
    '{"result": "conforme"}'::jsonb,
    '[]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}, {"result": "conforme"}, {"result": "conforme"}]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}, {"result": "conform"}]'::jsonb,
    '["conforme", "conforme", "conforme"]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}, {"result": "no_conforme"}]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}, {"result": "no_conforme", "observation": "   "}]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}, {"result": "no_conforme", "observation": "\t\n"}]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}, {"result": "no_conforme", "observation": "\u00a0"}]'::jsonb,
    '[{"result": "conforme"}, {"result": "conforme"}, {"result": "no_conforme", "observation": "\u202f"}]'::jsonb,
    '[{"result": "conforme", "observation": 7}, {"result": "conforme"}, {"result": "conforme"}]'::jsonb
  ]) loop
    begin
      perform public.checklist_inspection_submit(assignment_a, rejected);
      raise exception 'A malformed answer list was accepted: %', rejected;
    exception when invalid_parameter_value then null; end;
  end loop;

  reset role;
  select count(*) into visible from public.checklist_inspection_attempts;
  if visible is distinct from 0 then
    raise exception 'A rejected answer list stored an attempt';
  end if;

  -- A valid submission is recorded as sent immediately, with the real send
  -- time even when the due date has passed.
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  started_at := clock_timestamp();
  attempt_a := public.checklist_inspection_submit(assignment_a, answers_a);
  finished_at := clock_timestamp();
  if attempt_a is null then
    raise exception 'Sending an inspection returned no attempt identifier';
  end if;
  begin
    perform public.checklist_inspection_submit(assignment_a, answers_a);
    raise exception 'A second initial attempt was accepted';
  exception when unique_violation then null; end;

  reset role;
  select count(*) into visible from public.checklist_inspection_attempts;
  if visible is distinct from 1 then
    raise exception 'Expected exactly one stored attempt after the duplicate rejection';
  end if;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_a;
  if stored.assignment_id is distinct from assignment_a
    or stored.attempt_no is distinct from 1
    or stored.template_version_id is distinct from first_version
    or stored.worker_id is distinct from worker_a::uuid
    or stored.status is distinct from 'submitted'
    or stored.answers is distinct from expected_a then
    raise exception 'The attempt did not pin the exact assigned version, author and normalized answers';
  end if;
  if stored.submitted_at is null
    or stored.submitted_at < started_at
    or stored.submitted_at > finished_at
    or stored.submitted_at::date <= date '2020-01-05' then
    raise exception 'The attempt did not store the actual server send time for a past due date';
  end if;

  -- The table itself refuses a duplicate initial attempt and invalid states.
  begin
    insert into public.checklist_inspection_attempts
      (assignment_id, attempt_no, template_version_id, worker_id, answers, status, submitted_at)
      values (assignment_a, 1, first_version, worker_a::uuid, expected_a, 'submitted', clock_timestamp());
    raise exception 'The table accepted a duplicate initial attempt';
  exception when unique_violation then null; end;
  begin
    insert into public.checklist_inspection_attempts
      (assignment_id, attempt_no, template_version_id, worker_id, answers, status, submitted_at)
      values (assignment_a, 2, first_version, worker_a::uuid, expected_a, 'draft', clock_timestamp());
    raise exception 'The table accepted an unknown attempt status';
  exception when check_violation then null; end;
  begin
    insert into public.checklist_inspection_attempts
      (assignment_id, attempt_no, template_version_id, worker_id, answers, status, submitted_at)
      values (assignment_a, 0, first_version, worker_a::uuid, expected_a, 'submitted', clock_timestamp());
    raise exception 'The table accepted attempt number zero';
  exception when check_violation then null; end;
  begin
    insert into public.checklist_inspection_attempts
      (assignment_id, attempt_no, template_version_id, worker_id, answers, status, submitted_at)
      values (assignment_a, 3, first_version, worker_a::uuid, '{"result": "conforme"}', 'submitted', clock_timestamp());
    raise exception 'The table accepted answers that are not an array';
  exception when check_violation then null; end;
  select count(*) into visible from public.checklist_inspection_attempts;
  if visible is distinct from 1 then
    raise exception 'A rejected direct insert stored an attempt';
  end if;

  -- A submitted attempt is immutable and unreadable from client roles.
  select jsonb_agg(to_jsonb(t) order by t.id) into before_attempts
    from public.checklist_inspection_attempts t;
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    select count(*) into visible from public.checklist_inspection_attempts;
    raise exception 'A worker read attempts directly';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.checklist_inspection_attempts
      (assignment_id, attempt_no, template_version_id, worker_id, answers, status, submitted_at)
      values (assignment_b, 1, first_version, worker_b::uuid, expected_a, 'submitted', clock_timestamp());
    raise exception 'A worker wrote an attempt directly';
  exception when insufficient_privilege then null; end;
  begin
    update public.checklist_inspection_attempts t set answers = '[]'::jsonb where t.id = attempt_a;
    raise exception 'A worker changed a sent attempt directly';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.checklist_inspection_attempts t where t.id = attempt_a;
    raise exception 'A worker deleted a sent attempt directly';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  begin
    perform public.checklist_inspection_submit(assignment_a, answers_a);
    raise exception 'An administrator sent an inspection';
  exception when insufficient_privilege then null; end;
  begin
    select count(*) into visible from public.checklist_inspection_attempts;
    raise exception 'An administrator read attempts directly';
  exception when insufficient_privilege then null; end;
  begin
    update public.checklist_inspection_attempts t set status = 'submitted' where t.id = attempt_a;
    raise exception 'An administrator changed a sent attempt directly';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.checklist_inspection_attempts t where t.id = attempt_a;
    raise exception 'An administrator deleted a sent attempt directly';
  exception when insufficient_privilege then null; end;

  reset role;
  select jsonb_agg(to_jsonb(t) order by t.id) into after_attempts
    from public.checklist_inspection_attempts t;
  if after_attempts is distinct from before_attempts then
    raise exception 'A denied operation changed stored attempts';
  end if;

  -- The worker role is checked live, and a newer published version does not
  -- change the version recorded for an assignment.
  update public.app_profiles set role = 'admin' where user_id = worker_a::uuid;
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_inspection_submit(assignment_c, '[{"result": "conforme"}]');
    raise exception 'A worker promoted to administrator kept submission access';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.app_profiles set role = 'worker' where user_id = worker_a::uuid;
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);

  -- Auth status can change without changing the worker profile or claims.
  for denied_status in select unnest(array['banned', 'deleted']) loop
    update auth.users
      set banned_until = case when denied_status = 'banned'
            then clock_timestamp() + interval '1 hour' end,
          deleted_at = case when denied_status = 'deleted' then clock_timestamp() end
      where id = worker_a::uuid;
    set local role authenticated;
    begin
      perform public.checklist_inspection_submit(assignment_c, '[{"result": "conforme"}]');
      raise exception 'An inactive account sent an inspection: %', denied_status;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only workers can send an inspection.' then
        raise;
      end if;
    end;
    reset role;
    if exists (select 1 from public.checklist_inspection_attempts t where t.assignment_id = assignment_c) then
      raise exception 'A rejected account stored an attempt: %', denied_status;
    end if;
  end loop;
  update auth.users
    set banned_until = clock_timestamp() - interval '1 hour', deleted_at = null
    where id = worker_a::uuid;
  set local role authenticated;
  attempt_c := public.checklist_inspection_submit(assignment_c, '[{"result": "conforme"}]');
  reset role;
  if attempt_c is null or attempt_c = attempt_a then
    raise exception 'The second assignment did not store its own attempt';
  end if;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_c;
  if stored.template_version_id is distinct from second_version
    or stored.attempt_no is distinct from 1
    or stored.worker_id is distinct from worker_a::uuid
    or stored.answers is distinct from '[{"result": "conforme", "observation": null}]'::jsonb then
    raise exception 'A newer assignment did not pin its own version or an absent observation';
  end if;
  if not exists (select 1 from public.checklist_inspection_attempts t
    where t.id = attempt_a and t.template_version_id = first_version) then
    raise exception 'Publishing a newer version changed a recorded attempt version';
  end if;
  select count(*) into visible from public.checklist_inspection_attempts;
  if visible is distinct from 2 then
    raise exception 'Expected exactly two stored attempts';
  end if;

  -- Only authenticated clients reach the RPC, nothing else is exposed in T1,
  -- and the definition keeps a hardened search path.
  if has_function_privilege('anon', 'public.checklist_inspection_submit(uuid,jsonb)', 'EXECUTE')
    or has_table_privilege('anon', 'public.checklist_inspection_attempts', 'SELECT')
    or has_table_privilege('anon', 'public.checklist_inspection_attempts', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'SELECT')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'UPDATE')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'DELETE') then
    raise exception 'Attempt rows or the submit API are reachable without the RPC';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'checklist_inspection_submit'
      and p.prosecdef
      and array_length(p.proconfig, 1) = 1
      and p.proconfig[1] like 'search_path=%'
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'The submit function is not security definer with an empty search path';
  end if;
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'checklist_inspection_attempts' and c.relrowsecurity
  ) then
    raise exception 'Inspection attempts are not protected by row level security';
  end if;
end;
$$;

rollback;
