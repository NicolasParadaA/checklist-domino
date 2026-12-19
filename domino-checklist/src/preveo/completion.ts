import type { Evidence } from './EvidenceDialog'
import type { Inspection } from './overview'

export type Answer = 'complies' | 'doesNotComply' | 'notApplicable'
export type PhotoPolicy = 'optional' | 'onNonconformance' | 'anyAnswered'
export type ChecklistQuestion = {
  id: string
  text: string
  required: boolean
  allowsNotApplicable: boolean
  photoPolicy: PhotoPolicy
  sectionId?: string
}
export type ChecklistSection = { id: string; title: string }
export type ChecklistDraft = {
  template: ChecklistTemplate
  site: string
  answers: Partial<Record<string, Answer>>
  evidence?: Partial<Record<string, Evidence>>
  generalEvidence?: Evidence
}
export type ChecklistTemplate = {
  id: string
  title: string
  version: number
  status: 'published' | 'draft'
  questions: readonly ChecklistQuestion[]
  description?: string
  sections?: readonly ChecklistSection[]
}
export type InspectionSnapshot = {
  templateId: string
  title: string
  version: number
  questions: {
    id: string
    text: string
    required: boolean
    allowsNotApplicable: boolean
    photoPolicy: PhotoPolicy
    answer?: Answer
    evidence?: Evidence
    finding?: { id: string; status: 'open' }
  }[]
  general?: Evidence
}

export function requiresPhoto(question: ChecklistQuestion, answer: Answer | undefined) {
  return question.photoPolicy === 'anyAnswered'
    ? answer !== undefined
    : question.photoPolicy === 'onNonconformance' && answer === 'doesNotComply'
}

export function firstInvalid(draft: ChecklistDraft) {
  for (const [index, question] of draft.template.questions.entries()) {
    const answer = draft.answers[question.id]
    if (question.required && !answer) {
      return { index, message: 'Respondé el punto ' + (index + 1) + ' antes de finalizar.' }
    }
    if (answer === 'notApplicable' && !question.allowsNotApplicable) {
      return { index, message: 'El punto ' + (index + 1) + ' no permite «No aplica».' }
    }
    const evidence = draft.evidence?.[question.id]
    if (answer === 'doesNotComply' && !evidence?.note?.trim()) {
      return { index, message: 'La observación del punto ' + (index + 1) + ' es obligatoria para «No cumple».' }
    }
    if (requiresPhoto(question, answer) && !evidence?.photo) {
      return { index, message: 'La foto del punto ' + (index + 1) + ' es obligatoria para esta respuesta.' }
    }
  }
  return null
}

export function createCompletion(draft: ChecklistDraft, id: string, completedAt: Date): Inspection {
  const { questions, title, version } = draft.template
  const invalid = firstInvalid(draft)
  if (invalid) throw new Error(invalid.message)
  const questionSnapshots = questions.map(question => {
    const answer = draft.answers[question.id]
    return {
      id: question.id, text: question.text, required: question.required,
      allowsNotApplicable: question.allowsNotApplicable, photoPolicy: question.photoPolicy,
      ...(answer ? { answer } : {}), evidence: draft.evidence?.[question.id],
      ...(answer === 'doesNotComply'
        ? { finding: { id: id + '-finding-' + question.id, status: 'open' as const } }
        : {}),
    }
  })
  const complies = questionSnapshots.filter(question => question.answer === 'complies').length
  const doesNotComply = questionSnapshots.filter(question => question.answer === 'doesNotComply').length
  return {
    id, site: draft.site, completedAt, complies, doesNotComply,
    openFindings: doesNotComply, pendingActions: 0,
    snapshot: { templateId: draft.template.id, title, version, questions: questionSnapshots, general: draft.generalEvidence },
  }
}
