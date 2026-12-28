import { describe, expect, it } from 'vitest'
import type { VersionedTemplateVersion } from '../api/versionedTemplatesClient'
import {
  addOption,
  addQuestion,
  buildVersionedDraftInput,
  changeArea,
  changeAuditEnabled,
  changeAuditPercent,
  changeOptionOutcome,
  changeQuestionOptionMode,
  changeQuestionPrompt,
  changeQuestionWeight,
  changeTitle,
  definitionFromVersionedEditorForm,
  initialVersionedEditorForm,
  moveQuestion,
  removeOption,
  removeQuestion,
  setInformativeCredit,
  updateOptionLabel,
  updateQuestionOptions,
  type VersionedEditorForm,
  type VersionedEditorProblem,
} from './versionedTemplateEditor'
import { parseVersionedAnswerDefinition, type VersionedAnswerDefinition } from './versionedAnswerModel'

const ID = {
  d1: '10000000-0000-4000-8000-000000000001',
  d2: '10000000-0000-4000-8000-000000000002',
  d3: '10000000-0000-4000-8000-000000000003',
  d4: '10000000-0000-4000-8000-000000000004',
  q1: '20000000-0000-4000-8000-000000000001',
  q2: '20000000-0000-4000-8000-000000000002',
  o1: '30000000-0000-4000-8000-000000000001',
  o2: '30000000-0000-4000-8000-000000000002',
  creation: '40000000-0000-4000-8000-000000000001',
  version: '50000000-0000-4000-8000-000000000001',
  template: '60000000-0000-4000-8000-000000000001',
  revision: '70000000-0000-4000-8000-000000000001',
}

function sequence(ids: readonly string[]) {
  let index = 0
  return () => {
    const id = ids[index]
    index += 1
    if (!id) throw new Error('Unexpected id request.')
    return id
  }
}

function fixtureDefinition(): VersionedAnswerDefinition {
  return {
    default_options: [
      { id: ID.d1, label: 'Conforme', outcome: 'favorable', credit: 'full' },
      { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
    ],
    questions: [
      { id: ID.q1, prompt: 'Luz', weight: 15 },
      {
        id: ID.q2,
        prompt: 'Freno',
        weight: 5,
        options: [
          { id: ID.o1, label: 'Aplica', outcome: 'informative', credit: 'excluded' },
          { id: ID.o2, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
        ],
      },
    ],
    audit: { enabled: true, passing_percent: 75.5 },
  }
}

function fixtureVersion(overrides: Partial<VersionedTemplateVersion> = {}): VersionedTemplateVersion {
  return {
    id: ID.version,
    templateId: ID.template,
    version: 2,
    title: 'Montacargas',
    area: 'vehicles',
    items: ['Luz', 'Freno'],
    publishedAt: null,
    draftRevision: ID.revision,
    definition: fixtureDefinition(),
    ...overrides,
  }
}

const withQuestions = (form: VersionedEditorForm, questions: VersionedEditorForm['questions']): VersionedEditorForm => ({
  ...form, questions,
})

describe('versioned template editor model', () => {
  it('creates a new draft and builds the exact create input with inherited questions omitted', () => {
    const form = initialVersionedEditorForm(
      { kind: 'new' },
      sequence([ID.d1, ID.d2, ID.d3, ID.q1]),
    )
    expect(form).not.toBeNull()
    if (!form) return
    expect(form).toEqual({
      title: '',
      area: 'vehicles',
      defaultOptions: [
        { id: ID.d1, label: 'Conforme', outcome: 'favorable', credit: 'full' },
        { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
        { id: ID.d3, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
      ],
      questions: [{ id: ID.q1, prompt: '', weight: '0', options: null }],
      audit: { enabled: false, passingPercent: '' },
    })

    let edited = changeTitle(form, 'Montacargas diario')
    edited = changeArea(edited, 'premises')
    edited = withQuestions(edited, changeQuestionPrompt(edited.questions, ID.q1, 'Extintor vigente'))
    edited = withQuestions(edited, changeQuestionWeight(edited.questions, ID.q1, '10'))
    edited = changeAuditEnabled(edited, true)
    edited = changeAuditPercent(edited, '80')

    const input = buildVersionedDraftInput(edited, null, ID.creation)
    expect(input).toEqual({
      templateId: null,
      creationKey: ID.creation,
      title: 'Montacargas diario',
      area: 'premises',
      definition: {
        default_options: [
          { id: ID.d1, label: 'Conforme', outcome: 'favorable', credit: 'full' },
          { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
          { id: ID.d3, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
        ],
        questions: [{ id: ID.q1, prompt: 'Extintor vigente', weight: 10 }],
        audit: { enabled: true, passing_percent: 80 },
      },
    })
    if (!input || input.templateId !== null) throw new Error('Expected a create input.')
    expect('options' in input.definition.questions[0]).toBe(false)
    expect(parseVersionedAnswerDefinition(input.definition)).not.toBeNull()
  })

  it('adds stable option ids, separates labels from semantics and keeps audit thresholds out of recomputation', () => {
    const form = initialVersionedEditorForm(
      { kind: 'new' },
      sequence([ID.d1, ID.d2, ID.d3, ID.q1]),
    )
    if (!form) throw new Error('Expected a new form.')
    const titled = changeTitle(form, 'Checklist')

    let options = addOption(titled.defaultOptions, ID.d4)
    expect(options[3]).toEqual({ id: ID.d4, label: '', outcome: 'informative', credit: 'excluded' })
    options = updateOptionLabel(options, ID.d4, 'Aplica')
    expect(options[3]).toEqual({ id: ID.d4, label: 'Aplica', outcome: 'informative', credit: 'excluded' })
    options = updateOptionLabel(options, ID.d1, 'No conforme total')
    expect(options[0]).toEqual({ id: ID.d1, label: 'No conforme total', outcome: 'favorable', credit: 'full' })

    options = changeOptionOutcome(options, ID.d1, 'informative')
    expect(options[0]).toEqual({ id: ID.d1, label: 'No conforme total', outcome: 'informative', credit: 'excluded' })
    options = setInformativeCredit(options, ID.d1, true)
    expect(options[0]).toEqual({ id: ID.d1, label: 'No conforme total', outcome: 'informative', credit: 'full' })
    options = changeOptionOutcome(options, ID.d1, 'unfavorable')
    expect(options[0]).toEqual({ id: ID.d1, label: 'No conforme total', outcome: 'unfavorable', credit: 'zero' })
    options = removeOption(options, ID.d2)
    expect(options.map((option) => option.id)).toEqual([ID.d1, ID.d3, ID.d4])

    let questions = addQuestion(changeQuestionPrompt(titled.questions, ID.q1, 'Uno'), ID.q2)
    expect(questions[1]).toEqual({ id: ID.q2, prompt: '', weight: '0', options: null })
    questions = changeQuestionPrompt(questions, ID.q2, 'Dos')
    questions = changeQuestionWeight(questions, ID.q2, '12')
    const moved = moveQuestion(questions, 0, 1)
    expect(moved?.map((question) => question.id)).toEqual([ID.q2, ID.q1])
    expect(moveQuestion(questions, 0, -1)).toBeNull()
    expect(removeQuestion(questions, ID.q1).map((question) => question.id)).toEqual([ID.q2])

    let edited: VersionedEditorForm = {
      ...titled,
      defaultOptions: options,
      questions: moved ?? [],
      audit: { enabled: true, passingPercent: '75.5' },
    }
    const enabled = definitionFromVersionedEditorForm(edited)
    expect(enabled.ok).toBe(true)
    if (enabled.ok) {
      expect(enabled.definition.audit).toEqual({ enabled: true, passing_percent: 75.5 })
      expect(enabled.definition.questions.map((question) => question.weight)).toEqual([12, 0])
    }

    edited = changeAuditEnabled(edited, false)
    expect(edited.audit).toEqual({ enabled: false, passingPercent: '75.5' })
    const disabled = definitionFromVersionedEditorForm(edited)
    expect(disabled).toMatchObject({ ok: true, definition: { audit: { enabled: false, passing_percent: null } } })
    if (disabled.ok) {
      expect(disabled.definition.questions.map((question) => question.weight)).toEqual([12, 0])
    }
  })

  it('round-trips ordered questions, inherited sets and independently editable cloned overrides', () => {
    const draft = fixtureVersion()
    const form = initialVersionedEditorForm({ kind: 'draft', version: draft }, sequence([]))
    expect(form).not.toBeNull()
    if (!form) return
    expect(form.defaultOptions).toEqual(draft.definition.default_options)
    expect(form.questions[0].options).toBeNull()
    expect(form.questions[1].options).toEqual(draft.definition.questions[1].options)
    expect(form.defaultOptions[0]).not.toBe(draft.definition.default_options[0])
    expect(form.questions[1].options?.[0]).not.toBe(draft.definition.questions[1].options?.[0])

    let questions = changeQuestionOptionMode(form.questions, ID.q1, 'custom', form.defaultOptions)
    expect(questions[0].options).toEqual(form.defaultOptions)
    expect(questions[0].options?.[0]).not.toBe(form.defaultOptions[0])
    questions = updateQuestionOptions(questions, ID.q1, (options) => updateOptionLabel(options, ID.d1, 'Luz OK'))
    const defaultsEdited = updateOptionLabel(form.defaultOptions, ID.d1, 'Conforme cambiado')
    expect(questions[0].options?.[0].label).toBe('Luz OK')
    expect(defaultsEdited[0].label).toBe('Conforme cambiado')

    const updated: VersionedEditorForm = { ...form, defaultOptions: defaultsEdited, questions }
    const updateInput = buildVersionedDraftInput(updated, draft, null)
    expect(updateInput).toEqual({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: ID.revision,
      title: 'Montacargas',
      area: 'vehicles',
      definition: {
        default_options: [
          { id: ID.d1, label: 'Conforme cambiado', outcome: 'favorable', credit: 'full' },
          { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
        ],
        questions: [
          {
            id: ID.q1,
            prompt: 'Luz',
            weight: 15,
            options: [
              { id: ID.d1, label: 'Luz OK', outcome: 'favorable', credit: 'full' },
              { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
            ],
          },
          {
            id: ID.q2,
            prompt: 'Freno',
            weight: 5,
            options: [
              { id: ID.o1, label: 'Aplica', outcome: 'informative', credit: 'excluded' },
              { id: ID.o2, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
            ],
          },
        ],
        audit: { enabled: true, passing_percent: 75.5 },
      },
    })

    const published = fixtureVersion({ publishedAt: '2026-12-09T10:00:00Z', draftRevision: null })
    const inherited = changeQuestionOptionMode(questions, ID.q1, 'inherit', defaultsEdited)
    const cloneInput = buildVersionedDraftInput({ ...form, defaultOptions: defaultsEdited, questions: inherited }, published, null)
    expect(cloneInput).toMatchObject({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: null,
    })
    if (!cloneInput || cloneInput.templateId === null) throw new Error('Expected an update-shaped input.')
    expect('options' in cloneInput.definition.questions[0]).toBe(false)
    expect(initialVersionedEditorForm({ kind: 'draft', version: published }, sequence([]))).toBeNull()
    expect(initialVersionedEditorForm({ kind: 'clone', version: draft }, sequence([]))).toBeNull()
  })

  it('rejects invalid fields, weights, thresholds and empty option sets before building', () => {
    const base = initialVersionedEditorForm(
      { kind: 'new' },
      sequence([ID.d1, ID.d2, ID.d3, ID.q1]),
    )
    if (!base) throw new Error('Expected a new form.')
    let valid = changeTitle(base, 'Checklist')
    valid = withQuestions(valid, changeQuestionPrompt(valid.questions, ID.q1, 'Pregunta'))
    valid = changeAuditEnabled(valid, true)
    valid = changeAuditPercent(valid, '75')
    expect(definitionFromVersionedEditorForm(valid).ok).toBe(true)
    expect(buildVersionedDraftInput(valid, null, ID.creation)).not.toBeNull()
    expect(buildVersionedDraftInput(valid, null, null)).toBeNull()
    expect(buildVersionedDraftInput(valid, null, 'not-a-uuid')).toBeNull()

    const cases: Array<[string, VersionedEditorForm, VersionedEditorProblem]> = [
      ['blank title', changeTitle(valid, '  '), 'title'],
      ['blank default label', { ...valid, defaultOptions: updateOptionLabel(valid.defaultOptions, ID.d1, ' ') }, 'option-label'],
      ['empty default options', { ...valid, defaultOptions: [] }, 'default-options'],
      ['duplicate default option id', {
        ...valid, defaultOptions: [valid.defaultOptions[0], { ...valid.defaultOptions[1], id: ID.d1 }, valid.defaultOptions[2]],
      }, 'option-id'],
      ['invalid option credit', {
        ...valid, defaultOptions: [{ ...valid.defaultOptions[0], credit: 'zero' }, ...valid.defaultOptions.slice(1)],
      }, 'option-credit'],
      ['blank prompt', withQuestions(valid, changeQuestionPrompt(valid.questions, ID.q1, ' ')), 'question-prompt'],
      ['blank weight', withQuestions(valid, changeQuestionWeight(valid.questions, ID.q1, '')), 'question-weight'],
      ['fractional weight', withQuestions(valid, changeQuestionWeight(valid.questions, ID.q1, '1.5')), 'question-weight'],
      ['overflow weight', withQuestions(valid, changeQuestionWeight(valid.questions, ID.q1, '2147483648')), 'question-weight'],
      ['empty override', withQuestions(valid, [{ ...valid.questions[0], options: [] }]), 'question-options'],
      ['blank enabled threshold', changeAuditPercent(valid, ' '), 'audit-threshold'],
      ['threshold over range', changeAuditPercent(valid, '100.1'), 'audit-threshold'],
      ['negative threshold', changeAuditPercent(valid, '-1'), 'audit-threshold'],
    ]
    for (const [name, form, problem] of cases) {
      const result = definitionFromVersionedEditorForm(form)
      expect(result.ok, name).toBe(false)
      if (!result.ok) expect(result.problems, name).toContain(problem)
      expect(buildVersionedDraftInput(form, null, ID.creation), name).toBeNull()
    }

    const boundaries = withQuestions(
      changeAuditPercent({ ...valid, audit: { enabled: true, passingPercent: '0' } }, '100'),
      changeQuestionWeight(valid.questions, ID.q1, '2147483647'),
    )
    expect(definitionFromVersionedEditorForm(boundaries).ok).toBe(true)

    const disabled = { ...valid, audit: { enabled: false, passingPercent: 'not-a-number' } }
    expect(definitionFromVersionedEditorForm(disabled)).toMatchObject({
      ok: true,
      definition: { audit: { enabled: false, passing_percent: null } },
    })
  })
})
