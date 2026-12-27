-- Run only against a disposable Supabase database after applying all migrations.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/checklist_inspection_audits.sql
begin;

do $$
declare
  default_options constant jsonb := '[
    {"id":"a1000000-0000-4000-8000-000000000001","label":"Conforme","outcome":"favorable","credit":"full"},
    {"id":"a1000000-0000-4000-8000-000000000002","label":"No conforme","outcome":"unfavorable","credit":"zero"},
    {"id":"a1000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
    {"id":"a1000000-0000-4000-8000-000000000004","label":"Informativo","outcome":"informative","credit":"excluded"}
  ]'::jsonb;
  four_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":25},
      {"id":"b2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":25},
      {"id":"b2000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":25},
      {"id":"b2000000-0000-4000-8000-000000000004","prompt":"Señalización","weight":25}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  );
  override_definition constant jsonb := jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":10},
      {"id":"b2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":10,"options":[
        {"id":"a1000000-0000-4000-8000-000000000005","label":"Aplica","outcome":"informative","credit":"full"},
        {"id":"a1000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"},
        {"id":"a1000000-0000-4000-8000-000000000001","label":"Conforme override","outcome":"favorable","credit":"full"}
      ]},
      {"id":"b2000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":5,"options":[
        {"id":"a1000000-0000-4000-8000-000000000001","label":"Conforme informativo","outcome":"informative","credit":"excluded"},
        {"id":"a1000000-0000-4000-8000-000000000003","label":"No aplica","outcome":"not_applicable","credit":"excluded"}
      ]}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":50}'::jsonb
  );
  good_answers constant jsonb := '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000004","option_id":"a1000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb;
  before_state jsonb;
  after_state jsonb;
  result jsonb;
  rejected jsonb;
  rejected_list jsonb[];
  blank text;
  role_name text;
begin
  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'assignments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) from public.checklist_assignments a),
    'attempts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_inspection_attempts t)
  ) into before_state;

  -- 75/100 with a scrambled input order is snapshotted in source question order.
  result := public.checklist_inspection_v2_evaluate(four_definition, '[
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000001","observation":"Baliza revisada"},
    {"question_id":"b2000000-0000-4000-8000-000000000004","option_id":"a1000000-0000-4000-8000-000000000002","observation":"Falta presión"},
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb);
  if result is distinct from '{
    "answers": [
      {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","prompt":"Extintor","label":"Conforme","outcome":"favorable","credit":"full","weight":25,"observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000001","prompt":"Baliza","label":"Conforme","outcome":"favorable","credit":"full","weight":25,"observation":"Baliza revisada"},
      {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","prompt":"Botiquín","label":"Conforme","outcome":"favorable","credit":"full","weight":25,"observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000004","option_id":"a1000000-0000-4000-8000-000000000002","prompt":"Señalización","label":"No conforme","outcome":"unfavorable","credit":"zero","weight":25,"observation":"Falta presión"}
    ],
    "audit": {"earned_points":75,"max_points":100,"passing_percent":75,"percentage":75,"verdict":"passed"}
  }'::jsonb then
    raise exception 'Unexpected 75/100 evaluation snapshot: %', result;
  end if;

  -- No aplica is excluded from the denominator: 75/75 is 100%, including a 100% minimum.
  result := public.checklist_inspection_v2_evaluate(four_definition, '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000004","option_id":"a1000000-0000-4000-8000-000000000003","observation":null}
  ]'::jsonb);
  if result -> 'audit' is distinct from
    '{"earned_points":75,"max_points":75,"passing_percent":75,"percentage":100,"verdict":"passed"}'::jsonb then
    raise exception 'No aplica was not excluded from the audit denominator: %', result;
  end if;
  result := public.checklist_inspection_v2_evaluate(
    jsonb_set(four_definition, '{audit,passing_percent}', '100'::jsonb),
    '[
      {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000004","option_id":"a1000000-0000-4000-8000-000000000003","observation":null}
    ]'::jsonb
  );
  if result -> 'audit' ->> 'verdict' is distinct from 'passed' then
    raise exception 'An exact 100%% threshold was not inclusive: %', result;
  end if;

  -- Inherited defaults vs question overrides: informative/excluded does not score,
  -- configured informative/full does, and labels/rules come only from the pinned set.
  result := public.checklist_inspection_v2_evaluate(override_definition, '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000004","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000005","observation":"Nota de aplicación"},
    {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb);
  if result is distinct from '{
    "answers": [
      {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000004","prompt":"Extintor","label":"Informativo","outcome":"informative","credit":"excluded","weight":10,"observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000005","prompt":"Baliza","label":"Aplica","outcome":"informative","credit":"full","weight":10,"observation":"Nota de aplicación"},
      {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","prompt":"Botiquín","label":"Conforme informativo","outcome":"informative","credit":"excluded","weight":5,"observation":null}
    ],
    "audit": {"earned_points":10,"max_points":10,"passing_percent":50,"percentage":100,"verdict":"passed"}
  }'::jsonb then
    raise exception 'Unexpected override/default evaluation: %', result;
  end if;

  -- Enabled audit with zero maximum succeeds with null percentage and verdict.
  result := public.checklist_inspection_v2_evaluate(jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":0},
      {"id":"b2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":0}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":75}'::jsonb
  ), '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000002","observation":"Falta"}
  ]'::jsonb);
  if result -> 'audit' is distinct from
    '{"earned_points":0,"max_points":0,"passing_percent":75,"percentage":null,"verdict":null}'::jsonb then
    raise exception 'Zero-weight questions did not yield a null audit result: %', result;
  end if;
  result := public.checklist_inspection_v2_evaluate(four_definition, '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000003","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000003","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000003","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000004","option_id":"a1000000-0000-4000-8000-000000000003","observation":null}
  ]'::jsonb);
  if result -> 'audit' is distinct from
    '{"earned_points":0,"max_points":0,"passing_percent":75,"percentage":null,"verdict":null}'::jsonb then
    raise exception 'An all-excluded audit did not yield a null result: %', result;
  end if;

  -- Disabled audit returns JSON null while still snapshotting answers.
  result := public.checklist_inspection_v2_evaluate(
    jsonb_set(four_definition, '{audit}', '{"enabled":false,"passing_percent":null}'::jsonb),
    good_answers
  );
  if result -> 'audit' is distinct from 'null'::jsonb
    or jsonb_array_length(result -> 'answers') is distinct from 4
    or (result -> 'answers' -> 0 ->> 'label') is distinct from 'Conforme' then
    raise exception 'Disabled audit output was incorrect: %', result;
  end if;

  -- Near-boundary precision: 2/3 displayed as 66.66666666666667 must not pass a
  -- threshold of 3*66.66666666666667; compare exact cross-products.
  result := public.checklist_inspection_v2_evaluate(jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":1},
      {"id":"b2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":1},
      {"id":"b2000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":1}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":66.66666666666667}'::jsonb
  ), '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000002","observation":"Falla"}
  ]'::jsonb);
  if result -> 'audit' ->> 'verdict' is distinct from 'failed'
    or (result -> 'audit' ->> 'percentage')::numeric is null then
    raise exception 'Near-boundary comparison used rounded percentage: %', result;
  end if;
  result := public.checklist_inspection_v2_evaluate(jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":1},
      {"id":"b2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":1},
      {"id":"b2000000-0000-4000-8000-000000000003","prompt":"Botiquín","weight":1}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":66.66666666666666}'::jsonb
  ), '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000002","observation":"Falla"}
  ]'::jsonb);
  if result -> 'audit' ->> 'verdict' is distinct from 'passed' then
    raise exception 'Near-boundary comparison rejected an exact inclusion: %', result;
  end if;

  -- Exact inclusive fractional threshold: 21/40 = 52.5.
  result := public.checklist_inspection_v2_evaluate(jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":21},
      {"id":"b2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":19}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":52.5}'::jsonb
  ), '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000002","observation":"Falla"}
  ]'::jsonb);
  if result -> 'audit' is distinct from
    '{"earned_points":21,"max_points":40,"passing_percent":52.5,"percentage":52.5,"verdict":"passed"}'::jsonb then
    raise exception 'Fractional inclusive threshold failed: %', result;
  end if;
  result := public.checklist_inspection_v2_evaluate(jsonb_build_object(
    'default_options', default_options,
    'questions', '[
      {"id":"b2000000-0000-4000-8000-000000000001","prompt":"Extintor","weight":21},
      {"id":"b2000000-0000-4000-8000-000000000002","prompt":"Baliza","weight":19}
    ]'::jsonb,
    'audit', '{"enabled":true,"passing_percent":52.50000000000001}'::jsonb
  ), '[
    {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000002","observation":"Falla"}
  ]'::jsonb);
  if result -> 'audit' ->> 'verdict' is distinct from 'failed' then
    raise exception 'Fractional threshold above the score passed: %', result;
  end if;

  -- UUID semantics: valid uppercase input is accepted and canonicalized; duplicates
  -- that differ only by case are rejected.
  result := public.checklist_inspection_v2_evaluate(four_definition, '[
    {"question_id":"B2000000-0000-4000-8000-000000000001","option_id":"A1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"B2000000-0000-4000-8000-000000000002","option_id":"A1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"B2000000-0000-4000-8000-000000000003","option_id":"A1000000-0000-4000-8000-000000000001","observation":null},
    {"question_id":"B2000000-0000-4000-8000-000000000004","option_id":"A1000000-0000-4000-8000-000000000001","observation":null}
  ]'::jsonb);
  if (result -> 'answers' -> 0 ->> 'question_id') is distinct from 'b2000000-0000-4000-8000-000000000001'
    or (result -> 'answers' -> 0 ->> 'option_id') is distinct from 'a1000000-0000-4000-8000-000000000001' then
    raise exception 'Uppercase UUID input was not canonicalized: %', result;
  end if;
  result := public.checklist_inspection_v2_evaluate(
    jsonb_set(four_definition, '{questions,0,id}', '"B2000000-0000-4000-8000-000000000001"'::jsonb),
    good_answers
  );
  if result -> 'answers' -> 0 ->> 'question_id' is distinct from 'b2000000-0000-4000-8000-000000000001' then
    raise exception 'Uppercase definition UUID was not matched: %', result;
  end if;
  begin
    perform public.checklist_inspection_v2_evaluate(four_definition, jsonb_set(
      good_answers, '{1,question_id}', '"B2000000-0000-4000-8000-000000000001"'::jsonb
    ));
    raise exception 'Duplicate question UUID differing only by case was accepted';
  exception when invalid_parameter_value then null; end;

  -- Invalid definitions use the protected 007 validator; empty drafts are declined.
  rejected_list := array[
    null::jsonb,
    'null'::jsonb,
    '[]'::jsonb,
    '7'::jsonb,
    four_definition - 'default_options',
    four_definition - 'questions',
    four_definition - 'audit',
    four_definition || '{"unexpected":true}'::jsonb,
    jsonb_set(four_definition, '{default_options}', '[]'::jsonb),
    jsonb_set(four_definition, '{default_options,0,outcome}', '"invented"'::jsonb),
    jsonb_set(four_definition, '{questions,0,weight}', '-1'::jsonb),
    jsonb_set(four_definition, '{audit,passing_percent}', 'null'::jsonb),
    jsonb_set(four_definition, '{audit,passing_percent}', '100.1'::jsonb),
    jsonb_set(jsonb_set(four_definition, '{audit,enabled}', 'false'::jsonb),
      '{audit,passing_percent}', '75'::jsonb),
    jsonb_set(four_definition, '{questions}', '[]'::jsonb)
  ];
  foreach rejected in array rejected_list loop
    begin
      perform public.checklist_inspection_v2_evaluate(rejected, good_answers);
      raise exception 'An invalid definition was accepted: %', rejected;
    exception when invalid_parameter_value then null; end;
  end loop;
  begin
    perform public.checklist_inspection_v2_evaluate(
      jsonb_set(four_definition, '{questions}', '[]'::jsonb), '[]'::jsonb
    );
    raise exception 'An empty draft definition was evaluated at the submitted-answer boundary';
  exception when invalid_parameter_value then null; end;

  -- Malformed, duplicate, foreign, unanswered, extra and forged answers.
  rejected_list := array[
    null::jsonb,
    '{}'::jsonb,
    '[]'::jsonb,
    '7'::jsonb,
    '"answers"'::jsonb,
    jsonb_build_array(good_answers -> 0),
    good_answers - 3,
    good_answers || '[{"question_id":"c3000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null}]'::jsonb,
    jsonb_set(good_answers, '{0}', '7'::jsonb),
    jsonb_set(good_answers, '{0}', '[]'::jsonb),
    jsonb_set(good_answers, '{0}', '"text"'::jsonb),
    jsonb_set(good_answers, '{0}', (good_answers -> 0) - 'question_id'),
    jsonb_set(good_answers, '{0}', (good_answers -> 0) - 'option_id'),
    jsonb_set(good_answers, '{0}', (good_answers -> 0) - 'observation'),
    jsonb_set(good_answers, '{0,weight}', '999'::jsonb),
    jsonb_set(good_answers, '{0,credit}', '"full"'::jsonb),
    jsonb_set(good_answers, '{0,outcome}', '"favorable"'::jsonb),
    jsonb_set(good_answers, '{0,score}', '100'::jsonb),
    jsonb_set(good_answers, '{0,label}', '"Conforme"'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '7'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', 'null'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', 'true'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '[]'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '{}'::jsonb),
    jsonb_set(good_answers, '{0,option_id}', '7'::jsonb),
    jsonb_set(good_answers, '{0,option_id}', 'null'::jsonb),
    jsonb_set(good_answers, '{0,option_id}', '"a1000000-0000-4000-8000-000000000005"'::jsonb),
    jsonb_set(good_answers, '{0,option_id}', '"d4000000-0000-4000-8000-000000000001"'::jsonb),
    jsonb_set(good_answers, '{0,observation}', '7'::jsonb),
    jsonb_set(good_answers, '{0,observation}', 'true'::jsonb),
    jsonb_set(good_answers, '{0,observation}', '[]'::jsonb),
    jsonb_set(good_answers, '{0,observation}', '{}'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '"not-a-uuid"'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '"b2000000-0000-4000-8000-00000000000g"'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '"b2000000000040008000000000000001"'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '" b2000000-0000-4000-8000-000000000001"'::jsonb),
    jsonb_set(good_answers, '{0,option_id}', '"not-a-uuid"'::jsonb),
    jsonb_set(good_answers, '{0,question_id}', '"c3000000-0000-4000-8000-000000000001"'::jsonb),
    jsonb_set(good_answers, '{1,question_id}', (good_answers -> 0) -> 'question_id'),
    jsonb_set(good_answers, '{1,question_id}', '"B2000000-0000-4000-8000-000000000001"'::jsonb)
  ];
  foreach rejected in array rejected_list loop
    begin
      perform public.checklist_inspection_v2_evaluate(four_definition, rejected);
      raise exception 'A malformed or forged answer list was accepted: %', rejected;
    exception when invalid_parameter_value then null; end;
  end loop;

  -- Override sets replace defaults as a whole for membership.
  begin
    perform public.checklist_inspection_v2_evaluate(override_definition, '[
      {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000005","observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000003","observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000003","observation":null}
    ]'::jsonb);
    raise exception 'A default-only option was accepted on a question with overrides';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.checklist_inspection_v2_evaluate(override_definition, '[
      {"question_id":"b2000000-0000-4000-8000-000000000001","option_id":"a1000000-0000-4000-8000-000000000001","observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000002","option_id":"a1000000-0000-4000-8000-000000000004","observation":null},
      {"question_id":"b2000000-0000-4000-8000-000000000003","option_id":"a1000000-0000-4000-8000-000000000001","observation":null}
    ]'::jsonb);
    raise exception 'A default option was accepted on an overridden question';
  exception when invalid_parameter_value then null; end;

  -- Unfavorable answers require a non-whitespace note; other outcomes may include one.
  result := public.checklist_inspection_v2_evaluate(four_definition, jsonb_set(
    jsonb_set(good_answers, '{0,option_id}', '"a1000000-0000-4000-8000-000000000002"'::jsonb),
    '{0,observation}', '"  Falta presión  "'::jsonb
  ));
  if result -> 'answers' -> 0 ->> 'observation' is distinct from '  Falta presión  ' then
    raise exception 'A valid unfavorable observation was not preserved: %', result;
  end if;
  foreach blank in array array['', ' ', E'\t\n', U&'\00A0', U&'\202F', U&'\3000'] loop
    begin
      perform public.checklist_inspection_v2_evaluate(four_definition, jsonb_set(
        jsonb_set(good_answers, '{0,option_id}', '"a1000000-0000-4000-8000-000000000002"'::jsonb),
        '{0,observation}', to_jsonb(blank)
      ));
      raise exception 'Blank unfavorable observation was accepted: %', blank;
    exception when invalid_parameter_value then null; end;
  end loop;
  begin
    perform public.checklist_inspection_v2_evaluate(four_definition, jsonb_set(
      jsonb_set(good_answers, '{0,option_id}', '"a1000000-0000-4000-8000-000000000002"'::jsonb),
      '{0,observation}', 'null'::jsonb
    ));
    raise exception 'Missing unfavorable observation was accepted';
  exception when invalid_parameter_value then null; end;

  -- Purity: evaluation neither writes rows nor depends on client authority.
  select jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.user_id), '[]'::jsonb) from public.app_profiles p),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_templates t),
    'versions', (select coalesce(jsonb_agg(to_jsonb(v) order by v.id), '[]'::jsonb) from public.checklist_template_versions v),
    'models', (select coalesce(jsonb_agg(to_jsonb(m) order by m.version_id), '[]'::jsonb) from public.checklist_template_answer_models m),
    'assignments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb) from public.checklist_assignments a),
    'attempts', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from public.checklist_inspection_attempts t)
  ) into after_state;
  if after_state is distinct from before_state then
    raise exception 'Evaluation changed stored rows';
  end if;

  -- Private invoker function with immutable semantics and a hardened search path.
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.checklist_inspection_v2_evaluate(jsonb,jsonb)')
      and p.provolatile = 'i'
      and not p.prosecdef
      and coalesce(array_length(p.proconfig, 1), 0) = 1
      and replace(replace(p.proconfig[1], 'search_path=', ''), '"', '') = ''
  ) then
    raise exception 'The evaluator is not a private immutable invoker function';
  end if;
  if has_function_privilege('anon', 'public.checklist_inspection_v2_evaluate(jsonb,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.checklist_inspection_v2_evaluate(jsonb,jsonb)', 'EXECUTE') then
    raise exception 'The evaluator is executable by a client role';
  end if;
  foreach role_name in array array['anon', 'authenticated'] loop
    execute format('set local role %I', role_name);
    begin
      perform public.checklist_inspection_v2_evaluate(four_definition, good_answers);
      raise exception 'Role % executed the evaluator directly', role_name;
    exception when insufficient_privilege then null; end;
    execute 'reset role';
  end loop;
end;
$$;

rollback;
