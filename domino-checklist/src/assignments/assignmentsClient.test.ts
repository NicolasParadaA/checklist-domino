import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createAssignmentsClient, type CreateAssignmentInput } from './assignmentsClient'

const versionId = 'a1111111-1111-4111-8111-111111111111'
const otherVersionId = 'a2222222-2222-4222-8222-222222222222'
const workerId = '44444444-4444-4444-8444-444444444444'
const assignmentId = '9b2f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

const publishedRow = { id: versionId, title: 'Montacargas', area: 'vehicles', version: 2 }

const input: CreateAssignmentInput = { versionId, workerId, dueOn: '2026-12-12' }

function setup(body: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  }))
  const sdk = createClient('https://assignments.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createAssignmentsClient(sdk) }
}

describe('assignments Data API client', () => {
  it('reads only published versions ordered by title and version', async () => {
    const { client, fetch } = setup([
      { id: otherVersionId, title: 'Extintores', area: 'premises', version: 1 },
      publishedRow,
    ])
    await expect(client.listPublished()).resolves.toEqual({ ok: true, data: [
      { id: otherVersionId, title: 'Extintores', area: 'premises', version: 1 },
      { id: versionId, title: 'Montacargas', area: 'vehicles', version: 2 },
    ] })
    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe('/rest/v1/checklist_template_versions')
    expect(url.searchParams.get('select')).toBe('id,title,area,version')
    expect(url.searchParams.get('published_at')).toBe('not.is.null')
    expect(url.searchParams.get('order')).toBe('title.asc,version.asc')
  })

  it('refuses a published version row it cannot interpret', async () => {
    const { client, fetch } = setup([{ ...publishedRow, area: 'office' }])
    await expect(client.listPublished()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('lists workers through the parameterless RPC with a null email', async () => {
    const { client, fetch } = setup([
      { id: workerId, email: 'worker-a@example.test' },
      { id: '55555555-5555-4555-8555-555555555555', email: null },
    ])
    await expect(client.listWorkers()).resolves.toEqual({ ok: true, data: [
      { id: workerId, email: 'worker-a@example.test' },
      { id: '55555555-5555-4555-8555-555555555555', email: null },
    ] })
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_assignment_workers')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({})
    expect(new URL(String(url)).search).toBe('')
  })

  it('refuses a worker row without an identity', async () => {
    const { client, fetch } = setup([{ email: 'worker-a@example.test' }])
    await expect(client.listWorkers()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('creates one assignment with exactly the named RPC arguments', async () => {
    const { client, fetch } = setup(assignmentId)
    await expect(client.create(input)).resolves.toEqual({ ok: true, data: { id: assignmentId } })
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_assignment_create')
    expect(request?.method).toBe('POST')
    const headers = new Headers(request?.headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    // The RPC returns a scalar uuid, so the request must not ask for a single object.
    expect(headers.get('Accept')).not.toBe('application/vnd.pgrst.object+json')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_version_id: versionId, p_worker_id: workerId, p_due_on: '2026-12-12',
    })
  })

  it('reports a denied write without backend details or retrying', async () => {
    const { client, fetch } = setup({ code: '42501', message: 'Only administrators can assign checklists.' }, 403)
    await expect(client.create(input)).resolves.toEqual({ ok: false, reason: 'unauthorized' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports a denied worker listing as unauthorized', async () => {
    const { client, fetch } = setup({ code: '42501', message: 'Only administrators can list workers.' }, 403)
    await expect(client.listWorkers()).resolves.toEqual({ ok: false, reason: 'unauthorized' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports an unpublished version or unknown worker as stale', async () => {
    const { client, fetch } = setup({ code: 'P0002', message: 'Worker not found.' }, 404)
    await expect(client.create(input)).resolves.toEqual({ ok: false, reason: 'stale' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports a due date the database rejects as invalid', async () => {
    const { client } = setup({ code: '22023', message: 'A calendar due date is required.' }, 400)
    await expect(client.create({ ...input, dueOn: 'not-a-date' })).resolves.toEqual({ ok: false, reason: 'invalid' })
  })

  it('leaves the write uncertain when the transport fails', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError('Failed to fetch')
    })
    const sdk = createClient('https://assignments.example.test', 'fake-key', {
      global: { fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    await expect(createAssignmentsClient(sdk).create(input)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('does not confirm a write whose identifier is missing', async () => {
    const { client, fetch } = setup(null)
    await expect(client.create(input)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

const assignedRow = {
  id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, due_on: '2026-12-12',
}

describe('assignments worker inbox client', () => {
  it('reads the signed-in worker rows with an exact shape and order', async () => {
    const { client, fetch } = setup([
      assignedRow,
      { id: 'b7c8d9e0-1111-4222-8333-444455556666', title: 'Bodega', area: 'premises', version: 3, due_on: '2028-02-29' },
    ])
    await expect(client.listMine()).resolves.toEqual({ ok: true, data: [
      { id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-12-12' },
      { id: 'b7c8d9e0-1111-4222-8333-444455556666', title: 'Bodega', area: 'premises', version: 3, dueOn: '2028-02-29' },
    ] })
    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe('/rest/v1/checklist_assignments')
    expect(url.searchParams.get('select')).toBe('id,title,area,version,due_on')
    expect(url.searchParams.get('order')).toBe('due_on.asc,id.asc')
    // Row level security scopes this read: the browser sends no worker id and no filter.
    expect([...url.searchParams.keys()].sort()).toEqual(['order', 'select'])
  })

  it('refuses a due date that is not an ISO calendar date', async () => {
    for (const due_on of [
      '2026-2-03', '2026-02-30', '2027-02-29', '12/12/2026', '2026-12-12T00:00:00Z',
      '0000-01-01', '02026-12-31', '0002-02-29 BC',
    ]) {
      const { client, fetch } = setup([{ ...assignedRow, due_on }])
      await expect(client.listMine()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })

  it('refuses a row whose area or version falls outside the contract', async () => {
    for (const row of [{ ...assignedRow, area: 'office' }, { ...assignedRow, version: 0 }, { title: 'Bodega' }]) {
      const { client } = setup([row])
      await expect(client.listMine()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    }
  })

  it('reports a denied read as unauthorized', async () => {
    const { client, fetch } = setup({ code: '42501', message: 'permission denied for table checklist_assignments' }, 403)
    await expect(client.listMine()).resolves.toEqual({ ok: false, reason: 'unauthorized' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
