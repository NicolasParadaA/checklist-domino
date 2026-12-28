import { describe, expect, it } from 'vitest'
import {
  parseVersionedAuditResult,
  parseVersionedStoredAnswer,
  parseVersionedStoredAnswers,
} from './versionedInspectionSnapshot'

const questionId = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'
const optionId = 'BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB'
const canonicalQuestionId = questionId.toLowerCase()
const canonicalOptionId = optionId.toLowerCase()

const storedAnswer = {
  question_id: questionId,
  option_id: optionId,
  prompt: '  ¿Extintor vigente?  ',
  label: '  Conforme  ',
  outcome: 'favorable',
  credit: 'full',
  weight: 10,
  observation: '  Observación exacta  ',
}

const parsedAnswer = {
  ...storedAnswer,
  question_id: canonicalQuestionId,
  option_id: canonicalOptionId,
}

const audit = {
  earned_points: 10,
  max_points: 100,
  passing_percent: 80,
  percentage: 12.5,
  verdict: 'failed',
}

const mutable = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('versioned stored answer snapshot parser', () => {
  it('parses one stored answer with canonical UUIDs and exact text, observation and scoring metadata', () => {
    expect(parseVersionedStoredAnswer(storedAnswer)).toEqual(parsedAnswer)
    expect(parseVersionedStoredAnswer({ ...storedAnswer, observation: null })).toMatchObject({ observation: null })
    expect(parseVersionedStoredAnswer({ ...storedAnswer, observation: '' })).toMatchObject({ observation: '' })
  })

  it('accepts every shared outcome and credit combination', () => {
    const combinations = [
      ['favorable', 'full'], ['unfavorable', 'zero'], ['not_applicable', 'excluded'],
      ['informative', 'excluded'], ['informative', 'full'],
    ] as const
    for (const [outcome, credit] of combinations) {
      expect(parseVersionedStoredAnswer({ ...storedAnswer, outcome, credit }), `${outcome}/${credit}`)
        .toMatchObject({ outcome, credit })
    }
  })

  it('rejects malformed, incomplete or input-shaped answers', () => {
    const cases: Array<[string, unknown]> = [
      ['null', null],
      ['undefined', undefined],
      ['array', [storedAnswer]],
      ['string', 'answer'],
      ['input shape', { question_id: questionId, option_id: optionId, observation: null }],
      ['display option shape', { id: optionId, label: 'Conforme', outcome: 'favorable' }],
    ]
    for (const key of Object.keys(storedAnswer)) {
      const missing = mutable(storedAnswer) as Record<string, unknown>
      delete missing[key]
      cases.push([`missing ${key}`, missing])
    }
    const mutations: Array<[string, (value: Record<string, unknown>) => void]> = [
      ['extra key', (value) => { value.extra = true }],
      ['question id not text', (value) => { value.question_id = 1 }],
      ['question id invalid UUID', (value) => { value.question_id = 'not-a-uuid' }],
      ['option id not text', (value) => { value.option_id = 1 }],
      ['option id invalid UUID', (value) => { value.option_id = 'not-a-uuid' }],
      ['prompt not text', (value) => { value.prompt = 7 }],
      ['prompt blank', (value) => { value.prompt = ' \t\n' }],
      ['prompt Unicode whitespace', (value) => { value.prompt = '\u0085' }],
      ['label not text', (value) => { value.label = 7 }],
      ['label blank', (value) => { value.label = '\u00a0 ' }],
      ['outcome outside vocabulary', (value) => { value.outcome = 'passed' }],
      ['credit outside vocabulary', (value) => { value.credit = 'partial' }],
      ['favorable with zero', (value) => { value.outcome = 'favorable'; value.credit = 'zero' }],
      ['unfavorable with full', (value) => { value.outcome = 'unfavorable'; value.credit = 'full' }],
      ['not applicable with full', (value) => { value.outcome = 'not_applicable'; value.credit = 'full' }],
      ['informative with zero', (value) => { value.outcome = 'informative'; value.credit = 'zero' }],
      ['weight negative', (value) => { value.weight = -1 }],
      ['weight fractional', (value) => { value.weight = 1.5 }],
      ['weight over int32', (value) => { value.weight = 2147483648 }],
      ['weight NaN', (value) => { value.weight = Number.NaN }],
      ['weight Infinity', (value) => { value.weight = Number.POSITIVE_INFINITY }],
      ['weight text', (value) => { value.weight = '10' }],
      ['observation undefined', (value) => { value.observation = undefined }],
      ['observation number', (value) => { value.observation = 4 }],
      ['observation object', (value) => { value.observation = {} }],
      ['unfavorable with null observation', (value) => {
        Object.assign(value, { outcome: 'unfavorable', credit: 'zero', observation: null })
      }],
      ['unfavorable with blank observation', (value) => {
        Object.assign(value, { outcome: 'unfavorable', credit: 'zero', observation: ' \u0085\u00a0' })
      }],
    ]
    for (const [name, mutate] of mutations) {
      const value = mutable(storedAnswer) as Record<string, unknown>
      mutate(value)
      cases.push([name, value])
    }
    for (const [name, value] of cases) {
      expect(parseVersionedStoredAnswer(value), name).toBeNull()
    }
  })

  it('parses ordered stored answers and rejects non-arrays, invalid entries and duplicate identities', () => {
    const second = {
      ...storedAnswer,
      question_id: 'CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC',
      option_id: 'DDDDDDDD-DDDD-4DDD-8DDD-DDDDDDDDDDDD',
      outcome: 'unfavorable',
      credit: 'zero',
      observation: 'Falta señalización',
    }
    expect(parseVersionedStoredAnswers([storedAnswer, second])).toEqual([
      parsedAnswer,
      {
        ...second,
        question_id: second.question_id.toLowerCase(),
        option_id: second.option_id.toLowerCase(),
      },
    ])
    expect(parseVersionedStoredAnswers([])).toBeNull()
    for (const value of [null, undefined, {}, 'answers', [null], [storedAnswer, { ...storedAnswer, question_id: 'bad' }]]) {
      expect(parseVersionedStoredAnswers(value)).toBeNull()
    }
    expect(parseVersionedStoredAnswers([
      storedAnswer,
      { ...second, question_id: canonicalQuestionId },
    ])).toBeNull()
  })
})

describe('versioned stored audit result parser', () => {
  it('distinguishes SQL null from malformed input', () => {
    expect(parseVersionedAuditResult(null)).toBeNull()
    expect(parseVersionedAuditResult(undefined)).toBeUndefined()
    for (const value of [false, 0, 'null', [], {}, {}, { ...audit, extra: true }]) {
      expect(parseVersionedAuditResult(value), JSON.stringify(value)).toBeUndefined()
    }
  })

  it('preserves stored percentage and verdict as authority without recomputing them', () => {
    const stored = { ...audit, earned_points: 10, max_points: 100, passing_percent: 80, percentage: 12.5, verdict: 'passed' }
    expect(parseVersionedAuditResult(stored)).toEqual(stored)
    for (const percentage of [0, 100]) {
      expect(parseVersionedAuditResult({ ...audit, percentage, verdict: 'passed' })).toMatchObject({ percentage, verdict: 'passed' })
    }
    for (const passing of [0, 100]) {
      expect(parseVersionedAuditResult({ ...audit, passing_percent: passing })).toMatchObject({ passing_percent: passing })
    }
  })

  it('accepts a zero maximum only with null percentage and verdict', () => {
    const zero = { earned_points: 0, max_points: 0, passing_percent: 75, percentage: null, verdict: null }
    expect(parseVersionedAuditResult(zero)).toEqual(zero)
    expect(parseVersionedAuditResult({ ...zero, earned_points: 1 })).toBeUndefined()
    expect(parseVersionedAuditResult({ ...zero, percentage: 0 })).toBeUndefined()
    expect(parseVersionedAuditResult({ ...zero, verdict: 'passed' })).toBeUndefined()
    expect(parseVersionedAuditResult({ ...zero, percentage: 0, verdict: 'failed' })).toBeUndefined()
  })

  it('rejects malformed audit shapes, negative points, unbounded values and invalid status', () => {
    const missing: unknown[] = []
    for (const key of Object.keys(audit)) {
      const value = mutable(audit) as Record<string, unknown>
      delete value[key]
      missing.push(value)
    }
    const mutations: Array<[string, (value: Record<string, unknown>) => void]> = [
      ['earned negative', (value) => { value.earned_points = -1 }],
      ['earned NaN', (value) => { value.earned_points = Number.NaN }],
      ['earned Infinity', (value) => { value.earned_points = Number.POSITIVE_INFINITY }],
      ['earned text', (value) => { value.earned_points = '10' }],
      ['earned over maximum', (value) => { value.earned_points = 101 }],
      ['earned fractional', (value) => { value.earned_points = 1.5 }],
      ['max negative', (value) => { value.max_points = -1 }],
      ['max NaN', (value) => { value.max_points = Number.NaN }],
      ['max Infinity', (value) => { value.max_points = Number.POSITIVE_INFINITY }],
      ['max text', (value) => { value.max_points = '100' }],
      ['max fractional', (value) => { value.max_points = 100.5 }],
      ['max not safely representable', (value) => { value.max_points = Number.MAX_SAFE_INTEGER + 1 }],
      ['passing negative', (value) => { value.passing_percent = -0.01 }],
      ['passing above 100', (value) => { value.passing_percent = 100.01 }],
      ['passing NaN', (value) => { value.passing_percent = Number.NaN }],
      ['passing null', (value) => { value.passing_percent = null }],
      ['passing text', (value) => { value.passing_percent = '80' }],
      ['percentage null when max positive', (value) => { value.percentage = null }],
      ['percentage negative', (value) => { value.percentage = -0.01 }],
      ['percentage above 100', (value) => { value.percentage = 100.01 }],
      ['percentage NaN', (value) => { value.percentage = Number.NaN }],
      ['percentage text', (value) => { value.percentage = '12.5' }],
      ['verdict null when max positive', (value) => { value.verdict = null }],
      ['verdict unknown', (value) => { value.verdict = 'approved' }],
      ['verdict boolean', (value) => { value.verdict = true }],
    ]
    for (const value of missing) expect(parseVersionedAuditResult(value)).toBeUndefined()
    for (const [name, mutate] of mutations) {
      const value = mutable(audit) as Record<string, unknown>
      mutate(value)
      expect(parseVersionedAuditResult(value), name).toBeUndefined()
    }
  })
})
