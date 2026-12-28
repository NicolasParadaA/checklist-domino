import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import {
  createVersionedInspectionsClient,
  type VersionedSubmitInspectionInput,
} from './versionedInspectionsClient'

const assignmentId = '9b2f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const otherAssignmentId = 'b7c8d9e0-1111-4222-8333-444455556666'
const templateVersionId = 'c1111111-1111-4111-8111-111111111111'
const attemptId = 'd2222222-2222-4222-8222-222222222222'
const submittedAt = '2026-12-12T10:11:12.123456+00:00'
const questionId = 'e3333333-3333-4333-8333-333333333333'
const secondQuestionId = 'e4444444-4444-4444-8444-444444444444'
const optionId = 'f5555555-5555-4555-8555-555555555555'
const secondOptionId = 'f6666666-6666-4666-8666-666666666666'
const wrongOptionId = 'f7777777-7777-4777-8777-777777777777'

const pendingBase = {
  id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, due_on: '2026-12-12',
}
const v1PendingRow = { ...pendingBase, answer_schema: 1 }
const v2PendingRow = { ...pendingBase, answer_schema: 2 }

const v1OpenedRow = {
  ...v1PendingRow,
  template_version_id: templateVersionId,
  items: ['  Extintor  ', 'Señalización'],
  attempt_id: null,
  submitted_at: null,
}

const displayQuestions = [
  {
    id: questionId,
    prompt: '  ¿Extintor vigente?  ',
    options: [
      { id: optionId, label: '  Conforme  ', outcome: 'favorable' },
      { id: secondOptionId, label: 'No aplica', outcome: 'not_applicable' },
    ],
  },
  {
    id: secondQuestionId,
    prompt: 'Señalización',
    options: [{ id: optionId, label: '  Conforme  ', outcome: 'favorable' }],
  },
]

const v2OpenedRow = {
  ...pendingBase,
  answer_schema: 2,
  template_version_id: templateVersionId,
  attempt_id: null,
  submitted_at: null,
  questions: displayQuestions,
  answers: null,
  audit_result: null,
}

const storedAnswers = [
  {
    question_id: questionId, option_id: optionId,
    prompt: '  ¿Extintor vigente?  ', label: '  Conforme  ',
    outcome: 'favorable', credit: 'full', weight: 10, observation: null,
  },
  {
    question_id: secondQuestionId, option_id: optionId,
    prompt: 'Señalización', label: '  Conforme  ',
    outcome: 'favorable', credit: 'full', weight: 5, observation: '  Sin salida  ',
  },
]
const storedAudit = {
  earned_points: 15, max_points: 15, passing_percent: 80, percentage: 100, verdict: 'passed',
}
const submittedV2Row = {
  ...v2OpenedRow,
  attempt_id: attemptId,
  submitted_at: submittedAt,
  answers: storedAnswers,
  audit_result: storedAudit,
}

type Reply = {
  readonly body: unknown
  readonly status?: number
  readonly count?: number
  readonly fails?: boolean
}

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
  return { fetch, client: createVersionedInspectionsClient(sdk) }
}

function rowId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
}

function pendingRows(count: number, offset = 0, schema: 1 | 2 = 2) {
  return Array.from({ length: count }, (_, index) => ({
    ...pendingBase, id: rowId(index + offset), answer_schema: schema,
  }))
}

const failureLanes = [
  ['42501', 'unauthorized'],
  ['P0002', 'stale'],
  ['22023', 'invalid'],
  ['23505', 'already-submitted'],
  ['55000', 'wrong-lane'],
  ['PGRST202', 'unsupported'],
  ['XX000', 'unconfirmed'],
] as const

const submitInput: VersionedSubmitInspectionInput = {
  assignmentId,
  answers: [
    { question_id: questionId, option_id: optionId, observation: null },
    { question_id: secondQuestionId, option_id: optionId, observation: '  Guarda dañada  ' },
  ],
}

describe('versioned inspections pending client', () => {
  it('reads one exact-count dual-tagged page in stable due_on, id order', async () => {
    const second = { ...pendingBase, id: otherAssignmentId, answer_schema: 1, title: 'Extintores' }
    const { client, fetch } = setup([{ body: [v2PendingRow, second], count: 2 }])
    await expect(client.listPending()).resolves.toEqual({
      ok: true,
      data: [
        { id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-12-12', answerSchema: 2 },
        { id: otherAssignmentId, title: 'Extintores', area: 'vehicles', version: 2, dueOn: '2026-12-12', answerSchema: 1 },
      ],
    })
    const [url, request] = fetch.mock.calls[0]
    const parsed = new URL(String(url))
    expect(parsed.pathname).toBe('/rest/v1/rpc/checklist_inspection_v2_pending')
    expect(parsed.searchParams.get('order')).toBe('due_on.asc,id.asc')
    expect(parsed.searchParams.get('offset')).toBe('0')
    expect(parsed.searchParams.get('limit')).toBe('100')
    expect(new Headers(request?.headers).get('Prefer')).toBe('count=exact')
    expect(JSON.parse(String(request?.body))).toEqual({})
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reads every page the exact count promises and keeps extended dates and both lanes', async () => {
    const firstPage = pendingRows(100)
    const lastPage = [{ ...v1PendingRow, id: rowId(100), due_on: '10000-02-29' }]
    const { client, fetch } = setup([{ body: firstPage, count: 101 }, { body: lastPage, count: 101 }])
    const result = await client.listPending()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(101)
    expect(result.data[100]).toMatchObject({ id: rowId(100), dueOn: '10000-02-29', answerSchema: 1 })
    expect(fetch).toHaveBeenCalledTimes(2)
    const offsets = fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('offset'))
    expect(offsets).toEqual(['0', '100'])
  })

  it('accepts a successful empty exact count', async () => {
    const { client, fetch } = setup([{ body: [], count: 0 }])
    await expect(client.listPending()).resolves.toEqual({ ok: true, data: [] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects truncation, missing/moving counts, duplicates and oversized pages', async () => {
    const cases: Array<[string, readonly Reply[]]> = [
      ['short page', [{ body: pendingRows(2), count: 3 }]],
      ['missing exact count', [{ body: pendingRows(1) }]],
      ['moving count', [{ body: pendingRows(100), count: 101 }, { body: pendingRows(1, 100), count: 100 }]],
      ['duplicate on later page', [{ body: pendingRows(100), count: 101 }, { body: [pendingRows(100)[0]], count: 101 }]],
      ['duplicate in one page', [{ body: [v2PendingRow, { ...v1PendingRow }], count: 2 }]],
      ['server ignores cap', [{ body: pendingRows(101), count: 101 }]],
    ]
    for (const [name, replies] of cases) {
      const { client } = setup(replies)
      await expect(client.listPending(), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    }
  })

  it('refuses rows outside the dual pending contract', async () => {
    for (const row of [
      { ...v2PendingRow, answer_schema: 3 },
      { ...v2PendingRow, answer_schema: '2' },
      { ...v2PendingRow, answer_schema: null },
      { id: assignmentId, title: 'Montacargas', area: 'vehicles', version: 2, due_on: '2026-12-12' },
      { ...v2PendingRow, area: 'office' },
      { ...v2PendingRow, version: 0 },
      { ...v2PendingRow, due_on: '2026-02-30' },
      { ...v2PendingRow, title: '   ' },
      null,
    ]) {
      const { client } = setup([{ body: [row], count: 1 }])
      await expect(client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    }
  })

  it('maps failure lanes and transport losses without retrying or falling back', async () => {
    for (const [code, reason] of failureLanes) {
      const { client, fetch } = setup([{ body: { code, message: 'failed' }, status: 400 }])
      await expect(client.listPending(), code).resolves.toEqual({ ok: false, reason })
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe('/rest/v1/rpc/checklist_inspection_v2_pending')
    }
    const lost = setup([{ body: null, fails: true }])
    await expect(lost.client.listPending()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned inspection open client', () => {
  it('opens a v1 assignment with equivalent items and metadata plus the strict schema tag', async () => {
    const mixedCase = '9B2F3C4D-5E6F-4A7B-8C9D-0E1F2A3B4C5D'
    const { client, fetch } = setup([{
      body: {
        ...v1OpenedRow,
        id: mixedCase,
        template_version_id: templateVersionId.toUpperCase(),
        attempt_id: attemptId.toUpperCase(),
        submitted_at: submittedAt,
      },
    }])
    await expect(client.open(mixedCase)).resolves.toEqual({
      ok: true,
      data: {
        answerSchema: 1,
        id: assignmentId,
        title: 'Montacargas',
        area: 'vehicles',
        version: 2,
        dueOn: '2026-12-12',
        templateVersionId,
        items: ['  Extintor  ', 'Señalización'],
        attemptId,
        submittedAt,
      },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_v2_open')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({ p_assignment_id: mixedCase })
  })

  it('opens a v2 assignment before submission with ordered display questions and null answer/audit', async () => {
    const { client, fetch } = setup([{
      body: {
        ...v2OpenedRow,
        template_version_id: templateVersionId.toUpperCase(),
        questions: displayQuestions.map((question) => ({
          ...question,
          id: question.id.toUpperCase(),
          options: question.options.map((option) => ({ ...option, id: option.id.toUpperCase() })),
        })),
      },
    }])
    await expect(client.open(assignmentId)).resolves.toEqual({
      ok: true,
      data: {
        answerSchema: 2,
        id: assignmentId,
        title: 'Montacargas',
        area: 'vehicles',
        version: 2,
        dueOn: '2026-12-12',
        templateVersionId,
        attemptId: null,
        submittedAt: null,
        questions: displayQuestions,
        answers: null,
        auditResult: null,
      },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_v2_open')
    expect(JSON.parse(String(request?.body))).toEqual({ p_assignment_id: assignmentId })
  })

  it('opens a submitted v2 assignment with the validated stored ordered snapshot and stored audit', async () => {
    const { client, fetch } = setup([{
      body: {
        ...submittedV2Row,
        attempt_id: attemptId.toUpperCase(),
        answers: storedAnswers.map((answer) => ({
          ...answer,
          question_id: answer.question_id.toUpperCase(),
          option_id: answer.option_id.toUpperCase(),
        })),
      },
    }])
    await expect(client.open(assignmentId)).resolves.toEqual({
      ok: true,
      data: {
        answerSchema: 2,
        id: assignmentId,
        title: 'Montacargas',
        area: 'vehicles',
        version: 2,
        dueOn: '2026-12-12',
        templateVersionId,
        attemptId,
        submittedAt,
        questions: displayQuestions,
        answers: storedAnswers,
        auditResult: storedAudit,
      },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('accepts a submitted v2 assignment with an SQL null audit for disabled audit', async () => {
    const { client } = setup([{ body: { ...submittedV2Row, audit_result: null } }])
    const result = await client.open(assignmentId)
    expect(result).toMatchObject({ ok: true, data: { answerSchema: 2, auditResult: null } })
    if (!result.ok || result.data.answerSchema !== 2) return
    expect(result.data.answers).toHaveLength(2)
  })

  it('rejects missing, unknown or cross-lane discriminants and malformed v1 documents', async () => {
    const cases: Array<[string, unknown]> = [
      ['missing schema', { ...v1OpenedRow, answer_schema: undefined }],
      ['schema zero', { ...v1OpenedRow, answer_schema: 0 }],
      ['schema three', { ...v1OpenedRow, answer_schema: 3 }],
      ['schema string', { ...v1OpenedRow, answer_schema: '1' }],
      ['v1 with v2 fields', { ...v1OpenedRow, questions: displayQuestions }],
      ['v1 foreign assignment', { ...v1OpenedRow, id: otherAssignmentId }],
      ['v1 invalid assignment id', { ...v1OpenedRow, id: 'not-a-uuid' }],
      ['v1 invalid pinned version', { ...v1OpenedRow, template_version_id: 'not-a-uuid' }],
      ['v1 items not array', { ...v1OpenedRow, items: 'Extintor' }],
      ['v1 blank item', { ...v1OpenedRow, items: ['Extintor', '   '] }],
      ['v1 nontext item', { ...v1OpenedRow, items: ['Extintor', 4] }],
      ['v1 half attempt id', { ...v1OpenedRow, attempt_id: attemptId }],
      ['v1 half submitted at', { ...v1OpenedRow, submitted_at: submittedAt }],
      ['v1 nonuuid attempt', { ...v1OpenedRow, attempt_id: 'not-a-uuid', submitted_at: submittedAt }],
      ['v1 invalid instant', { ...v1OpenedRow, attempt_id: attemptId, submitted_at: '2026-12-12' }],
      ['v1 unknown area', { ...v1OpenedRow, area: 'office' }],
      ['array body', [v1OpenedRow]],
      ['null body', null],
    ]
    for (const [name, body] of cases) {
      const { client, fetch } = setup([{ body }])
      await expect(client.open(assignmentId), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('rejects malformed v2 questions, pre-submit/after-submit confusion and invalid stored snapshots', async () => {
    const badQuestions: Array<[string, unknown]> = [
      ['questions not array', {}],
      ['versioned open without published questions', []],
      ['question not object', ['question']],
      ['question extra key', [{ ...displayQuestions[0], weight: 10 }]],
      ['question missing prompt', [{ id: questionId, options: displayQuestions[0].options }]],
      ['question invalid id', [{ ...displayQuestions[0], id: 'not-a-uuid' }]],
      ['duplicate question id', [displayQuestions[0], { ...displayQuestions[1], id: questionId }]],
      ['blank prompt', [{ ...displayQuestions[0], prompt: '\u0085' }]],
      ['options not array', [{ ...displayQuestions[0], options: {} }]],
      ['empty options', [{ ...displayQuestions[0], options: [] }]],
      ['option extra credit', [{
        ...displayQuestions[0],
        options: [{ ...displayQuestions[0].options[0], credit: 'full' }],
      }]],
      ['option missing outcome', [{
        ...displayQuestions[0],
        options: [{ id: optionId, label: 'Conforme' }],
      }]],
      ['option invalid outcome', [{
        ...displayQuestions[0],
        options: [{ ...displayQuestions[0].options[0], outcome: 'passed' }],
      }]],
      ['option invalid id', [{
        ...displayQuestions[0],
        options: [{ ...displayQuestions[0].options[0], id: 'not-a-uuid' }],
      }]],
      ['option duplicate id', [{
        ...displayQuestions[0],
        options: [displayQuestions[0].options[0], { ...displayQuestions[0].options[1], id: optionId }],
      }]],
      ['blank label', [{
        ...displayQuestions[0],
        options: [{ ...displayQuestions[0].options[0], label: '  ' }],
      }]],
    ]
    const malformedRows: Array<[string, unknown]> = badQuestions.map(([name, questions]) => [
      name, { ...v2OpenedRow, questions },
    ])
    malformedRows.push(
      ['pre-submit nonnull answers', { ...v2OpenedRow, answers: [] }],
      ['pre-submit audit object', { ...v2OpenedRow, audit_result: storedAudit }],
      ['submitted missing answers', { ...submittedV2Row, answers: null }],
      ['submitted answers not array', { ...submittedV2Row, answers: {} }],
      ['submitted wrong answer count', { ...submittedV2Row, answers: [storedAnswers[0]] }],
      ['submitted reordered answers', { ...submittedV2Row, answers: [storedAnswers[1], storedAnswers[0]] }],
      ['submitted foreign question id', { ...submittedV2Row, answers: [
        { ...storedAnswers[0], question_id: 'CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC' }, storedAnswers[1],
      ] }],
      ['submitted duplicate question id', { ...submittedV2Row, answers: [
        storedAnswers[0], { ...storedAnswers[1], question_id: questionId },
      ] }],
      ['submitted wrong option id', { ...submittedV2Row, answers: [
        { ...storedAnswers[0], option_id: wrongOptionId }, storedAnswers[1],
      ] }],
      ['submitted option from another question', { ...submittedV2Row, answers: [
        { ...storedAnswers[0], option_id: secondOptionId }, storedAnswers[1],
      ] }],
      ['submitted prompt mismatch', { ...submittedV2Row, answers: [
        { ...storedAnswers[0], prompt: 'Otro texto' }, storedAnswers[1],
      ] }],
      ['submitted label mismatch', { ...submittedV2Row, answers: [
        { ...storedAnswers[0], label: 'Otro texto' }, storedAnswers[1],
      ] }],
      ['submitted outcome mismatch', { ...submittedV2Row, answers: [
        { ...storedAnswers[0], outcome: 'unfavorable', credit: 'zero' }, storedAnswers[1],
      ] }],
      ['submitted input shape', { ...submittedV2Row, answers: [
        { question_id: questionId, option_id: optionId, observation: null }, storedAnswers[1],
      ] }],
      ['submitted malformed observation', { ...submittedV2Row, answers: [
        { ...storedAnswers[0], observation: 4 }, storedAnswers[1],
      ] }],
      ['submitted malformed audit', { ...submittedV2Row, audit_result: { ...storedAudit, percentage: null } }],
      ['submitted missing audit key', (() => {
        const row = { ...submittedV2Row } as Record<string, unknown>
        delete row.audit_result
        return row
      })()],
      ['submitted zero max numeric percentage', { ...submittedV2Row, audit_result: {
        ...storedAudit, earned_points: 0, max_points: 0, percentage: 0, verdict: null,
      } }],
      ['v2 with v1 items', { ...v2OpenedRow, items: ['Extintor'] }],
    )
    for (const [name, body] of malformedRows) {
      const { client, fetch } = setup([{ body }])
      await expect(client.open(assignmentId), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('rejects a non-UUID assignment id before any read', async () => {
    const { client, fetch } = setup([{ body: v2OpenedRow }])
    for (const value of ['', 'not-a-uuid', `${assignmentId}0`, ` ${assignmentId}`, null, undefined, 42]) {
      await expect(client.open(value as string)).resolves.toEqual({ ok: false, reason: 'invalid' })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('maps every open failure lane and transport loss without retry or fallback', async () => {
    for (const [code, reason] of failureLanes) {
      const { client, fetch } = setup([{ body: { code, message: 'failed' }, status: 400 }])
      await expect(client.open(assignmentId), code).resolves.toEqual({ ok: false, reason })
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe('/rest/v1/rpc/checklist_inspection_v2_open')
    }
    const lost = setup([{ body: null, fails: true }])
    await expect(lost.client.open(assignmentId)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned inspection submit client', () => {
  it('sends exactly one v2 RPC POST with typed answers and returns a canonical attempt id', async () => {
    const { client, fetch } = setup([{ body: attemptId.toUpperCase() }])
    await expect(client.submit(submitInput)).resolves.toEqual({ ok: true, data: { id: attemptId } })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_v2_submit')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_assignment_id: assignmentId,
      p_answers: submitInput.answers,
    })
  })

  it('maps every backend failure distinctly without retry or legacy fallback', async () => {
    for (const [code, reason] of failureLanes) {
      const { client, fetch } = setup([{ body: { code, message: 'failed' }, status: 400 }])
      await expect(client.submit(submitInput), code).resolves.toEqual({ ok: false, reason })
      expect(fetch, code).toHaveBeenCalledTimes(1)
      const [url, request] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_v2_submit')
      expect(request?.method).toBe('POST')
      expect(JSON.parse(String(request?.body))).toEqual({
        p_assignment_id: assignmentId,
        p_answers: submitInput.answers,
      })
    }
    const lost = setup([{ body: null, fails: true }])
    await expect(lost.client.submit(submitInput)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })

  it('treats malformed, non-UUID or missing attempt identities as unconfirmed', async () => {
    for (const body of [null, 'not-a-uuid', '', 42, {}, []]) {
      const { client, fetch } = setup([{ body }])
      await expect(client.submit(submitInput), JSON.stringify(body)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })

  it('rejects malformed local submit input before any network request', async () => {
    const invalidAnswer = [
      ['missing observation', { question_id: questionId, option_id: optionId }],
      ['extra outcome', { question_id: questionId, option_id: optionId, observation: null, outcome: 'favorable' }],
      ['extra credit', { question_id: questionId, option_id: optionId, observation: null, credit: 'full' }],
      ['bad question uuid', { question_id: 'not-a-uuid', option_id: optionId, observation: null }],
      ['bad option uuid', { question_id: questionId, option_id: 'not-a-uuid', observation: null }],
      ['observation undefined', { question_id: questionId, option_id: optionId, observation: undefined }],
      ['observation number', { question_id: questionId, option_id: optionId, observation: 4 }],
      ['null answer', null],
    ] as const
    const invalidInputs: Array<[string, unknown]> = [
      ['null input', null],
      ['invalid assignment', { ...submitInput, assignmentId: 'not-a-uuid' }],
      ['empty answers', { ...submitInput, answers: [] }],
      ['answers not array', { ...submitInput, answers: {} }],
      ['duplicate question', { ...submitInput, answers: [
        submitInput.answers[0],
        { ...submitInput.answers[1], question_id: questionId.toUpperCase() },
      ] }],
      ...invalidAnswer.map(([name, answer]) => [
        name, { ...submitInput, answers: [answer] },
      ] as [string, unknown]),
    ]
    for (const [name, input] of invalidInputs) {
      const { client, fetch } = setup([{ body: attemptId }])
      await expect(client.submit(input as VersionedSubmitInspectionInput), name)
        .resolves.toEqual({ ok: false, reason: 'invalid' })
      expect(fetch, name).not.toHaveBeenCalled()
    }
  })
})
