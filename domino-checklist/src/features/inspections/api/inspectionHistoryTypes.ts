import type { TemplateArea } from '../../../shared/kernel/workAreas'

export type InspectionHistoryFilter = {
  readonly area?: TemplateArea
  readonly from?: string
  readonly to?: string
  readonly workerId?: string
}

export type InspectionHistoryAnswer = {
  readonly result: 'conforme' | 'no_conforme'
  readonly observation: string | null
}

export type InspectionHistoryAttempt = {
  readonly workerId: string
  readonly assignmentId: string
  readonly attemptId: string
  readonly attemptNo: number
  readonly templateVersionId: string
  readonly title: string
  readonly area: TemplateArea
  readonly version: number
  readonly items: readonly string[]
  readonly answers: readonly InspectionHistoryAnswer[]
  readonly status: 'submitted'
  readonly submittedAt: string
}
