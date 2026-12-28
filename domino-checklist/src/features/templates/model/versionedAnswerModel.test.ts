import { describe, expect, it } from 'vitest'
import { parseVersionedAnswerDefinition } from './versionedAnswerModel'

const option = (id: string, label: string, outcome: string, credit: string) => ({ id, label, outcome, credit })

function definition() {
  return {
    default_options: [
      option('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', '  Conforme  ', 'favorable', 'full'),
      option('BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB', 'No conforme', 'unfavorable', 'zero'),
      option('CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC', 'No aplica', 'not_applicable', 'excluded'),
      option('DDDDDDDD-DDDD-4DDD-8DDD-DDDDDDDDDDDD', 'Informativo', 'informative', 'full'),
    ],
    questions: [
      { id: 'EEEEEEEE-EEEE-4EEE-8EEE-EEEEEEEEEEEE', prompt: '  ¿Extintor vigente?  ', weight: 10 },
      {
        id: 'FFFFFFFF-FFFF-4FFF-8FFF-FFFFFFFFFFFF',
        prompt: 'Señalización',
        weight: 2147483647,
        options: [
          option('99999999-9999-4999-8999-999999999999', 'Aplica', 'informative', 'excluded'),
          option('88888888-8888-4888-8888-888888888888', 'No aplica', 'not_applicable', 'excluded'),
        ],
      },
    ],
    audit: { enabled: true, passing_percent: 75.5 },
  }
}

type Raw = Record<string, unknown>
const mutable = () => JSON.parse(JSON.stringify(definition())) as Raw
const defaults = (value: Raw) => value.default_options as Array<Record<string, unknown>>
const questions = (value: Raw) => value.questions as Array<Record<string, unknown>>
const audit = (value: Raw) => value.audit as Record<string, unknown>

describe('versioned answer model parser', () => {
  it('returns one whole typed definition with ordered entries, inherited options and normalized UUIDs', () => {
    const raw = definition()
    const parsed = parseVersionedAnswerDefinition(raw)
    expect(parsed).toEqual({
      default_options: [
        { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', label: '  Conforme  ', outcome: 'favorable', credit: 'full' },
        { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
        { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
        { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', label: 'Informativo', outcome: 'informative', credit: 'full' },
      ],
      questions: [
        { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', prompt: '  ¿Extintor vigente?  ', weight: 10 },
        {
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          prompt: 'Señalización',
          weight: 2147483647,
          options: [
            { id: '99999999-9999-4999-8999-999999999999', label: 'Aplica', outcome: 'informative', credit: 'excluded' },
            { id: '88888888-8888-4888-8888-888888888888', label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
          ],
        },
      ],
      audit: { enabled: true, passing_percent: 75.5 },
    })
    expect(parsed && 'options' in parsed.questions[0]).toBe(false)
    expect(raw.default_options[0].id).toBe('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA')
  })

  it('accepts an empty draft question list, a disabled audit and both threshold boundaries', () => {
    const draft = mutable()
    draft.questions = []
    draft.audit = { enabled: false, passing_percent: null }
    expect(parseVersionedAnswerDefinition(draft)).toMatchObject({ questions: [], audit: { enabled: false, passing_percent: null } })
    for (const threshold of [0, 100]) {
      const value = mutable()
      value.audit = { enabled: true, passing_percent: threshold }
      expect(parseVersionedAnswerDefinition(value)?.audit).toEqual({ enabled: true, passing_percent: threshold })
    }
    const reused = mutable()
    questions(reused)[1].options = [option('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Reusa', 'not_applicable', 'excluded')]
    expect(parseVersionedAnswerDefinition(reused)?.questions[1].options?.[0].id).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
  })

  it('rejects non-object definitions, malformed option sets and invalid option entries', () => {
    for (const value of [null, undefined, [], 'definition', 7]) {
      expect(parseVersionedAnswerDefinition(value)).toBeNull()
    }
    const cases: Array<[string, (value: Raw) => void]> = [
      ['missing default_options', (value) => { delete value.default_options }],
      ['missing questions', (value) => { delete value.questions }],
      ['missing audit', (value) => { delete value.audit }],
      ['unknown definition key', (value) => { value.extra = true }],
      ['default_options not an array', (value) => { value.default_options = {} }],
      ['empty default_options', (value) => { value.default_options = [] }],
      ['option not an object', (value) => { (defaults(value) as unknown[])[0] = 'Conforme' }],
      ['option missing id', (value) => { delete defaults(value)[0].id }],
      ['option missing label', (value) => { delete defaults(value)[0].label }],
      ['option missing outcome', (value) => { delete defaults(value)[0].outcome }],
      ['option missing credit', (value) => { delete defaults(value)[0].credit }],
      ['option unknown key', (value) => { defaults(value)[0].extra = true }],
      ['option id not text', (value) => { defaults(value)[0].id = 1 }],
      ['option id invalid UUID', (value) => { defaults(value)[0].id = 'not-a-uuid' }],
      ['option label not text', (value) => { defaults(value)[0].label = 7 }],
      ['option label blank', (value) => { defaults(value)[0].label = ' \t\n' }],
      ['option label Unicode whitespace', (value) => { defaults(value)[0].label = '\u0085' }],
      ['option outcome outside vocabulary', (value) => { defaults(value)[0].outcome = 'passed' }],
      ['option credit outside vocabulary', (value) => { defaults(value)[0].credit = 'partial' }],
      ['favorable with zero', (value) => { defaults(value)[0].credit = 'zero' }],
      ['favorable with excluded', (value) => { defaults(value)[0].credit = 'excluded' }],
      ['unfavorable with full', (value) => { defaults(value)[1].credit = 'full' }],
      ['unfavorable with excluded', (value) => { defaults(value)[1].credit = 'excluded' }],
      ['not_applicable with full', (value) => { defaults(value)[2].credit = 'full' }],
      ['not_applicable with zero', (value) => { defaults(value)[2].credit = 'zero' }],
      ['informative with zero', (value) => { defaults(value)[3].credit = 'zero' }],
      ['duplicate default option UUID', (value) => { defaults(value)[1].id = String(defaults(value)[0].id).toLowerCase() }],
    ]
    for (const [name, mutate] of cases) {
      const value = mutable()
      mutate(value)
      expect(parseVersionedAnswerDefinition(value), name).toBeNull()
    }
  })

  it('rejects malformed questions, weights, overrides and audit objects', () => {
    const cases: Array<[string, (value: Raw) => void]> = [
      ['questions not an array', (value) => { value.questions = {} }],
      ['question not an object', (value) => { (questions(value) as unknown[])[0] = 'Luces' }],
      ['question missing id', (value) => { delete questions(value)[0].id }],
      ['question missing prompt', (value) => { delete questions(value)[0].prompt }],
      ['question missing weight', (value) => { delete questions(value)[0].weight }],
      ['question unknown key', (value) => { questions(value)[0].extra = true }],
      ['question id not text', (value) => { questions(value)[0].id = 1 }],
      ['question id invalid UUID', (value) => { questions(value)[0].id = 'not-a-uuid' }],
      ['duplicate question UUID', (value) => { questions(value)[1].id = String(questions(value)[0].id).toLowerCase() }],
      ['prompt not text', (value) => { questions(value)[0].prompt = 7 }],
      ['prompt blank', (value) => { questions(value)[0].prompt = '\u00a0 ' }],
      ['weight not a number', (value) => { questions(value)[0].weight = '10' }],
      ['weight negative', (value) => { questions(value)[0].weight = -1 }],
      ['weight fractional', (value) => { questions(value)[0].weight = 1.5 }],
      ['weight over int32', (value) => { questions(value)[0].weight = 2147483648 }],
      ['weight NaN', (value) => { questions(value)[0].weight = Number.NaN }],
      ['weight Infinity', (value) => { questions(value)[0].weight = Number.POSITIVE_INFINITY }],
      ['override null', (value) => { questions(value)[0].options = null }],
      ['override not an array', (value) => { questions(value)[0].options = {} }],
      ['override empty', (value) => { questions(value)[0].options = [] }],
      ['override invalid option', (value) => {
        questions(value)[0].options = [{ id: questions(value)[0].id, label: ' ', outcome: 'favorable', credit: 'full' }]
      }],
      ['override duplicate option UUID', (value) => {
        const list = questions(value)[1].options as Array<Record<string, unknown>>
        list[1].id = String(list[0].id).toLowerCase()
      }],
      ['audit not an object', (value) => { value.audit = null }],
      ['audit missing enabled', (value) => { delete audit(value).enabled }],
      ['audit missing passing_percent', (value) => { delete audit(value).passing_percent }],
      ['audit unknown key', (value) => { audit(value).extra = true }],
      ['audit enabled not boolean', (value) => { audit(value).enabled = 'true' }],
      ['enabled audit with null threshold', (value) => { audit(value).passing_percent = null }],
      ['enabled audit with text threshold', (value) => { audit(value).passing_percent = '75' }],
      ['enabled audit below range', (value) => { audit(value).passing_percent = -0.01 }],
      ['enabled audit above range', (value) => { audit(value).passing_percent = 100.01 }],
      ['enabled audit NaN threshold', (value) => { audit(value).passing_percent = Number.NaN }],
      ['enabled audit Infinity threshold', (value) => { audit(value).passing_percent = Number.POSITIVE_INFINITY }],
      ['disabled audit with numeric threshold', (value) => { value.audit = { enabled: false, passing_percent: 0 } }],
      ['disabled audit missing threshold', (value) => { value.audit = { enabled: false } }],
    ]
    for (const [name, mutate] of cases) {
      const value = mutable()
      mutate(value)
      expect(parseVersionedAnswerDefinition(value), name).toBeNull()
    }
  })
})
