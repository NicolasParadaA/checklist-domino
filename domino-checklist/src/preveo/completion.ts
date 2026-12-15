import type { Evidence } from './EvidenceDialog'
import type { Inspection } from './overview'

type Answer = 'complies' | 'doesNotComply' | 'notApplicable'
export type ChecklistDraft = {
  template: ChecklistTemplate
  site: string
  answers: Partial<Record<number, Answer>>
  evidence?: Partial<Record<number | 'general', Evidence>>
}
export type ChecklistTemplate = {
  id: string
  title: string
  version: number
  status: 'published' | 'draft'
  questions: readonly string[]
}
export type InspectionSnapshot = {
  templateId: string
  title: string
  version: number
  questions: {
    id: number
    text: string
    answer: Answer
    evidence?: Evidence
    finding?: { id: string; status: 'open' }
  }[]
  general?: Evidence
}

export function firstInvalid(draft: ChecklistDraft, questions: readonly string[]) {
  for (const index of questions.keys()) {
    const answer = draft.answers[index]
    if (!answer) return { index, message: 'Respondé el punto ' + (index + 1) + ' antes de finalizar.' }
    if (answer === 'doesNotComply' && !draft.evidence?.[index]?.note?.trim()) {
      return { index, message: 'La observación del punto ' + (index + 1) + ' es obligatoria para «No cumple».' }
    }
  }
  return null
}

export function createCompletion(draft: ChecklistDraft, id: string, completedAt: Date): Inspection {
  const { questions, title, version } = draft.template
  const invalid = firstInvalid(draft, questions)
  if (invalid) throw new Error(invalid.message)
  const questionSnapshots = questions.map((text, index) => ({
    id: index + 1, text, answer: draft.answers[index]!,
    evidence: draft.evidence?.[index],
    ...(draft.answers[index] === 'doesNotComply'
      ? { finding: { id: id + '-finding-' + (index + 1), status: 'open' as const } }
      : {}),
  }))
  const complies = questionSnapshots.filter(question => question.answer === 'complies').length
  const doesNotComply = questionSnapshots.filter(question => question.answer === 'doesNotComply').length
  return {
    id, site: draft.site, completedAt, complies, doesNotComply,
    openFindings: doesNotComply, pendingActions: 0,
    snapshot: { templateId: draft.template.id, title, version, questions: questionSnapshots, general: draft.evidence?.general },
  }
}
