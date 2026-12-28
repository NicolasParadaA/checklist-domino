import { describe, expect, it } from 'vitest'
import type { VersionedInspectionQuestion } from '../api/versionedInspectionsClient'
import {
  EMPTY_VERSIONED_INSPECTION_DRAFT,
  observationRequiredFor,
  selectedVersionedOption,
  validateVersionedInspectionDrafts,
  versionedDraftOf,
  type VersionedInspectionDrafts,
} from './versionedInspectionForm'

const Q1 = '11111111-1111-4111-8111-111111111111'
const Q2 = '22222222-2222-4222-8222-222222222222'
const Q3 = '33333333-3333-4333-8333-333333333333'
const O1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const O2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const O3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const O4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const O6 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

const questions: readonly VersionedInspectionQuestion[] = [
  {
    id: Q1,
    prompt: 'Extintor',
    options: [
      { id: O1, label: 'Conforme', outcome: 'favorable' },
      { id: O2, label: 'No conforme', outcome: 'unfavorable' },
      { id: O3, label: 'No aplica', outcome: 'not_applicable' },
      { id: O4, label: 'Informativo', outcome: 'informative' },
    ],
  },
  {
    id: Q2,
    prompt: 'Señalización',
    options: [
      { id: O1, label: 'Conforme', outcome: 'favorable' },
      { id: O2, label: 'No conforme', outcome: 'unfavorable' },
    ],
  },
]

describe('versioned inspection form model', () => {
  it('returns the empty draft for an untouched question and the stored draft otherwise', () => {
    const drafts: VersionedInspectionDrafts = {
      [Q1]: { optionId: O2, observation: 'Falta presión' },
    }

    expect(versionedDraftOf(drafts, Q1)).toEqual({ optionId: O2, observation: 'Falta presión' })
    expect(versionedDraftOf(drafts, Q2)).toEqual(EMPTY_VERSIONED_INSPECTION_DRAFT)
    expect(EMPTY_VERSIONED_INSPECTION_DRAFT).toEqual({ optionId: null, observation: '' })
  })

  it('resolves the selected option by exact id within its own question and never by label', () => {
    const trap: VersionedInspectionQuestion = {
      id: Q1,
      prompt: 'Extintor',
      options: [
        { id: O1, label: 'No conforme', outcome: 'favorable' },
        { id: O2, label: 'No conforme', outcome: 'unfavorable' },
      ],
    }

    expect(selectedVersionedOption(trap, { optionId: O2, observation: '' })).toEqual({
      id: O2,
      label: 'No conforme',
      outcome: 'unfavorable',
    })
    expect(selectedVersionedOption(trap, { optionId: null, observation: '' })).toBeNull()
    expect(selectedVersionedOption(trap, { optionId: O6, observation: '' })).toBeNull()
    expect(selectedVersionedOption(trap, { optionId: O2.toUpperCase(), observation: '' })).toBeNull()
    expect(selectedVersionedOption(questions[1], { optionId: O3, observation: '' })).toBeNull()
  })

  it('requires an observation only for the unfavorable outcome', () => {
    expect(observationRequiredFor(null)).toBe(false)
    expect(observationRequiredFor(questions[0].options[0])).toBe(false)
    expect(observationRequiredFor(questions[0].options[1])).toBe(true)
    expect(observationRequiredFor(questions[0].options[2])).toBe(false)
    expect(observationRequiredFor(questions[0].options[3])).toBe(false)
  })

  it('builds validated answers in the frozen question order using exact ids and drops blank observations', () => {
    const drafts: VersionedInspectionDrafts = {
      [Q2]: { optionId: O1, observation: '  ' },
      [Q3]: { optionId: O6, observation: 'stale' },
      [Q1]: { optionId: O3, observation: '' },
    }

    expect(validateVersionedInspectionDrafts(questions, drafts)).toEqual({
      answers: [
        { question_id: Q1, option_id: O3, observation: null },
        { question_id: Q2, option_id: O1, observation: null },
      ],
      errors: {},
    })
  })

  it('reports every unanswered question inline and rejects option ids outside the question', () => {
    const result = validateVersionedInspectionDrafts(questions, {
      [Q1]: { optionId: null, observation: 'texto' },
      [Q2]: { optionId: O6, observation: '' },
    })

    expect(result).toEqual({
      answers: [],
      errors: {
        [Q1]: { answer: true },
        [Q2]: { answer: true },
      },
    })
  })

  it.each(['', ' ', '\t\n', '\u00a0', '\u202f', '\ufeff', '\u0085'])(
    'rejects an unfavorable option with the blank observation %j',
    (blank) => {
      const result = validateVersionedInspectionDrafts([questions[0]], {
        [Q1]: { optionId: O2, observation: blank },
      })

      expect(result).toEqual({
        answers: [],
        errors: { [Q1]: { observation: true } },
      })
    },
  )

  it('accepts a blank observation with a null value for every non-unfavorable outcome', () => {
    for (const option of questions[0].options.filter((candidate) => candidate.outcome !== 'unfavorable')) {
      const result = validateVersionedInspectionDrafts([questions[0]], {
        [Q1]: { optionId: option.id, observation: ' \u00a0 ' },
      })

      expect(result).toEqual({
        answers: [{ question_id: Q1, option_id: option.id, observation: null }],
        errors: {},
      })
    }
  })

  it('preserves a nonblank observation verbatim, including surrounding whitespace', () => {
    const result = validateVersionedInspectionDrafts([questions[0]], {
      [Q1]: { optionId: O2, observation: '  Falta presión  ' },
    })

    expect(result).toEqual({
      answers: [{ question_id: Q1, option_id: O2, observation: '  Falta presión  ' }],
      errors: {},
    })
  })

  it('decides observation requirements by outcome, not by the configured label', () => {
    const trap: VersionedInspectionQuestion = {
      id: Q1,
      prompt: 'Extintor',
      options: [
        { id: O1, label: 'No conforme', outcome: 'favorable' },
        { id: O2, label: 'Conforme', outcome: 'unfavorable' },
      ],
    }

    expect(validateVersionedInspectionDrafts([trap], {
      [Q1]: { optionId: O1, observation: '' },
    })).toEqual({
      answers: [{ question_id: Q1, option_id: O1, observation: null }],
      errors: {},
    })
    expect(validateVersionedInspectionDrafts([trap], {
      [Q1]: { optionId: O2, observation: '' },
    })).toEqual({
      answers: [],
      errors: { [Q1]: { observation: true } },
    })
    expect(validateVersionedInspectionDrafts([trap], {
      [Q1]: { optionId: O2, observation: 'Falla' },
    })).toEqual({
      answers: [{ question_id: Q1, option_id: O2, observation: 'Falla' }],
      errors: {},
    })
  })

  it('collects the errors of every question in one validation pass', () => {
    const result = validateVersionedInspectionDrafts(questions, {
      [Q1]: { optionId: null, observation: '' },
      [Q2]: { optionId: O2, observation: '\u00a0' },
    })

    expect(result).toEqual({
      answers: [],
      errors: {
        [Q1]: { answer: true },
        [Q2]: { observation: true },
      },
    })
  })

  it('returns no answers and no errors for an empty question list', () => {
    expect(validateVersionedInspectionDrafts([], {})).toEqual({ answers: [], errors: {} })
  })
})
