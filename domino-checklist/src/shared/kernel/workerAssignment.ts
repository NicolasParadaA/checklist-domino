import { TEMPLATE_AREAS, type TemplateArea } from './workAreas'

/** One assignment as its own worker sees it in the inbox. */
export type WorkerAssignment = {
  readonly id: string
  readonly title: string
  readonly area: TemplateArea
  readonly version: number
  /** Calendar date `YYYY-MM-DD`; never converted to an instant. */
  readonly dueOn: string
}

const CALENDAR_DATE = /^(\d{4,7})-(\d{2})-(\d{2})( BC)?$/

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** Accept finite PostgreSQL ISO calendar dates, including unpadded long years and BC. */
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = CALENDAR_DATE.exec(value)
  if (!match) return false
  const [, yearText, monthText, dayText, era] = match
  const displayYear = Number(yearText)
  if (displayYear < 1 || (yearText.length > 4 && yearText.startsWith('0'))) return false
  const year = era ? 1 - displayYear : displayYear
  const month = Number(monthText)
  const day = Number(dayText)
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return monthDays !== undefined && day >= 1 && day <= monthDays
}

export function parseWorkerAssignment(row: unknown): WorkerAssignment | null {
  if (!row || typeof row !== 'object') return null
  const { id, title, area, version, due_on: dueOn } = row as Record<string, unknown>
  if (!nonblank(id) || !nonblank(title)) return null
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null
  if (!TEMPLATE_AREAS.some((candidate) => candidate === area)) return null
  if (!isCalendarDate(dueOn)) return null
  return { id, title, area: area as TemplateArea, version, dueOn }
}
