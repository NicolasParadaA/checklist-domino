-- Run only on a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_inspection_reads.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('99999999-9999-4999-8999-999999999999', 'authenticated', 'authenticated', 'reads-admin@example.test'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'reads-worker-a@example.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'reads-worker-b@example.test');
insert into public.app_profiles (user_id, role) values
  ('99999999-9999-4999-8999-999999999999', 'admin'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'worker'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'worker');

do $$
declare
  admin_id constant text := '99999999-9999-4999-8999-999999999999';
  worker_a constant text := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  worker_b constant text := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  first_items constant jsonb := '["Baliza", "Cinturón y hebilla", "Extintor"]';
  second_items constant jsonb := '["Extintor", "Baliza"]';
  answers_first constant jsonb := '[{"result": "conforme", "observation": null},
    {"result": "no_conforme", "observation": "Hebilla vencida"},
    {"result": "conforme", "observation": null}]';
  answers_second constant jsonb := '[{"result": "conforme", "observation": null},
    {"result": "no_conforme", "observation": "Baliza rota"}]';
  answers_b constant jsonb := '[{"result": "conforme", "observation": null},
    {"result": "conforme", "observation": null},
    {"result": "conforme", "observation": null}]';
  opened_keys constant text[] := array[
    'area', 'attempt_id', 'due_on', 'id', 'items', 'submitted_at',
    'template_version_id', 'title', 'version'
  ];
  saved public.checklist_template_versions;
  template_id uuid;
  first_version uuid;
  second_version uuid;
  assignment_a uuid;
  assignment_old uuid;
  assignment_a2 uuid;
  assignment_b uuid;
  attempt_old uuid;
  attempt_b uuid;
  opened jsonb;
  pending_docs jsonb;
  expected_pending jsonb;
  keys text[];
  stored public.checklist_inspection_attempts;
  before_assignments jsonb;
  after_assignments jsonb;
  before_attempts jsonb;
  after_attempts jsonb;
  denied_state text;
  unowned_id uuid;
begin
  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select * into saved from public.checklist_template_save_draft(null, null, 'Montacargas', 'vehicles', first_items);
  template_id := saved.template_id;
  first_version := saved.id;
  select * into saved from public.checklist_template_publish(template_id, first_version);
  assignment_a := public.checklist_assignment_create(first_version, worker_a::uuid, date '2027-01-31');
  assignment_old := public.checklist_assignment_create(first_version, worker_a::uuid, date '2020-01-05');
  assignment_b := public.checklist_assignment_create(first_version, worker_b::uuid, date '2026-12-20');
  select * into saved from public.checklist_template_save_draft(
    template_id, first_version, 'Montacargas 2027', 'premises', second_items
  );
  second_version := saved.id;
  select * into saved from public.checklist_template_publish(template_id, second_version);
  assignment_a2 := public.checklist_assignment_create(second_version, worker_a::uuid, date '2026-12-01');
  if assignment_a is null or assignment_old is null or assignment_a2 is null
    or assignment_b is null or first_version = second_version then
    raise exception 'The inspection read fixtures were not created';
  end if;

  -- A worker lists only their own pending checklists, oldest due date first.
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_pending() with ordinality
    as f(id, title, area, version, due_on, position);
  expected_pending := jsonb_build_array(
    jsonb_build_object('id', assignment_old, 'title', 'Montacargas', 'area', 'vehicles',
      'version', 1, 'due_on', date '2020-01-05'),
    jsonb_build_object('id', assignment_a2, 'title', 'Montacargas 2027', 'area', 'premises',
      'version', 2, 'due_on', date '2026-12-01'),
    jsonb_build_object('id', assignment_a, 'title', 'Montacargas', 'area', 'vehicles',
      'version', 1, 'due_on', date '2027-01-31')
  );
  if pending_docs is distinct from expected_pending then
    raise exception 'The pending inbox did not list the own assignments by due date: %', pending_docs;
  end if;

  -- The open document carries the exact pinned version, is already sent or not,
  -- and exposes no worker identity and no stored answers.
  opened := public.checklist_inspection_open(assignment_a);
  if jsonb_typeof(opened) is distinct from 'object' then
    raise exception 'The open document is not an object: %', opened;
  end if;
  select array_agg(k order by k) into keys from jsonb_object_keys(opened) as k;
  if keys is distinct from opened_keys then
    raise exception 'The open document exposes unexpected keys: %', keys;
  end if;
  if opened ->> 'id' is distinct from assignment_a::text
    or opened ->> 'title' is distinct from 'Montacargas'
    or opened ->> 'area' is distinct from 'vehicles'
    or (opened ->> 'version')::integer is distinct from 1
    or opened ->> 'due_on' is distinct from '2027-01-31'
    or opened ->> 'template_version_id' is distinct from first_version::text then
    raise exception 'The open document did not describe the pinned assignment: %', opened;
  end if;
  if opened -> 'items' is distinct from first_items then
    raise exception 'The open document did not keep the pinned published item order: %', opened -> 'items';
  end if;
  if opened -> 'attempt_id' is distinct from 'null'::jsonb
    or opened -> 'submitted_at' is distinct from 'null'::jsonb then
    raise exception 'An unsent assignment reported attempt metadata: %', opened;
  end if;
  opened := public.checklist_inspection_open(assignment_a2);
  if opened -> 'items' is distinct from second_items
    or (opened ->> 'version')::integer is distinct from 2
    or opened ->> 'template_version_id' is distinct from second_version::text then
    raise exception 'A newer assignment did not open its own pinned version: %', opened;
  end if;

  -- Another worker's assignment and an unknown identifier are indistinguishable.
  perform set_config('request.jwt.claim.sub', worker_b, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_b, 'role', 'authenticated')::text, true);
  for unowned_id in select unnest(array[assignment_a, gen_random_uuid()]) loop
    begin
      perform public.checklist_inspection_open(unowned_id);
      raise exception 'A worker opened an assignment that is not their own: %', unowned_id;
    exception when no_data_found then
      if sqlerrm is distinct from 'Assignment not found.' then raise; end if;
    end;
  end loop;
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_pending() with ordinality
    as f(id, title, area, version, due_on, position);
  expected_pending := jsonb_build_array(
    jsonb_build_object('id', assignment_b, 'title', 'Montacargas', 'area', 'vehicles',
      'version', 1, 'due_on', date '2026-12-20')
  );
  if pending_docs is distinct from expected_pending then
    raise exception 'A worker saw pending checklists that are not their own: %', pending_docs;
  end if;

  -- Sending the initial attempt is still the existing flow: it works after a
  -- past due date, a duplicate stays rejected, and the reads follow it.
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  attempt_old := public.checklist_inspection_submit(assignment_old, answers_first);
  begin
    perform public.checklist_inspection_submit(assignment_old, answers_first);
    raise exception 'A second initial attempt was accepted';
  exception when unique_violation then null; end;
  perform public.checklist_inspection_submit(assignment_a2, answers_second);
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_pending() with ordinality
    as f(id, title, area, version, due_on, position);
  expected_pending := jsonb_build_array(
    jsonb_build_object('id', assignment_a, 'title', 'Montacargas', 'area', 'vehicles',
      'version', 1, 'due_on', date '2027-01-31')
  );
  if pending_docs is distinct from expected_pending then
    raise exception 'A sent initial attempt stayed in the pending inbox: %', pending_docs;
  end if;
  opened := public.checklist_inspection_open(assignment_old);
  if opened ->> 'attempt_id' is distinct from attempt_old::text then
    raise exception 'The open document did not report the sent attempt: %', opened;
  end if;
  reset role;
  select * into stored from public.checklist_inspection_attempts t where t.id = attempt_old;
  if (opened ->> 'submitted_at')::timestamptz is distinct from stored.submitted_at then
    raise exception 'The open document did not report the real send time: %', opened;
  end if;
  if opened -> 'items' is distinct from first_items
    or opened ->> 'template_version_id' is distinct from first_version::text then
    raise exception 'Sending changed the pinned version of the open document: %', opened;
  end if;
  opened := public.checklist_inspection_open(assignment_a);
  if opened -> 'attempt_id' is distinct from 'null'::jsonb then
    raise exception 'An unsent assignment reported a foreign attempt: %', opened;
  end if;

  -- Sending the last pending assignment empties the inbox.
  perform set_config('request.jwt.claim.sub', worker_b, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_b, 'role', 'authenticated')::text, true);
  attempt_b := public.checklist_inspection_submit(assignment_b, answers_b);
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_pending() with ordinality
    as f(id, title, area, version, due_on, position);
  if pending_docs is not null then
    raise exception 'An eligible worker with nothing pending saw rows: %', pending_docs;
  end if;

  -- Missing or expired eligibility context is rejected without changing rows.
  reset role;
  select jsonb_agg(to_jsonb(a) order by a.id) into before_assignments from public.checklist_assignments a;
  select jsonb_agg(to_jsonb(t) order by t.id) into before_attempts
    from public.checklist_inspection_attempts t;
  if before_assignments is null or before_attempts is null then
    raise exception 'The eligibility fixtures were not stored';
  end if;
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  for denied_state in select unnest(array['role', 'profile', 'banned', 'deleted']) loop
    if denied_state = 'role' then
      update public.app_profiles set role = 'admin' where user_id = worker_a::uuid;
    elsif denied_state = 'profile' then
      delete from public.app_profiles where user_id = worker_a::uuid;
    elsif denied_state = 'banned' then
      update auth.users set banned_until = clock_timestamp() + interval '1 hour'
        where id = worker_a::uuid;
    else
      update auth.users set deleted_at = clock_timestamp() where id = worker_a::uuid;
    end if;
    set local role authenticated;
    begin
      perform public.checklist_inspection_open(assignment_a);
      raise exception 'An ineligible account opened an inspection: %', denied_state;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only workers can open an inspection.' then raise; end if;
    end;
    begin
      perform count(*) from public.checklist_inspection_pending();
      raise exception 'An ineligible account read pending checklists: %', denied_state;
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'Only workers can read their pending checklists.' then raise; end if;
    end;
    reset role;
    insert into public.app_profiles (user_id, role) values (worker_a::uuid, 'worker')
      on conflict (user_id) do update set role = 'worker';
    update auth.users set banned_until = null, deleted_at = null where id = worker_a::uuid;
  end loop;

  -- An already elapsed ban is eligible again.
  update auth.users set banned_until = clock_timestamp() - interval '1 hour'
    where id = worker_a::uuid;
  set local role authenticated;
  select jsonb_agg(to_jsonb(f) - 'position' order by f.position) into pending_docs
  from public.checklist_inspection_pending() with ordinality
    as f(id, title, area, version, due_on, position);
  opened := public.checklist_inspection_open(assignment_a);
  reset role;
  if pending_docs is distinct from expected_pending
    or opened ->> 'id' is distinct from assignment_a::text then
    raise exception 'An elapsed ban was not eligible: %, %', pending_docs, opened;
  end if;

  select jsonb_agg(to_jsonb(a) order by a.id) into after_assignments from public.checklist_assignments a;
  select jsonb_agg(to_jsonb(t) order by t.id) into after_attempts
    from public.checklist_inspection_attempts t;
  if after_assignments is distinct from before_assignments
    or after_attempts is distinct from before_attempts then
    raise exception 'A read or denied read changed stored assignments or attempts';
  end if;

  -- Only authenticated callers reach the two new reads, direct reads are not
  -- broadened, and both definitions stay stable, definer-owned and hardened.
  if has_function_privilege('anon', 'public.checklist_inspection_open(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_inspection_pending()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_inspection_open(uuid)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.checklist_inspection_pending()', 'EXECUTE') then
    raise exception 'The inspection reads are not limited to authenticated RPC callers';
  end if;
  if has_table_privilege('authenticated', 'public.checklist_inspection_attempts', 'SELECT')
    or has_table_privilege('anon', 'public.checklist_assignments', 'SELECT')
    or has_table_privilege('anon', 'public.checklist_template_versions', 'SELECT')
    or has_table_privilege('authenticated', 'public.checklist_assignments', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_assignments', 'UPDATE')
    or has_table_privilege('authenticated', 'public.checklist_assignments', 'DELETE')
    or has_table_privilege('authenticated', 'public.checklist_template_versions', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_template_versions', 'UPDATE') then
    raise exception 'The inspection reads broadened direct table access';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'checklist_inspection_open'
      and p.prosecdef and p.provolatile = 's'
      and p.prorettype = 'jsonb'::regtype
      and array_length(p.proconfig, 1) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'The open function is not stable and definer-owned with an empty search path';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'checklist_inspection_pending'
      and p.prosecdef and p.provolatile = 's'
      and pg_get_function_result(p.oid)
        = 'TABLE(id uuid, title text, area text, version integer, due_on date)'
      and array_length(p.proconfig, 1) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'The pending function is not stable and definer-owned with an empty search path';
  end if;
end;
$$;

rollback;
