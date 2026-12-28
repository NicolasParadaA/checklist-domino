import {
  isAnswerCreditForOutcome,
  isAnswerOutcome,
  type AnswerCredit,
  type AnswerOutcome,
} from '../../../shared/kernel/answerOptions'
import { UUID_PATTERN } from '../../../shared/kernel/identifiers'
import { nonblank } from '../../../shared/kernel/nonblank'
import { TEMPLATE_AREAS, type TemplateArea } from '../../../shared/kernel/workAreas'
import type {
  SaveVersionedTemplateDraftInput,
  VersionedTemplateVersion,
} from '../api/versionedTemplatesClient'
import {
  parseVersionedAnswerDefinition,
  type VersionedAnswerDefinition,
  type VersionedAnswerOption,
  type VersionedAnswerQuestion,
} from './versionedAnswerModel'

export type VersionedEditorOption = {
  readonly id: string
  readonly label: string
  readonly outcome: AnswerOutcome
  readonly credit: AnswerCredit
}

export type VersionedEditorQuestion = {
  readonly id: string
  readonly prompt: string
  readonly weight: string
  /** `null` inherits `default_options`; an array replaces them for this question only. */
  readonly options: readonly VersionedEditorOption[] | null
}

export type VersionedEditorAudit = {
  readonly enabled: boolean
  readonly passingPercent: string
}

export type VersionedEditorForm = {
  readonly title: string
  readonly area: TemplateArea
  readonly defaultOptions: readonly VersionedEditorOption[]
  readonly questions: readonly VersionedEditorQuestion[]
  readonly audit: VersionedEditorAudit
}

export type VersionedTemplateEditorInitial =
  | { readonly kind: 'new'; readonly area?: TemplateArea }
  | { readonly kind: 'draft'; readonly version: VersionedTemplateVersion }
  | { readonly kind: 'clone'; readonly version: VersionedTemplateVersion }

export type VersionedEditorProblem =
  | 'title'
  | 'area'
  | 'default-options'
  | 'option-id'
  | 'option-label'
  | 'option-credit'
  | 'question-id'
  | 'question-prompt'
  | 'question-weight'
  | 'question-options'
  | 'audit-threshold'
  | 'definition'

export type VersionedEditorDefinitionBuild =
  | { readonly ok: true; readonly definition: VersionedAnswerDefinition }
  | { readonly ok: false; readonly problems: readonly VersionedEditorProblem[] }

const MAX_WEIGHT = 2147483647

function optionFromDefinition(option: VersionedAnswerOption): VersionedEditorOption {
  return { id: option.id, label: option.label, outcome: option.outcome, credit: option.credit }
}

function optionsFromDefinition(options: readonly VersionedAnswerOption[]): readonly VersionedEditorOption[] {
  return options.map(optionFromDefinition)
}

function definitionOptions(options: readonly VersionedEditorOption[]): readonly VersionedAnswerOption[] {
  return options.map((option) => ({
    id: option.id,
    label: option.label,
    outcome: option.outcome,
    credit: option.credit,
  }))
}

function parseWeight(value: string): number | null {
  const text = value.trim()
  if (!/^\d+$/.test(text)) return null
  const weight = Number(text)
  return Number.isSafeInteger(weight) && weight <= MAX_WEIGHT ? weight : null
}

function parseThreshold(value: string): number | null {
  const text = value.trim()
  if (text === '') return null
  const threshold = Number(text)
  return Number.isFinite(threshold) && threshold >= 0 && threshold <= 100 ? threshold : null
}

export function cloneOptions(options: readonly VersionedEditorOption[]): readonly VersionedEditorOption[] {
  return options.map((option) => ({ ...option }))
}

export function newVersionedEditorForm(area: TemplateArea, newId: () => string): VersionedEditorForm {
  return {
    title: '',
    area,
    defaultOptions: [
      { id: newId(), label: 'Conforme', outcome: 'favorable', credit: 'full' },
      { id: newId(), label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
      { id: newId(), label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
    ],
    questions: [{ id: newId(), prompt: '', weight: '0', options: null }],
    audit: { enabled: false, passingPercent: '' },
  }
}

export function versionedEditorFormFromVersion(version: VersionedTemplateVersion): VersionedEditorForm {
  return {
    title: version.title,
    area: version.area,
    defaultOptions: optionsFromDefinition(version.definition.default_options),
    questions: version.definition.questions.map((question) => ({
      id: question.id,
      prompt: question.prompt,
      weight: String(question.weight),
      options: question.options === undefined ? null : optionsFromDefinition(question.options),
    })),
    audit: version.definition.audit.enabled
      ? { enabled: true, passingPercent: String(version.definition.audit.passing_percent) }
      : { enabled: false, passingPercent: '' },
  }
}

export function initialVersionedEditorForm(
  initial: VersionedTemplateEditorInitial,
  newId: () => string,
): VersionedEditorForm | null {
  if (initial.kind === 'new') {
    if (initial.area !== undefined && !TEMPLATE_AREAS.some((area) => area === initial.area)) return null
    return newVersionedEditorForm(initial.area ?? 'vehicles', newId)
  }
  if (initial.kind === 'draft') {
    if (initial.version.publishedAt !== null || initial.version.draftRevision === null) return null
    return versionedEditorFormFromVersion(initial.version)
  }
  if (initial.version.publishedAt === null || initial.version.draftRevision !== null) return null
  return versionedEditorFormFromVersion(initial.version)
}

export function changeTitle(form: VersionedEditorForm, title: string): VersionedEditorForm {
  return { ...form, title }
}

export function changeArea(form: VersionedEditorForm, area: TemplateArea): VersionedEditorForm {
  return { ...form, area }
}

export function changeAuditEnabled(form: VersionedEditorForm, enabled: boolean): VersionedEditorForm {
  return { ...form, audit: { ...form.audit, enabled } }
}

export function changeAuditPercent(form: VersionedEditorForm, passingPercent: string): VersionedEditorForm {
  return { ...form, audit: { ...form.audit, passingPercent } }
}

export function addOption(
  options: readonly VersionedEditorOption[],
  id: string,
): readonly VersionedEditorOption[] {
  return [...options, { id, label: '', outcome: 'informative', credit: 'excluded' }]
}

export function removeOption(
  options: readonly VersionedEditorOption[],
  id: string,
): readonly VersionedEditorOption[] {
  return options.filter((option) => option.id !== id)
}

export function updateOptionLabel(
  options: readonly VersionedEditorOption[],
  id: string,
  label: string,
): readonly VersionedEditorOption[] {
  return options.map((option) => (option.id === id ? { ...option, label } : option))
}

export function changeOptionOutcome(
  options: readonly VersionedEditorOption[],
  id: string,
  outcome: AnswerOutcome,
): readonly VersionedEditorOption[] {
  return options.map((option) => {
    if (option.id !== id || !isAnswerOutcome(outcome) || option.outcome === outcome) return option
    const credit: AnswerCredit = outcome === 'favorable'
      ? 'full'
      : outcome === 'unfavorable' ? 'zero' : 'excluded'
    return { ...option, outcome, credit }
  })
}

export function setInformativeCredit(
  options: readonly VersionedEditorOption[],
  id: string,
  full: boolean,
): readonly VersionedEditorOption[] {
  return options.map((option) => {
    if (option.id !== id || option.outcome !== 'informative') return option
    const credit: AnswerCredit = full ? 'full' : 'excluded'
    return option.credit === credit ? option : { ...option, credit }
  })
}

export function addQuestion(
  questions: readonly VersionedEditorQuestion[],
  id: string,
): readonly VersionedEditorQuestion[] {
  return [...questions, { id, prompt: '', weight: '0', options: null }]
}

export function removeQuestion(
  questions: readonly VersionedEditorQuestion[],
  id: string,
): readonly VersionedEditorQuestion[] {
  return questions.filter((question) => question.id !== id)
}

export function changeQuestionPrompt(
  questions: readonly VersionedEditorQuestion[],
  id: string,
  prompt: string,
): readonly VersionedEditorQuestion[] {
  return questions.map((question) => (question.id === id ? { ...question, prompt } : question))
}

export function changeQuestionWeight(
  questions: readonly VersionedEditorQuestion[],
  id: string,
  weight: string,
): readonly VersionedEditorQuestion[] {
  return questions.map((question) => (question.id === id ? { ...question, weight } : question))
}

export function updateQuestionOptions(
  questions: readonly VersionedEditorQuestion[],
  questionId: string,
  update: (options: readonly VersionedEditorOption[]) => readonly VersionedEditorOption[],
): readonly VersionedEditorQuestion[] {
  return questions.map((question) => {
    if (question.id !== questionId || question.options === null) return question
    return { ...question, options: update(question.options) }
  })
}

export function changeQuestionOptionMode(
  questions: readonly VersionedEditorQuestion[],
  questionId: string,
  mode: 'inherit' | 'custom',
  defaultOptions: readonly VersionedEditorOption[],
): readonly VersionedEditorQuestion[] {
  return questions.map((question) => {
    if (question.id !== questionId) return question
    if (mode === 'inherit') return question.options === null ? question : { ...question, options: null }
    return question.options === null ? { ...question, options: cloneOptions(defaultOptions) } : question
  })
}

export function moveQuestion(
  questions: readonly VersionedEditorQuestion[],
  index: number,
  offset: number,
): readonly VersionedEditorQuestion[] | null {
  const target = index + offset
  const inBounds = (position: number) => Number.isInteger(position) && position >= 0 && position < questions.length
  if (!inBounds(index) || !inBounds(target)) return null
  const reordered = [...questions]
  ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
  return reordered
}

function pushProblem(problems: VersionedEditorProblem[], problem: VersionedEditorProblem) {
  if (!problems.includes(problem)) problems.push(problem)
}

function validateOptions(
  options: readonly VersionedEditorOption[],
  problems: VersionedEditorProblem[],
  emptyProblem: VersionedEditorProblem,
) {
  if (options.length === 0) {
    pushProblem(problems, emptyProblem)
    return
  }
  const seen = new Set<string>()
  for (const option of options) {
    const normalized = option.id.toLowerCase()
    if (!UUID_PATTERN.test(option.id) || seen.has(normalized)) pushProblem(problems, 'option-id')
    seen.add(normalized)
    if (!nonblank(option.label)) pushProblem(problems, 'option-label')
    if (!isAnswerOutcome(option.outcome) || !isAnswerCreditForOutcome(option.outcome, option.credit)) {
      pushProblem(problems, 'option-credit')
    }
  }
}

export function validateVersionedEditorForm(form: VersionedEditorForm): readonly VersionedEditorProblem[] {
  const problems: VersionedEditorProblem[] = []
  if (!nonblank(form.title)) pushProblem(problems, 'title')
  if (!TEMPLATE_AREAS.some((area) => area === form.area)) pushProblem(problems, 'area')
  validateOptions(form.defaultOptions, problems, 'default-options')
  const questionIds = new Set<string>()
  for (const question of form.questions) {
    const normalized = question.id.toLowerCase()
    if (!UUID_PATTERN.test(question.id) || questionIds.has(normalized)) pushProblem(problems, 'question-id')
    questionIds.add(normalized)
    if (!nonblank(question.prompt)) pushProblem(problems, 'question-prompt')
    if (parseWeight(question.weight) === null) pushProblem(problems, 'question-weight')
    if (question.options !== null) validateOptions(question.options, problems, 'question-options')
  }
  if (form.audit.enabled && parseThreshold(form.audit.passingPercent) === null) {
    pushProblem(problems, 'audit-threshold')
  }
  return problems
}

export function definitionFromVersionedEditorForm(form: VersionedEditorForm): VersionedEditorDefinitionBuild {
  const problems = validateVersionedEditorForm(form)
  if (problems.length > 0) return { ok: false, problems }
  const questions: VersionedAnswerQuestion[] = form.questions.map((question) => {
    const base = {
      id: question.id,
      prompt: question.prompt,
      weight: parseWeight(question.weight) as number,
    }
    return question.options === null ? base : { ...base, options: definitionOptions(question.options) }
  })
  const definition: VersionedAnswerDefinition = {
    default_options: definitionOptions(form.defaultOptions),
    questions,
    audit: form.audit.enabled
      ? { enabled: true, passing_percent: parseThreshold(form.audit.passingPercent) as number }
      : { enabled: false, passing_percent: null },
  }
  if (parseVersionedAnswerDefinition(definition) === null) return { ok: false, problems: ['definition'] }
  return { ok: true, definition }
}

export function buildVersionedDraftInput(
  form: VersionedEditorForm,
  target: VersionedTemplateVersion | null,
  creationKey: string | null,
): SaveVersionedTemplateDraftInput | null {
  const built = definitionFromVersionedEditorForm(form)
  if (!built.ok) return null
  if (target === null) {
    if (creationKey === null || !UUID_PATTERN.test(creationKey)) return null
    return {
      templateId: null,
      creationKey,
      title: form.title,
      area: form.area,
      definition: built.definition,
    }
  }
  if (!UUID_PATTERN.test(target.templateId) || !UUID_PATTERN.test(target.id)) return null
  if (target.draftRevision !== null && !UUID_PATTERN.test(target.draftRevision)) return null
  return {
    templateId: target.templateId,
    expectedVersionId: target.id,
    expectedDraftRevision: target.draftRevision,
    title: form.title,
    area: form.area,
    definition: built.definition,
  }
}
