-- Run only against a disposable Supabase database after applying the migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_inspection_history.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'authenticated', 'authenticated', 'history-admin@example.test'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'authenticated', 'authenticated', 'history-worker-a@example.test'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'authenticated', 'authenticated', 'history-worker-b@example.test');
insert into public.app_profiles (user_id, role) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'admin'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'worker'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'worker');

do $$
declare
  admin_id constant uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  worker_a constant uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  worker_b constant uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  attempt_a constant uuid := '11111111-aaaa-4aaa-8aaa-111111111111';
  attempt_b constant uuid := '22222222-aaaa-4aaa-8aaa-222222222222';
  items_v1 constant jsonb := '["Baliza", "Cinturón y hebilla"]';
  items_v2 constant jsonb := '["Extintor", "Baliza"]';
  answers_v1 constant jsonb := '[{"result":"conforme","observation":null}, {"result":"no_conforme","observation":"Hebilla vencida"}]';
  answers_v2 constant jsonb := '[{"result":"no_conforme","observation":"Extintor ausente"}, {"result":"conforme","observation":null}]';
  saved public.checklist_template_versions;
  template_id uuid;
  version_v1 uuid;
  version_v2 uuid;
  assignment_a uuid;
  assignment_b uuid;
  assignment_c uuid;
  attempt_c uuid;
  time_a timestamptz;
  time_b timestamptz;
  time_c timestamptz;
  h record;
  opened jsonb;
  snapshot jsonb;
  denial text;
begin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  saved := public.checklist_template_save_draft(null, null, 'Montacargas', 'vehicles', items_v1);
  version_v1 := saved.id;
  template_id := saved.template_id;
  perform public.checklist_template_publish(template_id, version_v1);
  assignment_a := public.checklist_assignment_create(version_v1, worker_a, date '2026-12-20');
  assignment_b := public.checklist_assignment_create(version_v1, worker_b, date '2026-12-21');

  saved := public.checklist_template_save_draft(template_id, version_v1, 'Montacargas revisado', 'premises', items_v2);
  version_v2 := saved.id;
  perform public.checklist_template_publish(template_id, version_v2);
  assignment_c := public.checklist_assignment_create(version_v2, worker_a, date '2026-12-22');

  perform set_config('request.jwt.claim.sub', worker_a::text, true);
  attempt_c := public.checklist_inspection_submit(assignment_c, answers_v2);
  opened := public.checklist_inspection_open(assignment_c);
  time_c := (opened ->> 'submitted_at')::timestamptz;
  if time_c is null or (opened ->> 'attempt_id')::uuid is distinct from attempt_c then
    raise exception 'The worker cannot read back the submitted attempt and server time';
  end if;
  reset role;

  -- Seed older attempts for exact timestamp boundaries without depending on clock granularity.
  time_a := time_c - interval '2 hours';
  time_b := time_c - interval '1 hour';
  insert into public.checklist_inspection_attempts
    (id, assignment_id, attempt_no, template_version_id, worker_id, answers, submitted_at) values
    (attempt_a, assignment_a, 1, version_v1, worker_a, answers_v1, time_a),
    (attempt_b, assignment_b, 1, version_v1, worker_b, answers_v1, time_b);

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  if array(select v.attempt_id from public.checklist_inspection_history() v)
    is distinct from array[attempt_c, attempt_b, attempt_a] then
    raise exception 'Unfiltered history does not return the three attempts newest first';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_area => 'vehicles') v)
    is distinct from array[attempt_b, attempt_a] then
    raise exception 'Area filter does not use the assignment snapshot';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_from => time_b) v)
    is distinct from array[attempt_c, attempt_b] then
    raise exception 'Lower time boundary must include the attempt at that instant';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_to => time_b) v)
    is distinct from array[attempt_a] then
    raise exception 'Upper time boundary must exclude the attempt at that instant';
  end if;
  if array(select v.attempt_id from public.checklist_inspection_history(p_worker_id => worker_b) v)
    is distinct from array[attempt_b] then
    raise exception 'Worker filter does not isolate the selected worker';
  end if;

  select * into strict h from public.checklist_inspection_history('vehicles', time_a, time_b, worker_a);
  if h.worker_id is distinct from worker_a or h.assignment_id is distinct from assignment_a
    or h.attempt_id is distinct from attempt_a or h.attempt_no is distinct from 1
    or h.title is distinct from 'Montacargas' or h.area is distinct from 'vehicles'
    or h.template_version_id is distinct from version_v1 or h.version is distinct from 1
    or h.items is distinct from items_v1 or h.answers is distinct from answers_v1
    or h.status is distinct from 'submitted' or h.submitted_at is distinct from time_a then
    raise exception 'Combined history filters did not preserve the original attempt';
  end if;
  select * into strict h from public.checklist_inspection_history('premises', time_c, null, worker_a);
  if h.attempt_id is distinct from attempt_c or h.template_version_id is distinct from version_v2
    or h.assignment_id is distinct from assignment_c or h.title is distinct from 'Montacargas revisado'
    or h.version is distinct from 2 or h.items is distinct from items_v2
    or h.answers is distinct from answers_v2 or h.status is distinct from 'submitted'
    or h.submitted_at is distinct from time_c then
    raise exception 'History did not preserve the actual submitted attempt and its server time';
  end if;
  select jsonb_agg(to_jsonb(v) order by v.submitted_at desc, v.attempt_id desc) into snapshot
    from public.checklist_inspection_history() v;
  reset role;

  if has_function_privilege('anon', 'public.checklist_inspection_history(text,timestamptz,timestamptz,uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_inspection_history(text,timestamptz,timestamptz,uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'SELECT') then
    raise exception 'History must be available only through the authenticated RPC';
  end if;
  set local role anon;
  begin
    perform * from public.checklist_inspection_history();
    raise exception 'An anonymous caller could read the history';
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
    set local role authenticated;
    begin
      perform * from public.checklist_inspection_history();
      raise exception 'An ineligible authenticated caller could read the history: %', denial;
    exception when insufficient_privilege then null;
    end;
    reset role;
    insert into public.app_profiles (user_id, role) values (admin_id, 'admin')
      on conflict (user_id) do update set role = 'admin';
    update auth.users set banned_until = null, deleted_at = null where id = admin_id;
  end loop;

  set local role authenticated;
  if (select jsonb_agg(to_jsonb(v) order by v.submitted_at desc, v.attempt_id desc)
    from public.checklist_inspection_history() v) is distinct from snapshot then
    raise exception 'Denied calls changed the history visible to an eligible administrator';
  end if;
  reset role;
end;
$$;

rollback;
