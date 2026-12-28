import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import {
  createVersionedAssignmentsClient,
  type VersionedCreateAssignmentInput,
} from './versionedAssignmentsClient'

const versionId = 'a1111111-1111-4111-8111-111111111111'
const otherVersionId = 'a2222222-2222-4222-8222-222222222222'
const templateId = 'b1111111-1111-4111-8111-111111111111'
const otherTemplateId = 'b2222222-2222-4222-8222-222222222222'
const workerId = '44444444-4444-4444-8444-444444444444'
const otherWorkerId = '55555555-5555-4555-8555-555555555555'
const assignmentId = '9b2f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const otherAssignmentId = 'abababab-abab-4bab-8bab-abababababab'
const creationKey = '33333333-3333-4333-8333-333333333333'
const publishedAt = '2026-12-09T10:00:00.123456+00:00'

const publishedRow = {
  id: versionId,
  template_id: templateId,
  version: 2,
  title: 'Montacargas',
  area: 'vehicles',
  published_at: publishedAt,
  answer_schema: 2,
}

const expectedPublished = {
  id: versionId,
  templateId,
  version: 2,
  title: 'Montacargas',
  area: 'vehicles',
  publishedAt,
  answerSchema: 2,
}

const input: VersionedCreateAssignmentInput = {
  versionId,
  workerId,
  dueOn: '2026-12-12',
  creationKey,
}

function setup(body: unknown, status = 200, fails = false) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    if (fails) throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  const sdk = createClient('https://assignments.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createVersionedAssignmentsClient(sdk) }
}

const failureLanes = [
  ['42501', 'unauthorized'],
  ['P0002', 'missing'],
  ['40001', 'missing'],
  ['22023', 'invalid'],
  ['55000', 'unsupported'],
  ['PGRST202', 'unsupported'],
  ['42883', 'unsupported'],
  ['XX000', 'unavailable'],
] as const

describe('versioned assignments published catalog client', () => {
  it('reads only published v2 metadata from the admin RPC and normalizes UUIDs', async () => {
    const { client, fetch } = setup([
      {
        ...publishedRow,
        id: versionId.toUpperCase(),
        template_id: templateId.toUpperCase(),
      },
      {
        id: otherVersionId,
        template_id: otherTemplateId,
        version: 1,
        title: 'Extintores',
        area: 'premises',
        published_at: '2026-12-08T09:00:00Z',
        answer_schema: 2,
      },
    ])

    await expect(client.listPublished()).resolves.toEqual({
      ok: true,
      data: [
        expectedPublished,
        {
          id: otherVersionId,
          templateId: otherTemplateId,
          version: 1,
          title: 'Extintores',
          area: 'premises',
          publishedAt: '2026-12-08T09:00:00Z',
          answerSchema: 2,
        },
      ],
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_assignment_v2_published')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe(
      'application/vnd.pgrst.object+json',
    )
    expect(JSON.parse(String(request?.body))).toEqual({})
  })

  it('refuses v1, draft and malformed published rows without retrying', async () => {
    const cases: Array<[string, unknown]> = [
      ['v1 row', [{ ...publishedRow, answer_schema: 1 }]],
      ['draft row without published_at', [{ ...publishedRow, published_at: null }]],
      ['draft row with draft revision', [{ ...publishedRow, draft_revision: templateId }]],
      ['missing template id', [{ ...publishedRow, template_id: null }]],
      ['malformed id', [{ ...publishedRow, id: 'not-a-uuid' }]],
      ['malformed template id', [{ ...publishedRow, template_id: 'template-1' }]],
      ['blank title', [{ ...publishedRow, title: '   ' }]],
      ['unknown area', [{ ...publishedRow, area: 'office' }]],
      ['non-integer version', [{ ...publishedRow, version: 1.5 }]],
      ['zero version', [{ ...publishedRow, version: 0 }]],
      ['string version', [{ ...publishedRow, version: '2' }]],
      ['string answer schema', [{ ...publishedRow, answer_schema: '2' }]],
      ['date-only published instant', [{ ...publishedRow, published_at: '2026-12-09' }]],
      ['nested array row', [[publishedRow]]],
      ['object response', publishedRow],
      ['null response', null],
      ['string response', 'not-an-array'],
    ]

    for (const [name, body] of cases) {
      const { client, fetch } = setup(body)
      await expect(client.listPublished(), name).resolves.toEqual({
        ok: false,
        reason: 'unavailable',
      })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('maps list failure lanes and transport losses without retrying', async () => {
    for (const [code, reason] of failureLanes) {
      const failed = setup({ code, message: 'failed' }, 400)
      await expect(failed.client.listPublished(), code).resolves.toEqual({
        ok: false,
        reason,
      })
      expect(failed.fetch, code).toHaveBeenCalledTimes(1)
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.listPublished()).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned assignments worker list client', () => {
  it('reads workers from the legacy list RPC with strict nullable emails', async () => {
    const { client, fetch } = setup([
      { id: workerId.toUpperCase(), email: 'ana@example.test' },
      { id: otherWorkerId, email: null },
    ])

    await expect(client.listWorkers()).resolves.toEqual({
      ok: true,
      data: [
        { id: workerId, email: 'ana@example.test' },
        { id: otherWorkerId, email: null },
      ],
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_assignment_workers')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({})
  })

  it('refuses malformed worker rows and non-array responses without retrying', async () => {
    const cases: Array<[string, unknown]> = [
      ['non-uuid worker id', [{ id: 'worker-1', email: null }]],
      ['missing worker id', [{ email: 'ana@example.test' }]],
      ['blank email', [{ id: workerId, email: '   ' }]],
      ['numeric email', [{ id: workerId, email: 42 }]],
      ['missing email key', [{ id: workerId }]],
      ['nested array row', [[{ id: workerId, email: null }]]],
      ['object response', { id: workerId, email: null }],
      ['null response', null],
    ]

    for (const [name, body] of cases) {
      const { client, fetch } = setup(body)
      await expect(client.listWorkers(), name).resolves.toEqual({
        ok: false,
        reason: 'unavailable',
      })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('maps list failure lanes and transport losses without retrying', async () => {
    for (const [code, reason] of failureLanes) {
      const failed = setup({ code, message: 'failed' }, 400)
      await expect(failed.client.listWorkers(), code).resolves.toEqual({
        ok: false,
        reason,
      })
      expect(failed.fetch, code).toHaveBeenCalledTimes(1)
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.listWorkers()).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned assignments create client', () => {
  it('creates with exact RPC arguments and returns the confirmed assignment id', async () => {
    const { client, fetch } = setup(assignmentId)
    await expect(client.create(input)).resolves.toEqual({
      ok: true,
      data: { id: assignmentId },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_assignment_v2_create')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe(
      'application/vnd.pgrst.object+json',
    )
    expect(JSON.parse(String(request?.body))).toEqual({
      p_version_id: versionId,
      p_worker_id: workerId,
      p_due_on: '2026-12-12',
      p_creation_key: creationKey,
    })
  })

  it('accepts a finite leap-day calendar date without converting it', async () => {
    const { client, fetch } = setup(assignmentId)
    await expect(client.create({ ...input, dueOn: '2028-02-29' })).resolves.toEqual({
      ok: true,
      data: { id: assignmentId },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      p_version_id: versionId,
      p_worker_id: workerId,
      p_due_on: '2028-02-29',
      p_creation_key: creationKey,
    })
  })

  it('rejects malformed identifiers, creation keys or dates before any write', async () => {
    const missingKey = {
      versionId,
      workerId,
      dueOn: input.dueOn,
    } as unknown as VersionedCreateAssignmentInput
    const cases: Array<[string, VersionedCreateAssignmentInput]> = [
      ['invalid version id', { ...input, versionId: 'version-1' }],
      ['invalid worker id', { ...input, workerId: 'worker-1' }],
      ['invalid creation key', { ...input, creationKey: 'creation-1' }],
      ['empty creation key', { ...input, creationKey: '' }],
      ['missing creation key', missingKey],
      ['empty date', { ...input, dueOn: '' }],
      ['unpadded date', { ...input, dueOn: '2026-2-03' }],
      ['impossible February day', { ...input, dueOn: '2026-02-30' }],
      ['non-leap February day', { ...input, dueOn: '2027-02-29' }],
      ['slash date', { ...input, dueOn: '12/12/2026' }],
      ['instant instead of date', { ...input, dueOn: '2026-12-12T00:00:00Z' }],
      ['year zero', { ...input, dueOn: '0000-01-01' }],
      ['positive infinity date', { ...input, dueOn: 'infinity' }],
      ['negative infinity date', { ...input, dueOn: '-infinity' }],
      ['impossible December day', { ...input, dueOn: '9999-12-32' }],
    ]

    for (const [name, candidate] of cases) {
      const { client, fetch } = setup(assignmentId)
      await expect(client.create(candidate), name).resolves.toEqual({
        ok: false,
        reason: 'invalid',
      })
      expect(fetch, name).not.toHaveBeenCalled()
    }
  })

  it('maps every write failure lane truthfully without retrying or using legacy create', async () => {
    for (const [code, reason] of failureLanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.create(input), code).resolves.toEqual({
        ok: false,
        reason,
      })
      expect(fetch, code).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, code).toBe(
        '/rest/v1/rpc/checklist_assignment_v2_create',
      )
    }
  })

  it('refuses a legacy v1 version through the v2 RPC without falling back', async () => {
    const { client, fetch } = setup({
      code: '55000',
      message: 'Legacy checklist versions must use the legacy assignment API.',
    }, 400)
    await expect(client.create(input)).resolves.toEqual({
      ok: false,
      reason: 'unsupported',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe(
      '/rest/v1/rpc/checklist_assignment_v2_create',
    )
  })

  it('leaves an unconfirmed or malformed write response uncertain without retrying', async () => {
    const cases: Array<[string, { body: unknown; status?: number; fails?: boolean }]> = [
      ['transport failure', { body: null, fails: true }],
      ['null response', { body: null }],
      ['blank id', { body: '   ' }],
      ['non-uuid id', { body: 'assignment-1' }],
      ['numeric id', { body: 42 }],
      ['object response', { body: { id: assignmentId } }],
    ]

    for (const [name, options] of cases) {
      const { client, fetch } = setup(options.body, options.status, options.fails)
      await expect(client.create(input), name).resolves.toEqual({
        ok: false,
        reason: 'unavailable',
      })
      expect(fetch, name).toHaveBeenCalledTimes(1)
      expect(new URL(String(fetch.mock.calls[0][0])).pathname, name).toBe(
        '/rest/v1/rpc/checklist_assignment_v2_create',
      )
    }
  })

  it('returns a different server-issued assignment id verbatim', async () => {
    const { client } = setup(otherAssignmentId)
    await expect(client.create(input)).resolves.toEqual({
      ok: true,
      data: { id: otherAssignmentId },
    })
  })
})
