begin;

-- Private pure evaluator for a validated v2 answer model. It resolves the
-- pinned options, validates the submitted answers and computes the audit
-- snapshot without reading or writing any table. No client role can execute it.
create function public.checklist_inspection_v2_evaluate(
  p_definition jsonb,
  p_answers jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  default_options jsonb;
  questions jsonb;
  audit jsonb;
  audit_enabled boolean;
  passing_percent numeric;
  question_value jsonb;
  option_value jsonb;
  answer_value jsonb;
  selected_option jsonb;
  effective_options jsonb;
  question_uuid uuid;
  option_uuid uuid;
  question_weight numeric;
  answers_by_question jsonb;
  distinct_questions bigint;
  observation_text text;
  answers_result jsonb[] := array[]::jsonb[];
  audit_result jsonb;
  earned_points numeric := 0;
  max_points numeric := 0;
  percentage numeric;
  verdict text;
  whitespace constant text :=
    U&'\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A'
    || U&'\2028\2029\202F\205F\3000\FEFF';
begin
  perform public.checklist_template_answer_model_validate(p_definition);

  default_options := p_definition -> 'default_options';
  questions := p_definition -> 'questions';
  audit := p_definition -> 'audit';
  if jsonb_array_length(questions) = 0 then
    raise exception 'At least one checklist question is required to evaluate answers.'
      using errcode = '22023';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) is distinct from 'array' then
    raise exception 'Answers must be an array with one entry per question.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_answers) is distinct from jsonb_array_length(questions) then
    raise exception 'Every checklist question must be answered exactly once.'
      using errcode = '22023';
  end if;

  -- Validate every JSON shape and UUID string before any UUID cast or lookup.
  for answer_value in select value from jsonb_array_elements(p_answers) loop
    if jsonb_typeof(answer_value) is distinct from 'object' then
      raise exception 'Each answer must be an object.' using errcode = '22023';
    end if;
    if not (answer_value ?& array['question_id', 'option_id', 'observation'])
      or answer_value - array['question_id', 'option_id', 'observation'] <> '{}'::jsonb then
      raise exception 'Each answer must contain exactly question_id, option_id and observation.'
        using errcode = '22023';
    end if;
    if jsonb_typeof(answer_value -> 'question_id') is distinct from 'string'
      or jsonb_typeof(answer_value -> 'option_id') is distinct from 'string'
      or jsonb_typeof(answer_value -> 'observation') not in ('string', 'null') then
      raise exception 'Answer ids must be UUID strings and observation must be text or null.'
        using errcode = '22023';
    end if;
    if (answer_value ->> 'question_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or (answer_value ->> 'option_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Every answer question and option id must be a valid UUID.'
        using errcode = '22023';
    end if;
  end loop;

  -- Use normalized UUID keys. Check distinct count before using the index so
  -- jsonb_object_agg cannot silently collapse duplicate submitted answers.
  select jsonb_object_agg(question_id::text, value), count(distinct question_id)
  into answers_by_question, distinct_questions
  from (
    select (value ->> 'question_id')::uuid as question_id, value
    from jsonb_array_elements(p_answers)
  ) answers;
  if distinct_questions <> jsonb_array_length(questions) then
    raise exception 'Every checklist question must be answered exactly once.'
      using errcode = '22023';
  end if;

  audit_enabled := (audit ->> 'enabled')::boolean;
  if audit_enabled then
    passing_percent := (audit ->> 'passing_percent')::numeric;
  end if;

  -- Build the snapshot in source question order using only pinned rules.
  for question_value in select value from jsonb_array_elements(questions) loop
    question_uuid := (question_value ->> 'id')::uuid;
    answer_value := answers_by_question -> question_uuid::text;
    if answer_value is null then
      raise exception 'An answer references a question outside the checklist.'
        using errcode = '22023';
    end if;
    option_uuid := (answer_value ->> 'option_id')::uuid;
    observation_text := answer_value ->> 'observation';
    question_weight := (question_value ->> 'weight')::numeric;

    if question_value ? 'options' then
      effective_options := question_value -> 'options';
    else
      effective_options := default_options;
    end if;

    selected_option := null;
    for option_value in select value from jsonb_array_elements(effective_options) loop
      if (option_value ->> 'id')::uuid = option_uuid then
        selected_option := option_value;
        exit;
      end if;
    end loop;
    if selected_option is null then
      raise exception 'The selected option does not belong to the question.'
        using errcode = '22023';
    end if;

    if selected_option ->> 'outcome' = 'unfavorable'
      and translate(coalesce(observation_text, ''), whitespace, '') !~ '[^[:space:]]' then
      raise exception 'An unfavorable answer requires an observation.' using errcode = '22023';
    end if;

    answers_result := array_append(answers_result, jsonb_build_object(
      'question_id', question_uuid,
      'option_id', option_uuid,
      'prompt', question_value ->> 'prompt',
      'label', selected_option ->> 'label',
      'outcome', selected_option ->> 'outcome',
      'credit', selected_option ->> 'credit',
      'weight', question_weight,
      'observation', observation_text
    ));

    if audit_enabled then
      if selected_option ->> 'credit' = 'full' then
        earned_points := earned_points + question_weight;
        max_points := max_points + question_weight;
      elsif selected_option ->> 'credit' = 'zero' then
        max_points := max_points + question_weight;
      end if;
    end if;
  end loop;

  if not audit_enabled then
    audit_result := 'null'::jsonb;
  elsif max_points = 0 then
    audit_result := jsonb_build_object(
      'earned_points', earned_points,
      'max_points', max_points,
      'passing_percent', passing_percent,
      'percentage', null::numeric,
      'verdict', null::text
    );
  else
    percentage := earned_points * 100 / max_points;
    if earned_points * 100 >= max_points * passing_percent then
      verdict := 'passed';
    else
      verdict := 'failed';
    end if;
    audit_result := jsonb_build_object(
      'earned_points', earned_points,
      'max_points', max_points,
      'passing_percent', passing_percent,
      'percentage', percentage,
      'verdict', verdict
    );
  end if;

  return jsonb_build_object('answers', answers_result, 'audit', audit_result);
end;
$$;

revoke all on function public.checklist_inspection_v2_evaluate(jsonb, jsonb)
  from public, anon, authenticated;

commit;
