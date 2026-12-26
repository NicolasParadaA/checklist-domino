import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { parseWorkerAssignment } from '../../../shared/kernel/workerAssignment'
import { createInspectionsClient } from './inspectionsClient'

const assignmentId = '9b2f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const otherAssignmentId = 'b7c8d9e0-1111-4222-8333-444455556666'
const templateVersionId = 'c1111111-1111-4111-8111-111111111111'
const attemptId = 'd2222222-2222-4222-8222-222222222222'
const submittedAt = '2026-12-12T10:11:12.123456+00:00'

const pendingRow = {
  id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, due_on: '2026-12-12',
}

const openedRow = {
  ...pendingRow,
  template_version_id: templateVersionId,
  items: ['  Extintor  ', 'Señalización', 'Botiquín'],
  attempt_id: null,
  submitted_at: null,
}

type Reply = { readonly body: unknown; readonly status?: number; readonly count?: number; readonly fails?: boolean }

function setup(replies: readonly Reply[]) {
  let call = 0
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const reply = replies[Math.min(call, replies.length - 1)]
    call += 1
    if (reply.fails) throw new TypeError('Failed to fetch')
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (reply.count !== undefined) headers['Content-Range'] = `0-0/${reply.count}`
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers })
  })
  const sdk = createClient('https://inspections.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createInspectionsClient(sdk) }
}

function rowId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
}

function pendingRows(count: number, offset = 0) {
  return Array.from({ length: count }, (_, index) => ({ ...pendingRow, id: rowId(index + offset) }))
}

describe('inspections pending inbox client', () => {
  it('reads one exact-count page in stable due_on, id order', async () => {
    const { client, fetch } = setup([{ body: [pendingRow], count: 1 }])
    await expect(client.listPending()).resolves.toEqual({ ok: true, data: [
      { id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-12-12' },
    ] })
    const [url, request] = fetch.mock.calls[0]
    const parsed = new URL(String(url))
    expect(parsed.pathname).toBe('/rest/v1/rpc/checklist_inspection_pending')
    expect(parsed.searchParams.get('order')).toBe('due_on.asc,id.asc')
    expect(parsed.searchParams.get('offset')).toBe('0')
    expect(parsed.searchParams.get('limit')).toBe('100')
    expect(new Headers(request?.headers).get('Prefer')).toBe('count=exact')
    expect(JSON.parse(String(request?.body))).toEqual({})
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reads every page the exact count promises, keeping extended dates intact', async () => {
    const firstPage = pendingRows(100)
    const lastPage = [{ ...pendingRow, id: rowId(100), due_on: '10000-02-29' }]
    const { client, fetch } = setup([{ body: firstPage, count: 101 }, { body: lastPage, count: 101 }])
    const result = await client.listPending()
    expect(result.ok).toBe(true)
    expect(result.ok && result.data).toHaveLength(101)
    expect(result.ok && result.data[0].id).toBe(rowId(0))
    expect(result.ok && result.data[100].dueOn).toBe('10000-02-29')
    expect(fetch).toHaveBeenCalledTimes(2)
    const offsets = fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('offset'))
    expect(offsets).toEqual(['0', '100'])
  })

  it('fails when the server returns fewer rows than its exact count', async () => {
    const { client, fetch } = setup([{ body: pendingRows(2), count: 3 }])
    await expect(client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('fails when the response carries no exact count', async () => {
    const { client, fetch } = setup([{ body: pendingRows(1) }])
    await expect(client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('fails when the count changes while paging', async () => {
    const { client, fetch } = setup([{ body: pendingRows(100), count: 101 }, { body: pendingRows(1, 100), count: 100 }])
    await expect(client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('fails when a later page repeats a row already read', async () => {
    const firstPage = pendingRows(100)
    const { client, fetch } = setup([{ body: firstPage, count: 101 }, { body: [firstPage[0]], count: 101 }])
    await expect(client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('fails when the server ignores the requested page cap', async () => {
    const { client, fetch } = setup([{ body: pendingRows(101), count: 101 }])
    await expect(client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('refuses a pending row outside the contract', async () => {
    for (const row of [
      { ...pendingRow, area: 'office' }, { ...pendingRow, version: 0 },
      { ...pendingRow, due_on: '2026-02-30' }, { title: 'Montacargas' },
    ]) {
      const { client } = setup([{ body: [row], count: 1 }])
      await expect(client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    }
  })

  it('reports a denied read as unauthorized and a lost response as unconfirmed', async () => {
    const denied = setup([{ body: { code: '42501', message: 'Only workers' }, status: 403 }])
    await expect(denied.client.listPending()).resolves.toEqual({ ok: false, reason: 'unauthorized' })
    expect(denied.fetch).toHaveBeenCalledTimes(1)
    const lost = setup([{ body: null, fails: true }])
    await expect(lost.client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('inspection open client', () => {
  it('opens the exact pinned version with ordered item text and no attempt yet', async () => {
    const { client, fetch } = setup([{ body: openedRow }])
    await expect(client.open(assignmentId)).resolves.toEqual({ ok: true, data: {
      id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-12-12',
      templateVersionId, items: ['  Extintor  ', 'Señalización', 'Botiquín'],
      attemptId: null, submittedAt: null,
    } })
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_open')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({ p_assignment_id: assignmentId })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps the sent attempt metadata when the assignment already has one', async () => {
    const { client } = setup([{ body: { ...openedRow, attempt_id: attemptId, submitted_at: submittedAt } }])
    await expect(client.open(assignmentId)).resolves.toMatchObject({
      ok: true, data: { attemptId, submittedAt },
    })
  })

  it('refuses a document for a different assignment than the one requested', async () => {
    const { client, fetch } = setup([{ body: { ...openedRow, id: otherAssignmentId } }])
    await expect(client.open(assignmentId)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('refuses incomplete or malformed documents and attempt metadata', async () => {
    for (const body of [
      { ...openedRow, items: 'Extintor' },
      { ...openedRow, items: ['Extintor', 4] },
      { ...openedRow, items: ['Extintor', '   '] },
      { ...openedRow, template_version_id: null },
      { ...openedRow, area: 'office' },
      { ...openedRow, attempt_id: attemptId },
      { ...openedRow, submitted_at: submittedAt },
      { ...openedRow, attempt_id: 'not-a-uuid', submitted_at: submittedAt },
      { ...openedRow, attempt_id: attemptId, submitted_at: '2026-12-12' },
      null,
    ]) {
      const { client } = setup([{ body }])
      await expect(client.open(assignmentId)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    }
  })

  it('maps backend denials without retrying', async () => {
    for (const [code, reason] of [['42501', 'unauthorized'], ['P0002', 'stale'], ['22023', 'invalid']] as const) {
      const { client, fetch } = setup([{ body: { code, message: 'denied' }, status: 400 }])
      await expect(client.open(assignmentId)).resolves.toEqual({ ok: false, reason })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
    const lost = setup([{ body: null, fails: true }])
    await expect(lost.client.open(assignmentId)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('inspection submit client', () => {
  const answers = [
    { result: 'conforme', observation: null },
    { result: 'no_conforme', observation: '  Guarda dañada  ' },
  ] as const

  it('sends one positional answer per item and returns the stored identity', async () => {
    const { client, fetch } = setup([{ body: attemptId }])
    await expect(client.submit({ assignmentId, answers })).resolves.toEqual({ ok: true, data: { id: attemptId } })
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_submit')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_assignment_id: assignmentId,
      p_answers: [
        { result: 'conforme', observation: null },
        { result: 'no_conforme', observation: '  Guarda dañada  ' },
      ],
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports an already sent checklist as already-submitted', async () => {
    const { client, fetch } = setup([{ body: { code: '23505', message: 'This checklist was already sent.' }, status: 409 }])
    await expect(client.submit({ assignmentId, answers })).resolves.toEqual({ ok: false, reason: 'already-submitted' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('maps the remaining backend failures without retrying', async () => {
    for (const [code, reason] of [['42501', 'unauthorized'], ['P0002', 'stale'], ['22023', 'invalid']] as const) {
      const { client, fetch } = setup([{ body: { code, message: 'denied' }, status: 400 }])
      await expect(client.submit({ assignmentId, answers })).resolves.toEqual({ ok: false, reason })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })

  it('leaves an ambiguous send unconfirmed', async () => {
    for (const reply of [{ body: null }, { body: 'not-a-uuid' }, { body: null, fails: true }] as const) {
      const { client, fetch } = setup([reply])
      await expect(client.submit({ assignmentId, answers })).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })
})

describe('assignments worker row parser', () => {
  it('still interprets a pending row exactly as the inbox did', () => {
    expect(parseWorkerAssignment(pendingRow)).toEqual({
      id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-12-12',
    })
    expect(parseWorkerAssignment({ ...pendingRow, due_on: '0001-12-31 BC' })).toMatchObject({ dueOn: '0001-12-31 BC' })
    expect(parseWorkerAssignment({ ...pendingRow, due_on: '2026-02-30' })).toBeNull()
  })
})
