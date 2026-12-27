import type { InspectionHistoryFilter } from '../api/inspectionHistoryClient'
import { UUID_PATTERN } from '../../../shared/kernel/identifiers'
import { TEMPLATE_AREAS, type TemplateArea } from '../../../shared/kernel/workAreas'
import { historyDateBounds } from './historyCalendar'

export type InspectionHistoryDraft = {
  area: string
  workerId: string
  from: string
  to: string
}

export type InspectionHistoryFilterError =
  | { readonly ok: false; readonly reason: 'query' | 'area' | 'worker' | 'empty-date' }
  | { readonly ok: false; readonly reason: 'date-bounds'; readonly message: string }

export type InspectionHistoryUrlState =
  | {
      readonly ok: true
      readonly draft: InspectionHistoryDraft
      readonly filter: InspectionHistoryFilter
    }
  | InspectionHistoryFilterError

export const EMPTY_INSPECTION_HISTORY_DRAFT: InspectionHistoryDraft = {
  area: '', workerId: '', from: '', to: '',
}

const INVALID_QUERY = { ok: false, reason: 'query' } as const
const KNOWN_PARAMS = ['area', 'workerId', 'fromDate', 'toDate'] as const

function knownArea(value: string): value is TemplateArea {
  return TEMPLATE_AREAS.some((candidate) => candidate === value)
}

export function sameInspectionHistoryDraft(
  left: InspectionHistoryDraft,
  right: InspectionHistoryDraft,
): boolean {
  return left.area === right.area
    && left.workerId === right.workerId
    && left.from === right.from
    && left.to === right.to
}

export function parseInspectionHistorySearch(search: string): InspectionHistoryUrlState {
  const params = new URLSearchParams(search)
  if (KNOWN_PARAMS.some((key) => params.getAll(key).length > 1)) return INVALID_QUERY

  const areaValue = params.get('area')
  let area: TemplateArea | undefined
  if (areaValue !== null) {
    if (!knownArea(areaValue)) return INVALID_QUERY
    area = areaValue
  }

  const workerValue = params.get('workerId')
  let workerId = ''
  if (workerValue !== null) {
    if (!UUID_PATTERN.test(workerValue)) return INVALID_QUERY
    workerId = workerValue
  }

  const fromDate = params.get('fromDate')
  const toDate = params.get('toDate')
  if (fromDate === '' || toDate === '') return { ok: false, reason: 'empty-date' }
  const from = fromDate ?? ''
  const to = toDate ?? ''
  const bounds = historyDateBounds(from, to)
  if (!bounds.ok) return { ...bounds, reason: 'date-bounds' }

  return {
    ok: true,
    draft: { area: area ?? '', workerId, from, to },
    filter: {
      ...(area ? { area } : {}),
      ...(workerId ? { workerId } : {}),
      ...(bounds.from ? { from: bounds.from } : {}),
      ...(bounds.to ? { to: bounds.to } : {}),
    },
  }
}

export function serializeInspectionHistoryDraft(draft: InspectionHistoryDraft):
  | { readonly ok: true; readonly search: string }
  | InspectionHistoryFilterError {
  if (draft.area !== '' && !knownArea(draft.area)) return { ok: false, reason: 'area' }
  if (draft.workerId !== '' && !UUID_PATTERN.test(draft.workerId)) return { ok: false, reason: 'worker' }
  const bounds = historyDateBounds(draft.from, draft.to)
  if (!bounds.ok) return { ...bounds, reason: 'date-bounds' }

  const params = new URLSearchParams()
  if (draft.area) params.append('area', draft.area)
  if (draft.workerId) params.append('workerId', draft.workerId)
  if (draft.from) params.append('fromDate', draft.from)
  if (draft.to) params.append('toDate', draft.to)
  const query = params.toString()
  return { ok: true, search: query ? `?${query}` : '' }
}
