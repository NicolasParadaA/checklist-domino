begin;

-- A stable identity serializes writes and groups immutable published snapshots.
create table public.checklist_templates (
  id uuid primary key default gen_random_uuid()
);

create table public.checklist_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checklist_templates (id),
  version integer not null check (version > 0),
  title text not null check (title ~ '[^[:space:]]'),
  area text not null check (area in ('premises', 'vehicles', 'prevention')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  published_at timestamptz,
  unique (template_id, version)
);

create unique index checklist_template_versions_one_draft
  on public.checklist_template_versions (template_id) where published_at is null;

alter table public.checklist_templates enable row level security;
alter table public.checklist_template_versions enable row level security;
revoke all on public.checklist_templates, public.checklist_template_versions
  from public, anon, authenticated;
grant select on public.checklist_template_versions to authenticated;

-- Until assignments exist only administrators can list templates and drafts.
create policy "Administrators read template versions"
  on public.checklist_template_versions for select to authenticated
  using (exists (
    select 1 from public.app_profiles p
    where p.user_id = (select auth.uid()) and p.role = 'admin'
  ));

-- For existing templates, the version ID must identify the current draft or
-- the latest published version when no draft exists. It is not an edit revision.
create function public.checklist_template_save_draft(
  p_template_id uuid,
  p_expected_version_id uuid,
  p_title text,
  p_area text,
  p_items jsonb
)
returns public.checklist_template_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  template uuid := p_template_id;
  current_version public.checklist_template_versions;
  saved public.checklist_template_versions;
begin
  if not exists (select 1 from public.app_profiles p where p.user_id = auth.uid() and p.role = 'admin') then
    raise exception 'Only administrators can edit checklist templates.' using errcode = '42501';
  end if;

  if p_title is null or p_title !~ '[^[:space:]]'
    or p_area is null or p_area not in ('premises', 'vehicles', 'prevention') then
    raise exception 'A title and a valid area are required.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Items must be an ordered array of nonblank strings.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as item(value)
    where jsonb_typeof(item.value) <> 'string' or (item.value #>> '{}') !~ '[^[:space:]]'
  ) then
    raise exception 'Items must be an ordered array of nonblank strings.' using errcode = '22023';
  end if;

  if template is null then
    if p_expected_version_id is not null then
      raise exception 'A new template cannot name a prior version.' using errcode = '22023';
    end if;
    insert into public.checklist_templates default values returning id into template;
  else
    perform 1 from public.checklist_templates t where t.id = template for update;
    if not found then
      raise exception 'Template not found.' using errcode = 'P0002';
    end if;
    select v.* into current_version from public.checklist_template_versions v
      where v.template_id = template order by v.version desc limit 1;
    if not found or current_version.id is distinct from p_expected_version_id then
      raise exception 'Template version changed; reload it first.' using errcode = '40001';
    end if;
  end if;

  if current_version.id is not null and current_version.published_at is null then
    update public.checklist_template_versions v
      set title = p_title, area = p_area, items = p_items
      where v.id = current_version.id returning v.* into saved;
  else
    insert into public.checklist_template_versions (template_id, version, title, area, items)
      values (template, coalesce(current_version.version, 0) + 1, p_title, p_area, p_items)
      returning * into saved;
  end if;
  return saved;
end;
$$;

create function public.checklist_template_publish(p_template_id uuid, p_version_id uuid)
returns public.checklist_template_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  draft public.checklist_template_versions;
begin
  if not exists (select 1 from public.app_profiles p where p.user_id = auth.uid() and p.role = 'admin') then
    raise exception 'Only administrators can publish checklist templates.' using errcode = '42501';
  end if;

  perform 1 from public.checklist_templates t where t.id = p_template_id for update;
  if not found then
    raise exception 'Template not found.' using errcode = 'P0002';
  end if;
  select v.* into draft from public.checklist_template_versions v
    where v.template_id = p_template_id and v.id = p_version_id and v.published_at is null;
  if not found then
    raise exception 'Expected draft version not found.' using errcode = 'P0002';
  end if;
  if jsonb_array_length(draft.items) = 0 then
    raise exception 'At least one item is required to publish.' using errcode = '22023';
  end if;
  update public.checklist_template_versions v
    set published_at = clock_timestamp() where v.id = draft.id returning v.* into draft;
  return draft;
end;
$$;

revoke all on function public.checklist_template_save_draft(uuid, uuid, text, text, jsonb)
  from public, anon, authenticated;
revoke all on function public.checklist_template_publish(uuid, uuid) from public, anon, authenticated;
grant execute on function public.checklist_template_save_draft(uuid, uuid, text, text, jsonb) to authenticated;
grant execute on function public.checklist_template_publish(uuid, uuid) to authenticated;

commit;
