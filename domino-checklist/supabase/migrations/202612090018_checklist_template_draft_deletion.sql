begin;

-- Delete one exact same-scope unpublished schema-2 draft and its answer model.
-- Lock order stays template, version, model across save, publish, assignment
-- and deletion. The template root is removed only when no version survives;
-- creation receipts, assignments, attempts and other versions stay untouched.
create function public.checklist_template_v2_delete_draft(
  p_template_id uuid,
  p_version_id uuid,
  p_expected_draft_revision uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  draft public.checklist_template_versions;
  model public.checklist_template_answer_models;
  actor_scope text;
  template_removed boolean := false;
begin
  perform public.checklist_template_v2_admin_guard();
  select p.data_scope into actor_scope
    from public.app_profiles p
    where p.user_id = auth.uid();

  if p_template_id is null or p_version_id is null or p_expected_draft_revision is null then
    raise exception 'A template, version and draft revision are required.' using errcode = '22023';
  end if;

  perform 1 from public.checklist_templates t
    where t.id = p_template_id and t.data_scope = actor_scope
    for update;
  if not found then
    raise exception 'Template not found.' using errcode = 'P0002';
  end if;

  select v.* into draft
    from public.checklist_template_versions v
    where v.template_id = p_template_id and v.id = p_version_id
    for update;
  if not found then
    raise exception 'Expected draft version not found.' using errcode = 'P0002';
  end if;
  if draft.published_at is not null then
    raise exception 'Template version changed; reload it first.' using errcode = '40001';
  end if;

  select m.* into model
    from public.checklist_template_answer_models m
    where m.version_id = draft.id and m.schema_version = 2
    for update;
  if not found then
    raise exception 'Legacy checklist drafts cannot be deleted.' using errcode = '55000';
  end if;
  if model.draft_revision is distinct from p_expected_draft_revision then
    raise exception 'Draft revision changed; reload it first.' using errcode = '40001';
  end if;

  if exists (
      select 1 from public.checklist_assignments a
      where a.template_version_id = draft.id
    ) or exists (
      select 1 from public.checklist_inspection_attempts t
      where t.template_version_id = draft.id
    ) then
    raise exception 'Referenced checklist versions cannot be deleted.' using errcode = '23503';
  end if;

  delete from public.checklist_template_answer_models m where m.version_id = draft.id;
  delete from public.checklist_template_versions v where v.id = draft.id;

  if not exists (
    select 1 from public.checklist_template_versions v
    where v.template_id = p_template_id
  ) then
    delete from public.checklist_templates t where t.id = p_template_id;
    template_removed := true;
  end if;

  return jsonb_build_object(
    'template_id', p_template_id,
    'version_id', p_version_id,
    'template_removed', template_removed
  );
end;
$$;

revoke all on function public.checklist_template_v2_delete_draft(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.checklist_template_v2_delete_draft(uuid, uuid, uuid)
  to authenticated;

commit;
