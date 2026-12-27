import { describe, expect, it } from 'vitest'
import {
  EMPTY_INSPECTION_HISTORY_DRAFT,
  parseInspectionHistorySearch,
  sameInspectionHistoryDraft,
  serializeInspectionHistoryDraft,
} from './inspectionHistoryFilters'

const worker = '44444444-4444-4444-8444-444444444444'
const invalidQuery = { ok: false, reason: 'query' }
const invalidDates = { ok: false, reason: 'date-bounds', message: 'Ingresa fechas válidas.' }
const invertedDates = {
  ok: false, reason: 'date-bounds', message: 'La fecha desde no puede ser posterior a la fecha hasta.',
}

describe('inspection history filters', () => {
  it('parses valid opaque params into draft values and exact half-open Santiago instants', () => {
    expect(parseInspectionHistorySearch(
      `?workerId=${worker}&area=vehicles&fromDate=2026-04-04&toDate=2026-04-04&utm=ignored`,
    )).toEqual({
      ok: true,
      draft: { area: 'vehicles', workerId: worker, from: '2026-04-04', to: '2026-04-04' },
      filter: {
        area: 'vehicles',
        workerId: worker,
        from: '2026-04-04T03:00:00.000Z',
        to: '2026-04-05T04:00:00.000Z',
      },
    })
  })

  it('uses historyDateBounds for the September clock change too', () => {
    expect(parseInspectionHistorySearch('?fromDate=2026-09-06&toDate=2026-09-06')).toEqual({
      ok: true,
      draft: { area: '', workerId: '', from: '2026-09-06', to: '2026-09-06' },
      filter: {
        from: '2026-09-06T04:00:00.000Z',
        to: '2026-09-07T03:00:00.000Z',
      },
    })
  })

  it('treats an empty or unknown-only query as the unfiltered default', () => {
    expect(parseInspectionHistorySearch('')).toEqual({
      ok: true,
      draft: EMPTY_INSPECTION_HISTORY_DRAFT,
      filter: {},
    })
    expect(parseInspectionHistorySearch('?foo=bar&foo=baz')).toEqual({
      ok: true,
      draft: EMPTY_INSPECTION_HISTORY_DRAFT,
      filter: {},
    })
  })

  it.each([
    ['?area=unknown', invalidQuery],
    ['?area=Vehicles', invalidQuery],
    ['?area=', invalidQuery],
    ['?workerId=not-a-uuid', invalidQuery],
    ['?workerId=', invalidQuery],
    [`?workerId=${worker}&workerId=${worker}`, invalidQuery],
    ['?area=vehicles&area=vehicles', invalidQuery],
    ['?fromDate=2026-04-04&fromDate=2026-04-04', invalidQuery],
    ['?toDate=2026-04-04&toDate=2026-04-04', invalidQuery],
    ['?fromDate=2026-02-30', invalidDates],
    ['?fromDate=2026-4-4', invalidDates],
    ['?fromDate=', { ok: false, reason: 'empty-date' }],
    ['?fromDate=2026-09-07&toDate=2026-09-06', invertedDates],
  ])('rejects invalid known query %s', (search, expected) => {
    expect(parseInspectionHistorySearch(search)).toEqual(expected)
  })

  it('serializes a valid draft in canonical order and omits empty fields', () => {
    expect(serializeInspectionHistoryDraft({
      area: 'vehicles', workerId: worker, from: '2026-01-10', to: '2026-01-11',
    })).toEqual({
      ok: true,
      search: `?area=vehicles&workerId=${worker}&fromDate=2026-01-10&toDate=2026-01-11`,
    })
    expect(serializeInspectionHistoryDraft(EMPTY_INSPECTION_HISTORY_DRAFT)).toEqual({ ok: true, search: '' })
    expect(serializeInspectionHistoryDraft({
      ...EMPTY_INSPECTION_HISTORY_DRAFT, from: '2026-01-10',
    })).toEqual({ ok: true, search: '?fromDate=2026-01-10' })
  })

  it.each([
    [{ ...EMPTY_INSPECTION_HISTORY_DRAFT, area: 'unknown' }, { ok: false, reason: 'area' }],
    [{ ...EMPTY_INSPECTION_HISTORY_DRAFT, workerId: 'not-a-uuid' }, { ok: false, reason: 'worker' }],
    [{ ...EMPTY_INSPECTION_HISTORY_DRAFT, from: '2026-02-30' }, invalidDates],
    [{ ...EMPTY_INSPECTION_HISTORY_DRAFT, from: '2026-09-07', to: '2026-09-06' }, invertedDates],
  ])('rejects an invalid draft %o', (draft, expected) => {
    expect(serializeInspectionHistoryDraft(draft)).toEqual(expected)
  })

  it('compares drafts field by field', () => {
    const base = { area: 'vehicles', workerId: worker, from: '2026-01-10', to: '' }
    expect(sameInspectionHistoryDraft(base, { ...base })).toBe(true)
    expect(sameInspectionHistoryDraft(base, { ...base, to: '2026-01-11' })).toBe(false)
    expect(sameInspectionHistoryDraft(base, { ...base, workerId: '' })).toBe(false)
  })
})
