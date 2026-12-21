import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createInspectionHistoryClient } from './inspectionHistoryClient'

const workerId = '44444444-4444-4444-8444-444444444444'
const assignmentId = '99999999-9999-4999-8999-999999999999'
const attemptId = '11111111-1111-4111-8111-111111111111'
const versionId = '22222222-2222-4222-8222-222222222222'
const submittedAt = '2026-12-10T10:00:00.123456+00:00'
const row = {
  worker_id: workerId, assignment_id: assignmentId, attempt_id: attemptId,
  attempt_no: 1, template_version_id: versionId, title: 'Montacargas',
  area: 'vehicles', version: 2, items: ['Baliza', 'Cinturón'],
  answers: [
    { result: 'conforme', observation: null },
    { result: 'no_conforme', observation: 'Hebilla vencida' },
  ],
  status: 'submitted', submitted_at: submittedAt,
}
const unavailable = {
  ok: false, reason: 'unavailable', message: 'No se pudo cargar el historial. Inténtalo de nuevo.',
}

function setup(body: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  }))
  const sdk = createClient('https://history.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createInspectionHistoryClient(sdk) }
}

describe('inspection history client', () => {
  it('forwards the exact filters and preserves the ordered pinned attempt and timestamp', async () => {
    const { client, fetch } = setup([row])
    await expect(client.list({
      area: 'vehicles', from: '2026-12-10T09:00:00-01:00',
      to: '2026-12-10T12:00:00Z', workerId,
    })).resolves.toEqual({ ok: true, data: [{
      workerId, assignmentId, attemptId, attemptNo: 1, templateVersionId: versionId,
      title: 'Montacargas', area: 'vehicles', version: 2,
      items: ['Baliza', 'Cinturón'],
      answers: [
        { result: 'conforme', observation: null },
        { result: 'no_conforme', observation: 'Hebilla vencida' },
      ],
      status: 'submitted', submittedAt,
    }] })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_history')
    expect(request?.method).toBe('POST')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_area: 'vehicles', p_from: '2026-12-10T09:00:00-01:00',
      p_to: '2026-12-10T12:00:00Z', p_worker_id: workerId,
    })
  })

  it('sends null for omitted filters and keeps a successful empty result', async () => {
    const { client, fetch } = setup([])
    await expect(client.list()).resolves.toEqual({ ok: true, data: [] })
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      p_area: null, p_from: null, p_to: null, p_worker_id: null,
    })
  })

  it('does not expose partial history when a returned snapshot is malformed', async () => {
    const malformed = [
      { ...row, attempt_id: 'not-an-id' },
      { ...row, answers: [row.answers[0]] },
      { ...row, answers: [{ result: 'invented', observation: null }, row.answers[1]] },
      { ...row, answers: [{ result: 'conforme', observation: 4 }, row.answers[1]] },
      { ...row, status: 'pending' },
      { ...row, submitted_at: '2026-12-10' },
      { ...row, area: 'office' },
    ]
    for (const invalid of malformed) {
      const { client } = setup([row, invalid])
      await expect(client.list()).resolves.toEqual(unavailable)
    }
    await expect(setup(null).client.list()).resolves.toEqual(unavailable)
  })

  it('reports 42501 as a denial without backend details or a retry', async () => {
    const { client, fetch } = setup({ code: '42501', message: 'private backend detail' }, 403)
    await expect(client.list()).resolves.toEqual({
      ok: false, reason: 'unauthorized',
      message: 'No tienes permiso para consultar este historial.',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports an RPC or transport failure without exposing the raw error', async () => {
    const { client, fetch } = setup({ code: 'XX000', message: 'private backend detail' }, 500)
    await expect(client.list()).resolves.toEqual(unavailable)
    expect(fetch).toHaveBeenCalledTimes(1)
    fetch.mockRejectedValueOnce(new TypeError('private transport detail'))
    await expect(client.list()).resolves.toEqual(unavailable)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
