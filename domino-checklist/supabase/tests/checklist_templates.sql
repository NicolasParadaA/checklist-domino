-- Run only on a disposable Supabase database after applying both migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_templates.sql
begin;

insert into auth.users (id, aud, role, email) values
  ('11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'templates-admin@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'templates-worker@example.test');
insert into public.app_profiles (user_id, role) values
  ('11111111-1111-4111-8111-111111111111', 'admin'),
  ('22222222-2222-4222-8222-222222222222', 'worker');

do $$
declare
  admin_id constant text := '11111111-1111-4111-8111-111111111111';
  worker_id constant text := '22222222-2222-4222-8222-222222222222';
  v1_id uuid;
  template_id uuid;
  ordered_items constant jsonb := '["Baliza", "Cinturón y hebilla"]';
  saved public.checklist_template_versions;
  published public.checklist_template_versions;
  next_draft public.checklist_template_versions;
  before_versions jsonb;
  after_versions jsonb;
begin
  perform set_config('request.jwt.claim.sub', admin_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select * into saved from public.checklist_template_save_draft(null, null, 'Montacargas', 'vehicles', '[]');
  template_id := saved.template_id;
  v1_id := saved.id;
  if saved.version is distinct from 1 or saved.published_at is not null or v1_id is null then
    raise exception 'Expected a new unpublished version 1';
  end if;
  begin
    perform public.checklist_template_publish(template_id, v1_id);
    raise exception 'An empty version was published';
  exception when invalid_parameter_value then null; end;

  select * into saved from public.checklist_template_save_draft(
    template_id, v1_id, 'Montacargas', 'vehicles', '["Cinturón", "Baliza", "Retirar"]'
  );
  select * into saved from public.checklist_template_save_draft(
    template_id, v1_id, 'Montacargas', 'vehicles', ordered_items
  );
  if saved.id is distinct from v1_id or saved.items is distinct from ordered_items then
    raise exception 'Editing items failed to preserve draft identity or order';
  end if;
  begin
    perform public.checklist_template_save_draft(template_id, v1_id, 'Montacargas', 'vehicles', '["  "]');
    raise exception 'A blank item was accepted';
  exception when invalid_parameter_value then null; end;

  select * into published from public.checklist_template_publish(template_id, v1_id);
  if published.id is distinct from v1_id or published.published_at is null
    or published.items is distinct from ordered_items then
    raise exception 'Published snapshot differs from the expected draft';
  end if;
  select * into next_draft from public.checklist_template_save_draft(
    template_id, v1_id, 'Montacargas revisado', 'vehicles', '["Baliza"]'
  );
  if next_draft.version is distinct from 2 or next_draft.published_at is not null then
    raise exception 'Editing the published template failed to create a version 2 draft';
  end if;
  begin
    perform public.checklist_template_publish(template_id, v1_id);
    raise exception 'Replaying a past version publish was accepted';
  exception when no_data_found then null; end;
  if not exists (select 1 from public.checklist_template_versions v
    where v.id = v1_id and to_jsonb(v) = to_jsonb(published)) then
    raise exception 'Later changes altered the previously published version';
  end if;
  select jsonb_agg(to_jsonb(v) order by v.version) into before_versions
    from public.checklist_template_versions v where v.template_id = saved.template_id;
  if jsonb_array_length(before_versions) is distinct from 2 then
    raise exception 'Expected exactly two versions before checking permissions';
  end if;

  perform set_config('request.jwt.claim.sub', worker_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', worker_id, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.checklist_template_versions) then
    raise exception 'A worker can read administrator template versions';
  end if;
  begin
    perform public.checklist_template_save_draft(null, null, 'Worker', 'vehicles', '["Item"]');
    raise exception 'A worker can create a template';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_save_draft(template_id, next_draft.id, 'Worker', 'vehicles', '["Item"]');
    raise exception 'A worker can edit a template';
  exception when insufficient_privilege then null; end;
  begin
    perform public.checklist_template_publish(template_id, next_draft.id);
    raise exception 'A worker can publish a template';
  exception when insufficient_privilege then null; end;
  begin
    update public.checklist_template_versions v set title = 'Worker' where v.id = next_draft.id;
    raise exception 'A worker has direct table write privileges';
  exception when insufficient_privilege then null; end;

  reset role;
  if has_function_privilege('anon', 'public.checklist_template_save_draft(uuid,uuid,text,text,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.checklist_template_publish(uuid,uuid)', 'EXECUTE')
    or has_table_privilege('anon', 'public.checklist_template_versions', 'SELECT') then
    raise exception 'Anonymous access to the template API is available';
  end if;
  select jsonb_agg(to_jsonb(v) order by v.version) into after_versions
    from public.checklist_template_versions v where v.template_id = saved.template_id;
  if after_versions is distinct from before_versions then
    raise exception 'A denied operation changed stored template versions';
  end if;
end;
$$;

rollback;
