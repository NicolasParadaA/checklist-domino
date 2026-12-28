import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createVersionedInspectionHistoryClient } from './versionedInspectionHistoryClient'

const workerId = '44444444-4444-4444-8444-444444444444'
const assignmentId = '99999999-9999-4999-8999-999999999999'
const otherAssignmentId = '99999999-9999-4999-8999-999999999998'
const v1AttemptId = '11111111-1111-4111-8111-111111111111'
const v2AttemptId = '22222222-2222-4222-8222-222222222222'
const v1VersionId = '33333333-3333-4333-8333-333333333333'
const v2VersionId = '44444444-4444-4444-8444-444444444445'
const submittedAt = '2026-12-10T10:00:00.123456+00:00'
const question1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const question2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const option1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const option2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const v1Metadata = {
  worker_id: workerId,
  assignment_id: assignmentId,
  attempt_id: v1AttemptId,
  attempt_no: 1,
  template_version_id: v1VersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  status: 'submitted',
  submitted_at: submittedAt,
}

const v1Row = {
  ...v1Metadata,
  items: ['Baliza', 'Cinturón'],
  answers: [
    { result: 'conforme', observation: null },
    { result: 'no_conforme', observation: 'Hebilla vencida' },
  ],
  answer_schema: 1,
  audit_result: null,
}

const v2Metadata = {
  ...v1Metadata,
  assignment_id: otherAssignmentId,
  attempt_id: v2AttemptId,
  template_version_id: v2VersionId,
}

const storedAnswers = [
  {
    question_id: question1.toUpperCase(),
    option_id: option1.toUpperCase(),
    prompt: '  ¿Extintor vigente?  ',
    label: '  Conforme  ',
    outcome: 'favorable',
    credit: 'full',
    weight: 10,
    observation: null,
  },
  {
    question_id: question2,
    option_id: option2,
    prompt: 'Señalización',
    label: 'No aplica',
    outcome: 'not_applicable',
    credit: 'excluded',
    weight: 5,
    observation: '  Sin salida  ',
  },
]

const parsedAnswers = [
  {
    ...storedAnswers[0],
    question_id: question1,
    option_id: option1,
  },
  storedAnswers[1],
]

const storedAudit = {
  earned_points: 10,
  max_points: 15,
  passing_percent: 75,
  percentage: 66.66666666666667,
  verdict: 'failed',
}

const v2Row = {
  ...v2Metadata,
  items: storedAnswers.map((answer) => answer.prompt),
  answers: storedAnswers,
  answer_schema: 2,
  audit_result: storedAudit,
}

const parsedV1 = {
  workerId,
  assignmentId,
  attemptId: v1AttemptId,
  attemptNo: 1,
  templateVersionId: v1VersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  items: ['Baliza', 'Cinturón'],
  answers: [
    { result: 'conforme', observation: null },
    { result: 'no_conforme', observation: 'Hebilla vencida' },
  ],
  status: 'submitted',
  submittedAt,
  answerSchema: 1,
  auditResult: null,
}

const parsedV2 = {
  workerId,
  assignmentId: otherAssignmentId,
  attemptId: v2AttemptId,
  attemptNo: 1,
  templateVersionId: v2VersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  items: ['  ¿Extintor vigente?  ', 'Señalización'],
  answers: parsedAnswers,
  status: 'submitted',
  submittedAt,
  answerSchema: 2,
  auditResult: storedAudit,
}

const unavailable = {
  ok: false,
  reason: 'unavailable',
  message: 'No se pudo cargar el historial. Inténtalo de nuevo.',
}
const denied = {
  ok: false,
  reason: 'unauthorized',
  message: 'No tienes permiso para consultar este historial.',
}
const unsupported = {
  ok: false,
  reason: 'unsupported',
  message: 'El historial versionado no está disponible en este servidor.',
}

type Reply = {
  readonly body: unknown
  readonly status?: number
  readonly count?: number
  readonly contentRange?: string
  readonly fails?: boolean
}

function setup(replies: readonly Reply[]) {
  let call = 0
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const reply = replies[Math.min(call, replies.length - 1)]
    call += 1
    if (reply.fails) throw new TypeError('private transport detail')
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (reply.contentRange !== undefined) headers['Content-Range'] = reply.contentRange
    else if (reply.count !== undefined) headers['Content-Range'] = `0-0/${reply.count}`
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers })
  })
  const sdk = createClient('https://history.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createVersionedInspectionHistoryClient(sdk) }
}

function rowId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
}

function v2Rows(count: number, offset = 0) {
  return Array.from({ length: count }, (_, index) => ({
    ...v2Row,
    attempt_id: rowId(index + offset),
  }))
}

describe('versioned inspection history list', () => {
  it('parses both answer schemas, forwards exact filters and keeps the stable descending order', async () => {
    const { client, fetch } = setup([{ body: [v2Row, v1Row], count: 2 }])
    await expect(client.list({
      area: 'vehicles',
      from: '2026-12-10T09:00:00-01:00',
      to: '2026-12-10T12:00:00Z',
      workerId,
    })).resolves.toEqual({ ok: true, data: [parsedV2, parsedV1] })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    const parsed = new URL(String(url))
    expect(parsed.pathname).toBe('/rest/v1/rpc/checklist_inspection_history_v2')
    expect(parsed.searchParams.get('order')).toBe('submitted_at.desc,attempt_id.desc')
    expect(parsed.searchParams.get('offset')).toBe('0')
    expect(parsed.searchParams.get('limit')).toBe('1000')
    expect(new Headers(request?.headers).get('Prefer')).toContain('count=exact')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_area: 'vehicles',
      p_from: '2026-12-10T09:00:00-01:00',
      p_to: '2026-12-10T12:00:00Z',
      p_worker_id: workerId,
    })
  })

  it('accepts a v2 snapshot with a disabled null audit and sends nulls for omitted filters', async () => {
    const disabled = { ...v2Row, audit_result: null }
    const { client, fetch } = setup([{ body: [disabled], count: 1 }])
    await expect(client.list()).resolves.toEqual({
      ok: true,
      data: [{ ...parsedV2, auditResult: null }],
    })
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      p_area: null,
      p_from: null,
      p_to: null,
      p_worker_id: null,
    })
  })

  it('keeps an authorized empty result', async () => {
    const { client, fetch } = setup([{ body: [], count: 0 }])
    await expect(client.list()).resolves.toEqual({ ok: true, data: [] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reads every page promised by the exact count across both lanes in stable order', async () => {
    const firstPage = v2Rows(1000)
    const lastRow = { ...v1Row, attempt_id: rowId(1000) }
    const { client, fetch } = setup([
      { body: firstPage, count: 1001, contentRange: '0-999/1001' },
      { body: [lastRow], count: 1001, contentRange: '1000-1000/1001' },
    ])
    const result = await client.list()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(1001)
    expect(result.data[1000]).toMatchObject({
      attemptId: rowId(1000),
      answerSchema: 1,
      auditResult: null,
    })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('offset')))
      .toEqual(['0', '1000'])
    for (const [, request] of fetch.mock.calls) {
      expect(request?.body).toBe(fetch.mock.calls[0][1]?.body)
    }
  })

  it('fails closed when a short page is followed by a failure', async () => {
    const { client, fetch } = setup([
      { body: [v1Row], count: 2 },
      { body: { code: 'XX000', message: 'private backend detail' }, status: 500 },
    ])
    await expect(client.list()).resolves.toEqual(unavailable)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(new URL(String(fetch.mock.calls[1][0])).searchParams.get('offset')).toBe('1')
  })

  it('rejects missing, moving, negative or non-integer counts and oversized or short pages', async () => {
    const cases: Array<[string, readonly Reply[]]> = [
      ['missing count', [{ body: [v1Row] }]],
      ['moving count', [
        { body: v2Rows(1000), count: 1001, contentRange: '0-999/1001' },
        { body: [v2Row], count: 1000, contentRange: '1000-1000/1000' },
      ]],
      ['short second page', [
        { body: [v1Row], count: 2, contentRange: '0-0/2' },
        { body: [], count: 2, contentRange: '*/2' },
      ]],
      ['empty page before count', [{ body: [], count: 1, contentRange: '*/1' }]],
      ['negative count', [{ body: [], count: -1 }]],
      ['non-array body', [{ body: {}, count: 1 }]],
      ['oversized page', [
        { body: v2Rows(1001), count: 1001, contentRange: '0-1000/1001' },
      ]],
      ['unsafe count', [{ body: [v1Row], contentRange: '0-0/9007199254740992' }]],
      ['duplicate within a page', [{ body: [v1Row, { ...v2Row, attempt_id: v1AttemptId }], count: 2 }]],
      ['duplicate on a later page', [
        { body: v2Rows(1000), count: 1001, contentRange: '0-999/1001' },
        { body: [{ ...v2Row, attempt_id: v2Rows(1)[0].attempt_id }], count: 1001 },
      ]],
    ]
    for (const [name, replies] of cases) {
      const { client } = setup(replies)
      await expect(client.list(), name).resolves.toEqual(unavailable)
    }
  })

  it('rejects unknown answer schemas, missing audit and malformed v1 snapshots', async () => {
    const cases: Array<[string, unknown]> = [
      ['missing schema', { ...v1Row, answer_schema: undefined }],
      ['schema zero', { ...v1Row, answer_schema: 0 }],
      ['schema three', { ...v1Row, answer_schema: 3 }],
      ['schema string', { ...v1Row, answer_schema: '1' }],
      ['schema null', { ...v1Row, answer_schema: null }],
      ['v1 audit object', { ...v1Row, audit_result: storedAudit }],
      ['v1 missing audit', (() => {
        const row = { ...v1Row } as Record<string, unknown>
        delete row.audit_result
        return row
      })()],
      ['v1 with v2 answers', { ...v1Row, answers: storedAnswers }],
      ['v1 invalid attempt id', { ...v1Row, attempt_id: 'not-an-id' }],
      ['v1 invalid worker id', { ...v1Row, worker_id: 'not-an-id' }],
      ['v1 invalid assignment id', { ...v1Row, assignment_id: 'not-an-id' }],
      ['v1 invalid version id', { ...v1Row, template_version_id: 'not-an-id' }],
      ['attempt number zero', { ...v1Row, attempt_no: 0 }],
      ['attempt number fraction', { ...v1Row, attempt_no: 1.5 }],
      ['version zero', { ...v1Row, version: 0 }],
      ['blank title', { ...v1Row, title: '   ' }],
      ['unknown area', { ...v1Row, area: 'office' }],
      ['status pending', { ...v1Row, status: 'pending' }],
      ['invalid instant', { ...v1Row, submitted_at: '2026-12-10' }],
      ['items not array', { ...v1Row, items: 'Baliza' }],
      ['blank item', { ...v1Row, items: ['Baliza', '   '] }],
      ['answers not array', { ...v1Row, answers: {} }],
      ['wrong answer count', { ...v1Row, answers: [v1Row.answers[0]] }],
      ['unknown result', { ...v1Row, answers: [{ result: 'invented', observation: null }, v1Row.answers[1]] }],
      ['observation number', { ...v1Row, answers: [{ result: 'conforme', observation: 4 }, v1Row.answers[1]] }],
      ['extra row key', { ...v1Row, extra: true }],
      ['non-object row', null],
    ]
    for (const [name, row] of cases) {
      const { client } = setup([{ body: [row], count: 1 }])
      await expect(client.list(), name).resolves.toEqual(unavailable)
    }
  })

  it('rejects malformed v2 stored snapshots, mismatched ordered prompts and malformed audits', async () => {
    const cases: Array<[string, unknown]> = [
      ['v2 missing schema', { ...v2Row, answer_schema: undefined }],
      ['v2 schema string', { ...v2Row, answer_schema: '2' }],
      ['v2 with v1 answers', { ...v2Row, answers: v1Row.answers }],
      ['v2 nullable answers', { ...v2Row, answers: null }],
      ['v2 items not array', { ...v2Row, items: '  ¿Extintor vigente?  ' }],
      ['v2 reordered items', { ...v2Row, items: [...v2Row.items].reverse() }],
      ['v2 short items', { ...v2Row, items: [v2Row.items[0]] }],
      ['v2 changed prompt item', { ...v2Row, items: [v2Row.items[0], 'Otra pregunta'] }],
      ['v2 malformed stored answer', { ...v2Row, answers: [storedAnswers[0], { ...storedAnswers[1], weight: -1 }] }],
      ['v2 input-shaped answer', { ...v2Row, answers: [
        { question_id: question1, option_id: option1, observation: null }, storedAnswers[1],
      ] }],
      ['v2 duplicate question', { ...v2Row, answers: [storedAnswers[0], { ...storedAnswers[1], question_id: question1 }] }],
      ['v2 missing audit', (() => {
        const row = { ...v2Row } as Record<string, unknown>
        delete row.audit_result
        return row
      })()],
      ['v2 malformed audit', { ...v2Row, audit_result: { ...storedAudit, percentage: null } }],
      ['v2 audit extra key', { ...v2Row, audit_result: { ...storedAudit, extra: true } }],
      ['v2 audit scalar', { ...v2Row, audit_result: 'null' }],
      ['v2 extra row key', { ...v2Row, extra: true }],
    ]
    for (const [name, row] of cases) {
      const { client } = setup([{ body: [row], count: 1 }])
      await expect(client.list(), name).resolves.toEqual(unavailable)
    }
  })

  it('tags authorization, unsupported and transport failures without fallback or raw details', async () => {
    const deniedSetup = setup([{ body: { code: '42501', message: 'private denial' }, status: 403 }])
    await expect(deniedSetup.client.list()).resolves.toEqual(denied)
    expect(deniedSetup.fetch).toHaveBeenCalledTimes(1)

    const unsupportedSetup = setup([{ body: { code: 'PGRST202', message: 'private missing rpc' }, status: 404 }])
    await expect(unsupportedSetup.client.list()).resolves.toEqual(unsupported)
    expect(unsupportedSetup.fetch).toHaveBeenCalledTimes(1)
    expect(new URL(String(unsupportedSetup.fetch.mock.calls[0][0])).pathname)
      .toBe('/rest/v1/rpc/checklist_inspection_history_v2')

    const failed = setup([{ body: { code: 'XX000', message: 'private backend detail' }, status: 500 }])
    await expect(failed.client.list()).resolves.toEqual(unavailable)
    expect(failed.fetch).toHaveBeenCalledTimes(1)

    const lost = setup([{ body: null, fails: true }])
    await expect(lost.client.list()).resolves.toEqual(unavailable)
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned inspection history exact read', () => {
  const mixedCaseId = 'ABCDEF12-3456-4789-8ABC-DEF012345678'
  const normalizedId = mixedCaseId.toLowerCase()
  const missing = { ok: false, reason: 'missing' }

  it('reads one exact v2 attempt with normalized UUID filter, limit two and null filters', async () => {
    const { client, fetch } = setup([{
      body: [{ ...v2Row, attempt_id: mixedCaseId }],
    }])
    await expect(client.read(mixedCaseId)).resolves.toEqual({
      ok: true,
      data: { ...parsedV2, attemptId: normalizedId },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    const parsed = new URL(String(url))
    expect(parsed.pathname).toBe('/rest/v1/rpc/checklist_inspection_history_v2')
    expect(parsed.searchParams.get('attempt_id')).toBe(`eq.${normalizedId}`)
    expect(parsed.searchParams.get('limit')).toBe('2')
    expect(parsed.searchParams.get('offset')).toBeNull()
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_area: null,
      p_from: null,
      p_to: null,
      p_worker_id: null,
    })
  })

  it('also reads one exact v1 attempt with schema one and null audit', async () => {
    const { client, fetch } = setup([{ body: [v1Row] }])
    await expect(client.read(v1AttemptId.toUpperCase())).resolves.toEqual({
      ok: true,
      data: parsedV1,
    })
    expect(new URL(String(fetch.mock.calls[0][0])).searchParams.get('attempt_id'))
      .toBe(`eq.${v1AttemptId}`)
  })

  it('reports an authorized empty exact read as missing and invalid ids without a request', async () => {
    const { client, fetch } = setup([{ body: [] }])
    await expect(client.read(mixedCaseId)).resolves.toEqual(missing)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(new URL(String(fetch.mock.calls[0][0])).searchParams.get('attempt_id'))
      .toBe(`eq.${normalizedId}`)

    const second = setup([{ body: [] }])
    for (const value of [
      '', 'not-an-id', `${v1AttemptId}0`, ` ${v1AttemptId}`,
      '11111111-1111-4111-8111-11111111111g', null, undefined, 42,
    ]) {
      await expect(second.client.read(value as string)).resolves.toEqual(missing)
    }
    expect(second.fetch).not.toHaveBeenCalled()
  })

  it('maps exact-read authorization, unsupported and unavailable failures without retry or fallback', async () => {
    const deniedSetup = setup([{ body: { code: '42501', message: 'private denial' }, status: 403 }])
    await expect(deniedSetup.client.read(v1AttemptId)).resolves.toEqual({ ok: false, reason: 'unauthorized' })
    expect(deniedSetup.fetch).toHaveBeenCalledTimes(1)

    const unsupportedSetup = setup([{ body: { code: 'PGRST202', message: 'private missing rpc' }, status: 404 }])
    await expect(unsupportedSetup.client.read(v1AttemptId)).resolves.toEqual({ ok: false, reason: 'unsupported' })
    expect(unsupportedSetup.fetch).toHaveBeenCalledTimes(1)
    expect(new URL(String(unsupportedSetup.fetch.mock.calls[0][0])).pathname)
      .toBe('/rest/v1/rpc/checklist_inspection_history_v2')

    const failed = setup([{ body: { code: 'XX000', message: 'private backend detail' }, status: 500 }])
    await expect(failed.client.read(v1AttemptId)).resolves.toEqual({ ok: false, reason: 'unavailable' })
    expect(failed.fetch).toHaveBeenCalledTimes(1)

    const lost = setup([{ body: null, fails: true }])
    await expect(lost.client.read(v1AttemptId)).resolves.toEqual({ ok: false, reason: 'unavailable' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })

  it('fails closed on foreign, malformed, duplicate or unexpected exact-read rows', async () => {
    const foreign = '55555555-5555-4555-8555-555555555555'
    const bodies: unknown[] = [
      [{ ...v1Row, attempt_id: foreign }],
      [{ ...v1Row, attempt_id: 'not-an-id' }],
      [{ ...v1Row, answers: [v1Row.answers[0]] }],
      [{ ...v1Row, status: 'pending' }],
      [{ ...v1Row, area: 'office' }],
      [{ ...v1Row, answer_schema: 3 }],
      [{ ...v1Row, audit_result: storedAudit }],
      [{ ...v2Row, items: [...v2Row.items].reverse() }],
      [{ ...v2Row, audit_result: { ...storedAudit, verdict: null } }],
      [v1Row, v1Row],
      [v1Row, { ...v1Row, attempt_id: foreign }],
      [v1Row, v1Row, v1Row],
      [null],
      [{}],
      v1Row,
      null,
    ]
    for (const body of bodies) {
      const { client, fetch } = setup([{ body }])
      await expect(client.read(v1AttemptId)).resolves.toEqual({ ok: false, reason: 'unavailable' })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })
})
