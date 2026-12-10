-- Run only on a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_assignments.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'assignments-admin@example.test'),
  ('44444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'assignments-worker-a@example.test'),
  ('55555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'assignments-worker-b@example.test');
insert into public.app_profiles (user_id, role) values
  ('33333333-3333-4333-8333-333333333333', 'admin'),
  ('44444444-4444-4444-8444-444444444444', 'worker'),
  ('55555555-5555-4555-8555-555555555555', 'worker');

do $$
declare
  admin_id constant text := '33333333-3333-4333-8333-333333333333';
  worker_a constant text := '44444444-4444-4444-8444-444444444444';
  worker_b constant text := '55555555-5555-4555-8555-555555555555';
  first_items constant jsonb := '["Baliza", "Cinturón y hebilla"]';
  second_items constant jsonb := '["Extintor"]';
  first_due constant date := date '2026-12-12';
  saved public.checklist_template_versions;
  published_first jsonb;
  template_id uuid;
  first_version uuid;
  second_version uuid;
  assignment_a uuid;
  assignment_b uuid;
  assignment_c uuid;
  stored public.checklist_assignments;
  visible integer;
  before_assignments jsonb;
  after_assignments jsonb;
begin
  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select * into saved from public.checklist_template_save_draft(null, null, 'Montacargas', 'vehicles', first_items);
  template_id := saved.template_id;
  first_version := saved.id;
  select * into saved from public.checklist_template_publish(template_id, first_version);
  if saved.published_at is null then
    raise exception 'The first template version was not published';
  end if;
  published_first := to_jsonb(saved);

  assignment_a := public.checklist_assignment_create(first_version, worker_a::uuid, first_due);
  if assignment_a is null then
    raise exception 'Creating an assignment returned no identifier';
  end if;

  select * into saved from public.checklist_template_save_draft(
    template_id, first_version, 'Montacargas 2027', 'premises', second_items
  );
  second_version := saved.id;
  begin
    perform public.checklist_assignment_create(second_version, worker_a::uuid, first_due);
    raise exception 'An unpublished draft version was assigned';
  exception when no_data_found then null; end;
  begin
    perform public.checklist_assignment_create(first_version, admin_id::uuid, first_due);
    raise exception 'An administrator was assigned as a worker';
  exception when no_data_found then null; end;
  begin
    perform public.checklist_assignment_create(first_version, gen_random_uuid(), first_due);
    raise exception 'An unknown worker was assigned';
  exception when no_data_found then null; end;
  begin
    perform public.checklist_assignment_create(first_version, worker_a::uuid, null::date);
    raise exception 'A missing due date was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.checklist_assignment_create(first_version, worker_a::uuid, 'infinity'::date);
    raise exception 'A non-finite due date was accepted';
  exception when invalid_parameter_value then null; end;

  reset role;
  select count(*) into visible from public.checklist_assignments;
  if visible is distinct from 1 then
    raise exception 'A rejected assignment changed the stored rows';
  end if;

  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from public.checklist_assignments) then
    raise exception 'An administrator can read assignments directly';
  end if;
  begin
    insert into public.checklist_assignments (template_version_id, worker_id, due_on, title, area, version)
      values (first_version, worker_a::uuid, first_due, 'Forged', 'vehicles', 1);
    raise exception 'An administrator can write an assignment directly';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', worker_b, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_b, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.checklist_assignments) then
    raise exception 'A worker without assignments read an assignment';
  end if;
  begin
    perform public.checklist_assignment_create(first_version, worker_b::uuid, first_due);
    raise exception 'A worker can create an assignment';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_assignment_workers();
    raise exception 'A worker can list the worker directory';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  assignment_b := public.checklist_assignment_create(first_version, worker_b::uuid, date '2026-12-20');
  if assignment_b is null or assignment_b = assignment_a then
    raise exception 'The second assignment identifier is missing or reused';
  end if;

  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  select count(*) into visible from public.checklist_assignments;
  if visible is distinct from 1 then
    raise exception 'A worker does not see exactly one own assignment';
  end if;
  select * into stored from public.checklist_assignments a where a.id = assignment_a;
  if stored.id is null
    or stored.template_version_id is distinct from first_version
    or stored.worker_id is distinct from worker_a::uuid
    or stored.due_on is distinct from first_due
    or stored.title is distinct from 'Montacargas'
    or stored.area is distinct from 'vehicles'
    or stored.version is distinct from 1 then
    raise exception 'The assignment does not pin the published version summary and due date';
  end if;
  if exists (select 1 from public.checklist_assignments a where a.id = assignment_b) then
    raise exception 'A worker can read the assignment of another worker';
  end if;

  perform set_config('request.jwt.claim.sub', worker_b, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_b, 'role', 'authenticated')::text, true);
  select count(*) into visible from public.checklist_assignments;
  if visible is distinct from 1
    or not exists (select 1 from public.checklist_assignments a where a.id = assignment_b) then
    raise exception 'The other worker does not see exactly their own assignment';
  end if;
  if exists (select 1 from public.checklist_assignments a where a.id = assignment_a) then
    raise exception 'The other worker can read a foreign assignment';
  end if;

  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  select * into saved from public.checklist_template_publish(template_id, second_version);
  if saved.published_at is null or saved.version is distinct from 2 then
    raise exception 'The second template version was not published';
  end if;
  if not exists (select 1 from public.checklist_template_versions v
    where v.id = first_version and to_jsonb(v) = published_first) then
    raise exception 'Publishing a newer version altered the previous one';
  end if;
  assignment_c := public.checklist_assignment_create(second_version, worker_a::uuid, date '2026-12-31');

  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  select * into stored from public.checklist_assignments a where a.id = assignment_a;
  if stored.template_version_id is distinct from first_version
    or stored.title is distinct from 'Montacargas'
    or stored.area is distinct from 'vehicles'
    or stored.version is distinct from 1
    or stored.due_on is distinct from first_due then
    raise exception 'Publishing a newer version changed an existing assignment';
  end if;
  select * into stored from public.checklist_assignments a where a.id = assignment_c;
  if stored.template_version_id is distinct from second_version
    or stored.title is distinct from 'Montacargas 2027'
    or stored.area is distinct from 'premises'
    or stored.version is distinct from 2
    or stored.due_on is distinct from date '2026-12-31' then
    raise exception 'A newer assignment did not pin its own published version';
  end if;

  reset role;
  select jsonb_agg(to_jsonb(a) order by a.id) into before_assignments from public.checklist_assignments a;
  if jsonb_array_length(before_assignments) is distinct from 3 then
    raise exception 'Expected exactly three assignments before checking permissions';
  end if;

  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    update public.checklist_assignments a set title = 'Worker' where a.id = assignment_a;
    raise exception 'A worker can change an assignment directly';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.checklist_assignments a where a.id = assignment_a;
    raise exception 'A worker can delete an assignment directly';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_assignment_workers();
    raise exception 'A worker can list workers while holding assignments';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  begin
    update public.checklist_assignments a set due_on = date '2027-01-01' where a.id = assignment_a;
    raise exception 'An administrator can change an assignment directly';
  exception when insufficient_privilege then null; end;
  select count(*) into visible from public.checklist_assignment_workers();
  if visible is distinct from 2 then
    raise exception 'The worker directory does not list exactly the two workers';
  end if;
  if not exists (select 1 from public.checklist_assignment_workers() w
    where w.id = worker_a::uuid and w.email = 'assignments-worker-a@example.test')
    or not exists (select 1 from public.checklist_assignment_workers() w
      where w.id = worker_b::uuid and w.email = 'assignments-worker-b@example.test') then
    raise exception 'The worker directory does not identify the workers';
  end if;
  if exists (select 1 from public.checklist_assignment_workers() w where w.id = admin_id::uuid) then
    raise exception 'The worker directory lists an administrator';
  end if;

  reset role;
  update public.app_profiles set role = 'admin' where user_id = worker_a::uuid;
  perform set_config('request.jwt.claim.sub', worker_a, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from public.checklist_assignments) then
    raise exception 'A worker promoted to administrator kept assignment read access';
  end if;
  reset role;
  update public.app_profiles set role = 'worker' where user_id = worker_a::uuid;
  update public.app_profiles set role = 'worker' where user_id = admin_id::uuid;
  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.checklist_assignment_create(first_version, worker_b::uuid, first_due);
    raise exception 'Assignment creation does not follow the live administrator role';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_assignment_workers();
    raise exception 'The worker directory does not follow the live administrator role';
  exception when insufficient_privilege then null; end;
  reset role;
  update public.app_profiles set role = 'admin' where user_id = admin_id::uuid;

  if has_function_privilege('anon', 'public.checklist_assignment_create(uuid,uuid,date)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_assignment_workers()', 'EXECUTE')
    or has_table_privilege('anon', 'public.checklist_assignments', 'SELECT')
    or has_table_privilege('anon', 'public.checklist_assignments', 'INSERT') then
    raise exception 'Anonymous access to the assignment API is available';
  end if;
  if has_table_privilege('authenticated', 'public.checklist_assignments', 'INSERT')
    or has_table_privilege('authenticated', 'public.checklist_assignments', 'UPDATE')
    or has_table_privilege('authenticated', 'public.checklist_assignments', 'DELETE') then
    raise exception 'Authenticated clients can write assignments without the RPC';
  end if;

  select jsonb_agg(to_jsonb(a) order by a.id) into after_assignments from public.checklist_assignments a;
  if after_assignments is distinct from before_assignments then
    raise exception 'A denied operation changed stored assignments';
  end if;
end;
$$;

rollback;
