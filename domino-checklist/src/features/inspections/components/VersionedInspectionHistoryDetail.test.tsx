import { createClient } from '@supabase/supabase-js'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
  VersionedInspectionHistoryDetailClient,
  VersionedInspectionHistoryDetailResult,
} from '../api/versionedInspectionHistoryClient'
import { createVersionedInspectionHistoryClient } from '../api/versionedInspectionHistoryClient'
import type { VersionedAuditResult, VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import { formatSantiagoDateTime } from '../model/historyCalendar'
import { VersionedInspectionHistoryDetail } from './VersionedInspectionHistoryDetail'

const worker = '44444444-4444-4444-8444-444444444444'
const assignmentId = '99999999-9999-4999-8999-999999999999'
const idA = '11111111-1111-4111-8111-111111111111'
const idB = '22222222-2222-4222-8222-222222222222'
const v1VersionId = '55555555-5555-4555-8555-555555555555'
const v2VersionId = '66666666-6666-4666-8666-666666666666'
const question1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const question2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const option1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const option2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const hiddenMessage = 'No se pudo mostrar la inspección.'
const unavailableMessage = 'No se pudo cargar la inspección.'

const v1Metadata = {
  worker_id: worker,
  assignment_id: assignmentId,
  attempt_id: idA,
  attempt_no: 1,
  template_version_id: v1VersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 3,
  status: 'submitted',
  submitted_at: '2026-01-10T15:00:00Z',
}

const v1Row = {
  ...v1Metadata,
  items: ['Baliza', 'Freno'],
  answers: [
    { result: 'conforme', observation: null },
    { result: 'no_conforme', observation: 'Ajustar freno' },
  ],
  answer_schema: 1,
  audit_result: null,
}

const v1Attempt: VersionedInspectionHistoryAttemptV1 = {
  workerId: worker,
  assignmentId,
  attemptId: idA,
  attemptNo: 1,
  templateVersionId: v1VersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 3,
  items: ['Baliza', 'Freno'],
  answers: [
    { result: 'conforme', observation: null },
    { result: 'no_conforme', observation: 'Ajustar freno' },
  ],
  status: 'submitted',
  submittedAt: '2026-01-10T15:00:00Z',
  answerSchema: 1,
  auditResult: null,
}

const storedAnswers: readonly VersionedStoredAnswer[] = [
  {
    question_id: question1,
    option_id: option1,
    prompt: '¿Extintor vigente?',
    label: 'Conforme',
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
    observation: 'Salida bloqueada',
  },
]

const v2Metadata = {
  worker_id: worker,
  assignment_id: assignmentId,
  attempt_id: idB,
  attempt_no: 2,
  template_version_id: v2VersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 4,
  status: 'submitted',
  submitted_at: '2026-01-10T16:00:00Z',
}

const v2Row = {
  ...v2Metadata,
  items: storedAnswers.map((answer) => answer.prompt),
  answers: storedAnswers,
  answer_schema: 2,
  audit_result: null,
}

const v2Attempt: VersionedInspectionHistoryAttemptV2 = {
  workerId: worker,
  assignmentId,
  attemptId: idB,
  attemptNo: 2,
  templateVersionId: v2VersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 4,
  items: storedAnswers.map((answer) => answer.prompt),
  answers: storedAnswers,
  status: 'submitted',
  submittedAt: '2026-01-10T16:00:00Z',
  answerSchema: 2,
  auditResult: null,
}

function v1Variant(attemptId: string, title: string): VersionedInspectionHistoryAttemptV1 {
  return {
    ...v1Attempt,
    attemptId,
    title,
    items: ['Puerta'],
    answers: [{ result: 'no_conforme', observation: `Revisar ${title}` }],
  }
}

function v2WithAudit(
  auditResult: VersionedAuditResult | null,
  title = 'Montacargas auditada',
): VersionedInspectionHistoryAttemptV2 {
  return { ...v2Attempt, title, auditResult }
}

function auditValue(label: string): HTMLElement {
  const value = within(screen.getByRole('region', { name: 'Auditoría' }))
    .getByText(label, { selector: 'dt' })
    .nextElementSibling
  if (!(value instanceof HTMLElement)) throw new Error(`Missing audit value for ${label}`)
  return value
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

function renderDetail(
  client: VersionedInspectionHistoryDetailClient,
  attemptId = idA,
  entry = `/inspecciones/${attemptId}`,
) {
  const tree = (nextClient: VersionedInspectionHistoryDetailClient, nextId: string) => (
    <MemoryRouter initialEntries={[entry]}>
      <VersionedInspectionHistoryDetail client={nextClient} attemptId={nextId} />
    </MemoryRouter>
  )
  const result = render(tree(client, attemptId))
  return {
    ...result,
    rerenderDetail: (nextClient: VersionedInspectionHistoryDetailClient, nextId: string) => {
      result.rerender(tree(nextClient, nextId))
    },
  }
}

type ExactReply = {
  readonly body: unknown
  readonly status?: number
}

function setupExact(replies: readonly ExactReply[]) {
  let call = 0
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const reply = replies[Math.min(call, replies.length - 1)]
    call += 1
    return new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  const sdk = createClient('https://history.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createVersionedInspectionHistoryClient(sdk) }
}

describe('versioned inspection history detail', () => {
  it('reads an exact old-shaped schema 1 row through the dual-lane client and renders positional answers read-only', async () => {
    const { client, fetch } = setupExact([{ body: [v1Row] }])
    renderDetail(client, idA, `/inspecciones/${idA}?workerId=${worker}&area=vehicles`)

    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?workerId=${worker}&area=vehicles`,
    )

    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe('/rest/v1/rpc/checklist_inspection_history_v2')
    expect(url.searchParams.get('attempt_id')).toBe(`eq.${idA}`)
    expect(url.searchParams.get('limit')).toBe('2')
    const article = screen.getByRole('article')
    expect(article).toHaveClass('mx-auto', 'w-full', 'max-w-3xl')
    expect(article).not.toHaveClass('rounded-2xl')
    expect(screen.getByText('Solo lectura · Admin')).toBeInTheDocument()
    expect(screen.getByText('Vehículos · v3 · Intento 1')).toBeInTheDocument()
    const santiago = formatSantiagoDateTime(v1Attempt.submittedAt)
    const metadata = screen.getByText(new RegExp(`^Autor: ${worker} · Enviada: .* \\(Santiago\\)$`))
    expect(metadata).toHaveTextContent(`Enviada: ${santiago} (Santiago)`)
    const sentTime = screen.getByText(santiago, { selector: 'time' })
    expect(sentTime).toHaveAttribute('dateTime', v1Attempt.submittedAt)
    expect(sentTime.closest('p')).toHaveClass('border-green-300', 'bg-green-50')
    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveClass('rounded-xl', 'bg-white', 'border-slate-200')
    expect(within(items[0]).getByText('Baliza')).toBeInTheDocument()
    const conforme = within(items[0]).getByText('Conforme')
    expect(conforme.closest('p')).toHaveClass('border-green-700', 'bg-green-50', 'text-green-950')
    expect(conforme.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(items[0]).not.toHaveTextContent('Observación registrada')
    expect(within(items[1]).getByText('Freno')).toBeInTheDocument()
    const noConforme = within(items[1]).getByText('No conforme')
    expect(noConforme.closest('p')).toHaveClass('border-red-700', 'bg-red-50', 'text-red-950')
    expect(noConforme.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(within(items[1]).getByText('Observación registrada')).toBeInTheDocument()
    expect(within(items[1]).getByText('Ajustar freno'))
      .toHaveClass('rounded-lg', 'border-slate-200', 'bg-slate-50')
    expect(screen.getByText('Baliza: Conforme')).toBeInTheDocument()
    expect(screen.getByText('Freno: No conforme')).toBeInTheDocument()
    expect(screen.queryByText(/Observación: null/)).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resultado de la inspección' }))
      .not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Auditoría' })).not.toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?workerId=${worker}&area=vehicles`,
    )
  })

  it('reads an exact schema 2 row with disabled audit and shows stored answers and metadata', async () => {
    const { client, fetch } = setupExact([{ body: [v2Row] }])
    renderDetail(client, idB, `/inspecciones/${idB}?area=prevention&workerId=${worker}`)

    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe('/rest/v1/rpc/checklist_inspection_history_v2')
    expect(url.searchParams.get('attempt_id')).toBe(`eq.${idB}`)
    expect(url.searchParams.get('limit')).toBe('2')
    expect(screen.getByText('Solo lectura · Admin')).toBeInTheDocument()
    expect(screen.getByText('Vehículos · v4 · Intento 2')).toBeInTheDocument()
    const santiago = formatSantiagoDateTime(v2Attempt.submittedAt)
    const metadata = screen.getByText(new RegExp(`^Autor: ${worker} · Enviada: .* \\(Santiago\\)$`))
    expect(metadata).toHaveTextContent(`Enviada: ${santiago} (Santiago)`)
    const sentTime = screen.getByText(santiago, { selector: 'time' })
    expect(sentTime).toHaveAttribute('dateTime', v2Attempt.submittedAt)
    expect(sentTime.closest('p')).toHaveClass('border-green-300', 'bg-green-50')

    const items = within(
      screen.getByRole('region', { name: 'Resultado de la inspección' }),
    ).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveClass('rounded-xl', 'bg-white', 'border-slate-200')
    expect(within(items[0]).getByText('¿Extintor vigente?')).toBeInTheDocument()
    expect(within(items[0]).getByText('Conforme')).toBeInTheDocument()
    expect(items[0]).not.toHaveTextContent('Observación registrada')
    expect(within(items[0]).getByText('Conforme').closest('div'))
      .toHaveClass('border-blue-700', 'bg-blue-50')
    expect(within(items[1]).getByText('Señalización')).toBeInTheDocument()
    expect(within(items[1]).getByText('No aplica')).toBeInTheDocument()
    expect(within(items[1]).getByText('Observación registrada')).toBeInTheDocument()
    expect(within(items[1]).getByText('Salida bloqueada')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()

    const audit = screen.getByRole('region', { name: 'Auditoría' })
    expect(audit).toHaveTextContent('Auditoría desactivada.')
    expect(audit).not.toHaveTextContent('Puntaje')
    expect(audit).not.toHaveTextContent('Umbral de aprobación')
    expect(audit).not.toHaveTextContent('Porcentaje')
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?area=prevention&workerId=${worker}`,
    )
  })

  it('renders a zero-maximum audit distinctly without inventing a percentage or verdict', async () => {
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValue({
        ok: true,
        data: v2WithAudit({
          earned_points: 0,
          max_points: 0,
          passing_percent: 75,
          percentage: null,
          verdict: null,
        }),
      })
    renderDetail({ read }, idB)

    expect(await screen.findByRole('heading', { name: 'Montacargas auditada' }))
      .toBeInTheDocument()
    expect(auditValue('Puntaje')).toHaveTextContent(/^0\s*\/\s*0$/)
    expect(auditValue('Umbral de aprobación')).toHaveTextContent(/^75\s*%$/)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^Sin porcentaje$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^Sin veredicto$/)
    expect(within(auditValue('Resultado')).getByText('Sin veredicto'))
      .toHaveClass('bg-slate-200', 'text-slate-600')
    const audit = screen.getByRole('region', { name: 'Auditoría' })
    expect(audit).not.toHaveTextContent('Auditoría desactivada')
    expect(audit).not.toHaveTextContent(/\bNo aprobado\b/)
    expect(audit).not.toHaveTextContent(/\bAprobado\b/)
    expect(audit).not.toHaveTextContent(/\b0\s*%/)
  })

  it('keeps a stored failed verdict when the displayed percentage rounds to the threshold', async () => {
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValue({
        ok: true,
        data: v2WithAudit({
          earned_points: 2,
          max_points: 3,
          passing_percent: 66.67,
          percentage: 66.66666666666667,
          verdict: 'failed',
        }),
      })
    renderDetail({ read }, idB)

    expect(await screen.findByRole('heading', { name: 'Montacargas auditada' }))
      .toBeInTheDocument()
    expect(auditValue('Umbral de aprobación')).toHaveTextContent(/^66,67\s*%$/)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^66,67\s*%$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^No aprobado$/)
    expect(within(auditValue('Resultado')).getByText('No aprobado'))
      .toHaveClass('bg-red-100', 'text-red-800')
    expect(within(screen.getByRole('region', { name: 'Auditoría' }))
      .getByText(/no se recalculan/i)).toBeInTheDocument()
  })

  it('shows a stored passed verdict even when the stored percentage is below the threshold', async () => {
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValue({
        ok: true,
        data: v2WithAudit({
          earned_points: 50,
          max_points: 100,
          passing_percent: 80,
          percentage: 50,
          verdict: 'passed',
        }),
      })
    renderDetail({ read }, idB)

    expect(await screen.findByRole('heading', { name: 'Montacargas auditada' }))
      .toBeInTheDocument()
    expect(auditValue('Puntaje')).toHaveTextContent(/^50\s*\/\s*100$/)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^50\s*%$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^Aprobado$/)
    expect(within(auditValue('Resultado')).getByText('Aprobado'))
      .toHaveClass('bg-green-100', 'text-green-900')
    expect(within(screen.getByRole('region', { name: 'Auditoría' }))
      .queryByText('No aprobado')).not.toBeInTheDocument()
  })

  it('keeps the loaded attempt without another read when the same request rerenders', async () => {
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValue({ ok: true, data: v2Attempt })
    const client = { read }
    const view = renderDetail(client, idB)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail(client, idB)

    expect(read).toHaveBeenCalledExactlyOnceWith(idB)
    expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(screen.getByText('No aplica')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows the same nonrevealing state for invalid path, missing and denied without retry', async () => {
    const invalidRead = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
    renderDetail({ read: invalidRead }, 'not-an-id', '/inspecciones/not-an-id')
    expect(await screen.findByRole('alert')).toHaveTextContent(hiddenMessage)
    expect(invalidRead).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    cleanup()

    for (const reason of ['missing', 'unauthorized'] as const) {
      const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
        .mockResolvedValue({ ok: false, reason })
      renderDetail({ read }, idA)
      expect(await screen.findByRole('alert')).toHaveTextContent(hiddenMessage)
      expect(read).toHaveBeenCalledExactlyOnceWith(idA)
      expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
      expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
      cleanup()
    }
  })

  it('treats explicit unsupported capability as unavailable with retry and no legacy fallback', async () => {
    const { client, fetch } = setupExact([
      { body: { code: 'PGRST202', message: 'private missing rpc' }, status: 404 },
      { body: [v2Row] },
    ])
    const user = userEvent.setup()
    renderDetail(client, idB)

    expect(await screen.findByRole('alert')).toHaveTextContent(unavailableMessage)
    expect(screen.queryByText(hiddenMessage)).not.toBeInTheDocument()
    expect(screen.queryByText(/private missing rpc/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(new URL(String(fetch.mock.calls[0][0])).pathname)
      .toBe('/rest/v1/rpc/checklist_inspection_history_v2')

    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url] of fetch.mock.calls) {
      expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_inspection_history_v2')
      expect(new URL(String(url)).searchParams.get('attempt_id')).toBe(`eq.${idB}`)
    }
    expect(screen.getByRole('region', { name: 'Auditoría' }))
      .toHaveTextContent('Auditoría desactivada.')
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })

  it('offers an explicit retry for an unavailable read and hides the failure while retrying', async () => {
    const retry = deferred<VersionedInspectionHistoryDetailResult>()
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unavailable' })
      .mockImplementationOnce(() => retry.promise)
    const user = userEvent.setup()
    renderDetail({ read }, idB)

    expect(await screen.findByRole('alert')).toHaveTextContent(unavailableMessage)
    expect(screen.queryByText(hiddenMessage)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))

    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenNthCalledWith(1, idB)
    expect(read).toHaveBeenNthCalledWith(2, idB)
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await act(async () => retry.resolve({ ok: true, data: v2Attempt }))
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(screen.getByText('No aplica')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })

  it('treats a rejected exact read as unavailable without exposing the failure', async () => {
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockRejectedValue(new Error('private transport detail'))
    renderDetail({ read }, idB)

    expect(await screen.findByRole('alert')).toHaveTextContent(unavailableMessage)
    expect(screen.queryByText(/private transport detail/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('hides a displayed attempt as soon as a different attempt is requested', async () => {
    const next = deferred<VersionedInspectionHistoryDetailResult>()
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: v1Attempt })
      .mockImplementationOnce(() => next.promise)
    const view = renderDetail({ read }, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail({ read }, idB)

    expect(read).toHaveBeenNthCalledWith(2, idB)
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')

    await act(async () => next.resolve({ ok: true, data: v2Attempt }))
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(screen.getByText('No aplica')).toBeInTheDocument()
  })

  it('ignores a late response for a previously requested attempt', async () => {
    const first = deferred<VersionedInspectionHistoryDetailResult>()
    const second = deferred<VersionedInspectionHistoryDetailResult>()
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
    const view = renderDetail({ read }, idA)
    view.rerenderDetail({ read }, idB)
    expect(read).toHaveBeenNthCalledWith(1, idA)
    expect(read).toHaveBeenNthCalledWith(2, idB)

    await act(async () => second.resolve({ ok: true, data: v1Variant(idB, 'Bodega') }))
    expect(await screen.findByRole('heading', { name: 'Bodega' })).toBeInTheDocument()
    expect(screen.getByText('Revisar Bodega')).toBeInTheDocument()

    await act(async () => first.resolve({ ok: true, data: v1Attempt }))
    expect(screen.getByRole('heading', { name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
  })

  it('shows loading instead of the previous result when returning to the same attempt after an invalid path', async () => {
    const returning = deferred<VersionedInspectionHistoryDetailResult>()
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: v1Attempt })
      .mockImplementationOnce(() => returning.promise)
    const client = { read }
    const view = renderDetail(client, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail(client, 'not-an-id')
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(hiddenMessage)
    expect(read).toHaveBeenCalledTimes(1)

    view.rerenderDetail(client, idA)
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenNthCalledWith(2, idA)
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')

    await act(async () => returning.resolve({
      ok: true,
      data: v1Variant(idA, 'Montacargas actualizado'),
    }))
    expect(await screen.findByRole('heading', { name: 'Montacargas actualizado' }))
      .toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
  })

  it('hides the attempt when returning to it while another is pending and ignores the late response', async () => {
    const otherPending = deferred<VersionedInspectionHistoryDetailResult>()
    const returning = deferred<VersionedInspectionHistoryDetailResult>()
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: v1Attempt })
      .mockImplementationOnce(() => otherPending.promise)
      .mockImplementationOnce(() => returning.promise)
    const client = { read }
    const view = renderDetail(client, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail(client, idB)
    expect(read).toHaveBeenNthCalledWith(2, idB)
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')

    view.rerenderDetail(client, idA)
    expect(read).toHaveBeenCalledTimes(3)
    expect(read).toHaveBeenNthCalledWith(3, idA)
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')

    await act(async () => otherPending.resolve({ ok: true, data: v2Attempt }))
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')

    await act(async () => returning.resolve({
      ok: true,
      data: v1Variant(idA, 'Montacargas renovado'),
    }))
    expect(await screen.findByRole('heading', { name: 'Montacargas renovado' }))
      .toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('clears a displayed attempt and ignores stale results when the detail service changes', async () => {
    const firstRead = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: v1Attempt })
    const secondPending = deferred<VersionedInspectionHistoryDetailResult>()
    const secondRead = vi.fn<VersionedInspectionHistoryDetailClient['read']>(
      () => secondPending.promise,
    )
    const view = renderDetail({ read: firstRead }, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail({ read: secondRead }, idA)
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')
    expect(secondRead).toHaveBeenCalledExactlyOnceWith(idA)

    await act(async () => secondPending.resolve({
      ok: true,
      data: v1Variant(idA, 'Nuevo servicio'),
    }))
    expect(await screen.findByRole('heading', { name: 'Nuevo servicio' })).toBeInTheDocument()

    const stalePending = deferred<VersionedInspectionHistoryDetailResult>()
    const staleRead = vi.fn<VersionedInspectionHistoryDetailClient['read']>(
      () => stalePending.promise,
    )
    const thirdPending = deferred<VersionedInspectionHistoryDetailResult>()
    const thirdRead = vi.fn<VersionedInspectionHistoryDetailClient['read']>(
      () => thirdPending.promise,
    )
    view.rerenderDetail({ read: staleRead }, idA)
    view.rerenderDetail({ read: thirdRead }, idA)
    await act(async () => thirdPending.resolve({
      ok: true,
      data: v1Variant(idA, 'Tercer servicio'),
    }))
    expect(await screen.findByRole('heading', { name: 'Tercer servicio' })).toBeInTheDocument()
    await act(async () => stalePending.resolve({
      ok: true,
      data: v1Variant(idA, 'Servicio atrasado'),
    }))
    expect(screen.getByRole('heading', { name: 'Tercer servicio' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Servicio atrasado' })).not.toBeInTheDocument()
  })

  it('stops showing an attempt and makes no read when the path becomes invalid', async () => {
    const read = vi.fn<VersionedInspectionHistoryDetailClient['read']>()
      .mockResolvedValue({ ok: true, data: v1Attempt })
    const view = renderDetail({ read }, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail({ read }, 'not-an-id')

    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(hiddenMessage)
    expect(read).toHaveBeenCalledTimes(1)
  })
})
