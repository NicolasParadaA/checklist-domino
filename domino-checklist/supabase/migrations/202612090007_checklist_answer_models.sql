begin;

-- Private v2 answer model bound to one exact checklist template version.
-- schema_version is explicitly stored and fixed at 2. Definition contract:
-- {
--   "default_options": [{"id": UUID, "label": nonblank text,
--     "outcome": "favorable"|"unfavorable"|"not_applicable"|"informative",
--     "credit": "full"|"zero"|"excluded"}],
--   "questions": [{"id": UUID, "prompt": nonblank text, "weight": integer >= 0,
--     "options"?: [same option schema]}],
--   "audit": {"enabled": boolean,
--     "passing_percent": number 0..100 when enabled, else JSON null}
-- }
-- favorable always uses full credit, unfavorable zero and not_applicable
-- excluded. informative allows excluded or full credit. Question options are
-- inherited from default_options when options is omitted, or replace the whole
-- set when present. Questions stay ordered; UUID uniqueness is per set and
-- case-insensitive. A draft may contain no questions; every option set must be nonempty.
-- This lane is dormant in T1: no grants or public RPC expose it.
create table public.checklist_template_answer_models (
  version_id uuid primary key references public.checklist_template_versions (id),
  schema_version integer not null default 2 check (schema_version = 2),
  definition jsonb not null check (jsonb_typeof(definition) = 'object')
);

create function public.checklist_template_answer_options_validate(p_options jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  option_value jsonb;
  id_text text;
  label_text text;
  outcome_text text;
  credit_text text;
  seen_ids text[] := array[]::text[];
  whitespace constant text :=
    U&'\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A'
    || U&'\2028\2029\202F\205F\3000\FEFF';
begin
  if jsonb_typeof(p_options) is distinct from 'array' then
    raise exception 'Options must be an array.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_options) = 0 then
    raise exception 'An option set must contain at least one answer.' using errcode = '22023';
  end if;

  for option_value in select value from jsonb_array_elements(p_options) loop
    if jsonb_typeof(option_value) is distinct from 'object' then
      raise exception 'Each option must be an object.' using errcode = '22023';
    end if;
    if not (option_value ?& array['id', 'label', 'outcome', 'credit'])
      or option_value - array['id', 'label', 'outcome', 'credit'] <> '{}'::jsonb then
      raise exception 'Each option must contain exactly id, label, outcome and credit.'
        using errcode = '22023';
    end if;

    if jsonb_typeof(option_value -> 'id') is distinct from 'string' then
      raise exception 'Every option id must be a UUID string.' using errcode = '22023';
    end if;
    id_text := option_value ->> 'id';
    if id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Every option id must be a valid UUID.' using errcode = '22023';
    end if;
    if lower(id_text) = any(seen_ids) then
      raise exception 'Option ids must be unique within a set.' using errcode = '22023';
    end if;
    seen_ids := array_append(seen_ids, lower(id_text));

    if jsonb_typeof(option_value -> 'label') is distinct from 'string' then
      raise exception 'Every option label must be text.' using errcode = '22023';
    end if;
    label_text := option_value ->> 'label';
    -- Check Unicode whitespace independently of the database locale.
    if translate(label_text, whitespace, '') !~ '[^[:space:]]' then
      raise exception 'Every option label must not be blank.' using errcode = '22023';
    end if;

    if jsonb_typeof(option_value -> 'outcome') is distinct from 'string'
      or jsonb_typeof(option_value -> 'credit') is distinct from 'string' then
      raise exception 'Option outcome and credit must be strings.' using errcode = '22023';
    end if;
    outcome_text := option_value ->> 'outcome';
    credit_text := option_value ->> 'credit';
    if not (
      (outcome_text = 'favorable' and credit_text = 'full')
      or (outcome_text = 'unfavorable' and credit_text = 'zero')
      or (outcome_text = 'not_applicable' and credit_text = 'excluded')
      or (outcome_text = 'informative' and credit_text in ('excluded', 'full'))
    ) then
      raise exception 'Option outcome and credit combination is not allowed.'
        using errcode = '22023';
    end if;
  end loop;
end;
$$;

create function public.checklist_template_answer_model_validate(p_definition jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  default_options jsonb;
  questions jsonb;
  audit jsonb;
  question_value jsonb;
  audit_enabled boolean;
  threshold numeric;
  weight_value numeric;
  id_text text;
  prompt_text text;
  seen_ids text[] := array[]::text[];
  whitespace constant text :=
    U&'\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A'
    || U&'\2028\2029\202F\205F\3000\FEFF';
begin
  if p_definition is null or jsonb_typeof(p_definition) is distinct from 'object' then
    raise exception 'Answer model definition must be a JSON object.' using errcode = '22023';
  end if;
  if not (p_definition ?& array['default_options', 'questions', 'audit'])
    or p_definition - array['default_options', 'questions', 'audit'] <> '{}'::jsonb then
    raise exception 'Answer model definition must contain exactly default_options, questions and audit.'
      using errcode = '22023';
  end if;

  default_options := p_definition -> 'default_options';
  questions := p_definition -> 'questions';
  audit := p_definition -> 'audit';
  if jsonb_typeof(default_options) is distinct from 'array' then
    raise exception 'default_options must be an array.' using errcode = '22023';
  end if;
  perform public.checklist_template_answer_options_validate(default_options);

  if jsonb_typeof(questions) is distinct from 'array' then
    raise exception 'questions must be an array.' using errcode = '22023';
  end if;
  for question_value in select value from jsonb_array_elements(questions) loop
    if jsonb_typeof(question_value) is distinct from 'object' then
      raise exception 'Each question must be an object.' using errcode = '22023';
    end if;
    if not (question_value ?& array['id', 'prompt', 'weight'])
      or question_value - array['id', 'prompt', 'weight', 'options'] <> '{}'::jsonb then
      raise exception 'Each question must contain id, prompt, weight and optional options.'
        using errcode = '22023';
    end if;

    if jsonb_typeof(question_value -> 'id') is distinct from 'string' then
      raise exception 'Every question id must be a UUID string.' using errcode = '22023';
    end if;
    id_text := question_value ->> 'id';
    if id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Every question id must be a valid UUID.' using errcode = '22023';
    end if;
    if lower(id_text) = any(seen_ids) then
      raise exception 'Question ids must be unique.' using errcode = '22023';
    end if;
    seen_ids := array_append(seen_ids, lower(id_text));

    if jsonb_typeof(question_value -> 'prompt') is distinct from 'string' then
      raise exception 'Every question prompt must be text.' using errcode = '22023';
    end if;
    prompt_text := question_value ->> 'prompt';
    if translate(prompt_text, whitespace, '') !~ '[^[:space:]]' then
      raise exception 'Every question prompt must not be blank.' using errcode = '22023';
    end if;

    if jsonb_typeof(question_value -> 'weight') is distinct from 'number' then
      raise exception 'Every question weight must be a nonnegative integer.'
        using errcode = '22023';
    end if;
    weight_value := (question_value ->> 'weight')::numeric;
    if weight_value < 0 or weight_value <> trunc(weight_value)
      or weight_value > 2147483647 then
      raise exception 'Every question weight must be a nonnegative integer.'
        using errcode = '22023';
    end if;

    if question_value ? 'options' then
      perform public.checklist_template_answer_options_validate(question_value -> 'options');
    end if;
  end loop;

  if jsonb_typeof(audit) is distinct from 'object' then
    raise exception 'audit must be an object.' using errcode = '22023';
  end if;
  if not (audit ?& array['enabled', 'passing_percent'])
    or audit - array['enabled', 'passing_percent'] <> '{}'::jsonb then
    raise exception 'audit must contain exactly enabled and passing_percent.'
      using errcode = '22023';
  end if;
  if jsonb_typeof(audit -> 'enabled') is distinct from 'boolean' then
    raise exception 'audit.enabled must be boolean.' using errcode = '22023';
  end if;
  audit_enabled := (audit ->> 'enabled')::boolean;
  if audit_enabled then
    if jsonb_typeof(audit -> 'passing_percent') is distinct from 'number' then
      raise exception 'An enabled audit requires a numeric passing_percent.'
        using errcode = '22023';
    end if;
    threshold := (audit ->> 'passing_percent')::numeric;
    if threshold < 0 or threshold > 100 then
      raise exception 'audit.passing_percent must be between 0 and 100.'
        using errcode = '22023';
    end if;
  elsif jsonb_typeof(audit -> 'passing_percent') is distinct from 'null' then
    raise exception 'A disabled audit requires a JSON null passing_percent.'
      using errcode = '22023';
  end if;
end;
$$;

-- Acquire the exact parent version row lock before reading published_at so
-- publishing and sidecar writes serialize. Published snapshots and version
-- rebinding are immutable; draft models remain editable by privileged writers.
create function public.checklist_template_answer_model_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parent public.checklist_template_versions;
  target_version uuid;
begin
  if tg_op = 'UPDATE' and new.version_id is distinct from old.version_id then
    raise exception 'An answer model cannot change its checklist version.'
      using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    target_version := old.version_id;
  else
    target_version := new.version_id;
    perform public.checklist_template_answer_model_validate(new.definition);
  end if;

  select v.* into parent
    from public.checklist_template_versions v
    where v.id = target_version
    for update;
  if not found then
    raise exception 'Checklist template version not found.' using errcode = '23503';
  end if;
  if parent.published_at is not null then
    raise exception 'Answer models of published checklist versions are immutable.'
      using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger checklist_template_answer_models_guard
  before insert or update or delete on public.checklist_template_answer_models
  for each row execute function public.checklist_template_answer_model_guard();

alter table public.checklist_template_answer_models enable row level security;
revoke all on table public.checklist_template_answer_models from public, anon, authenticated;

revoke all on function public.checklist_template_answer_options_validate(jsonb)
  from public, anon, authenticated;
revoke all on function public.checklist_template_answer_model_validate(jsonb)
  from public, anon, authenticated;
revoke all on function public.checklist_template_answer_model_guard()
  from public, anon, authenticated;

commit;
