import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
  VersionedInspectionHistoryClient,
  VersionedInspectionHistoryResult,
} from '../api/versionedInspectionHistoryClient'
import type { VersionedAuditResult, VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import { VersionedInspectionHistoryPanel } from './VersionedInspectionHistoryPanel'

const worker = '44444444-4444-4444-8444-444444444444'
const otherWorker = '55555555-5555-4555-8555-555555555555'
const empty = { ok: true, data: [] } as const
const noResults = 'No hay inspecciones para los filtros seleccionados.'
const invalidMessage = 'Los filtros del enlace no son válidos. Corrígelos o límpialos para consultar el historial.'
const deniedMessage = 'No tienes permiso para consultar este historial.'
const unavailableMessage = 'No se pudo cargar el historial.'

const storedAnswers: readonly VersionedStoredAnswer[] = [
  {
    question_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    option_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    prompt: '¿Extintor vigente?',
    label: 'Conforme',
    outcome: 'favorable',
    credit: 'full',
    weight: 10,
    observation: null,
  },
  {
    question_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    option_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    prompt: 'Señalización',
    label: 'No aplica',
    outcome: 'not_applicable',
    credit: 'excluded',
    weight: 5,
    observation: 'Salida bloqueada',
  },
]

const storedAudit: VersionedAuditResult = {
  earned_points: 10,
  max_points: 15,
  passing_percent: 75,
  percentage: 66.66666666666667,
  verdict: 'failed',
}

function legacyAttempt(
  no: number,
  overrides: Partial<VersionedInspectionHistoryAttemptV1> = {},
): VersionedInspectionHistoryAttemptV1 {
  return {
    workerId: worker,
    assignmentId: '99999999-9999-4999-8999-999999999999',
    attemptId: `11111111-1111-4111-8111-11111111111${no}`,
    attemptNo: no,
    templateVersionId: '22222222-2222-4222-8222-222222222222',
    title: 'Montacargas',
    area: 'vehicles',
    version: 3,
    items: ['Baliza', 'Freno'],
    answers: no === 1
      ? [{ result: 'conforme', observation: null }, { result: 'no_conforme', observation: 'Ajustar freno' }]
      : [{ result: 'no_conforme', observation: 'Cambiar baliza' }, { result: 'conforme', observation: null }],
    status: 'submitted',
    submittedAt: no === 1 ? '2026-01-10T15:00:00Z' : '2026-07-10T15:00:00Z',
    answerSchema: 1,
    auditResult: null,
    ...overrides,
  }
}

function versionedAttempt(
  no: number,
  overrides: Partial<VersionedInspectionHistoryAttemptV2> = {},
): VersionedInspectionHistoryAttemptV2 {
  return {
    workerId: otherWorker,
    assignmentId: '99999999-9999-4999-8999-999999999998',
    attemptId: `33333333-3333-4333-8333-33333333333${no}`,
    attemptNo: no,
    templateVersionId: '44444444-4444-4444-8444-444444444445',
    title: 'Montacargas configurable',
    area: 'vehicles',
    version: 4,
    items: storedAnswers.map((answer) => answer.prompt),
    answers: storedAnswers,
    status: 'submitted',
    submittedAt: '2026-07-10T16:00:00Z',
    answerSchema: 2,
    auditResult: storedAudit,
    ...overrides,
  }
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function setDates(from: string, to: string) {
  change('Desde (fecha de Santiago)', from)
  change('Hasta (fecha de Santiago)', to)
}

const apply = () => screen.getByRole('button', { name: 'Aplicar filtros' })
const reset = () => screen.getByRole('button', { name: 'Restablecer' })

function renderPanel(client: VersionedInspectionHistoryClient, path = '/inspecciones') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <VersionedInspectionHistoryPanel client={client} />
    </MemoryRouter>,
  )
}

function LocationProbe() {
  const location = useLocation()
  const navigationType = useNavigationType()
  return (
    <p data-testid="location">
      {`${location.pathname}${location.search}${location.hash}|${navigationType}`}
    </p>
  )
}

function HistoryBack() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(-1)}>Volver atrás</button>
}

function renderPanelWithControls(client: VersionedInspectionHistoryClient, path = '/inspecciones') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <VersionedInspectionHistoryPanel client={client} />
      <LocationProbe />
      <HistoryBack />
    </MemoryRouter>,
  )
}

function summaryValue(label: string) {
  const summary = screen.getByRole('region', { name: 'Resumen del historial' })
  return within(summary).getByText(label, { selector: 'dt' }).nextElementSibling
}

function articleValue(article: HTMLElement, label: string) {
  return within(article).getByText(label, { selector: 'dt' }).nextElementSibling
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

describe('versioned administrator inspection history', () => {
  it.each([
    ['passed', 100, 'Aprobado', 'text-green-700', 'pi-check-circle'],
    ['failed', 66.67, 'No aprobado', 'text-red-700', 'pi-times-circle'],
  ] as const)('shows the %s verdict with a distinct color and icon', async (verdict, percentage, label, color, icon) => {
    const attempt = versionedAttempt(1, {
      auditResult: { ...storedAudit, percentage, verdict },
    })
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [attempt] })
    renderPanel({ list })

    const result = articleValue(await screen.findByRole('article'), 'Resultado')!
    expect(result).toHaveTextContent(label)
    expect(result).toHaveClass(color)
    expect(result.querySelector(`.pi.${icon}`)).toHaveAttribute('aria-hidden', 'true')
  })

  it('renders mixed chronological records with canonical links and stored audit only', async () => {
    const legacy = legacyAttempt(1)
    const versioned = versionedAttempt(2)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [versioned, legacy] })
    const read = vi.fn()
    const client = { list, read }
    const search = `?workerId=${worker}&area=vehicles&anio=2026`
    renderPanel(client, `/inspecciones${search}`)

    const articles = await screen.findAllByRole('article')
    expect(articles).toHaveLength(2)
    const first = within(articles[0])
    const second = within(articles[1])
    expect(first.getByRole('heading')).toHaveTextContent('Montacargas configurable · Vehículos · intento 2')
    expect(first.getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${versioned.attemptId}${search}`,
    )
    expect(first.getByText('Inspección configurable (esquema 2)')).toBeInTheDocument()
    expect(first.getByText('Versión de la plantilla: v4')).toBeInTheDocument()
    expect(first.getByText(`Autor: ${otherWorker}`)).toBeInTheDocument()
    expect(first.getByText(/Enviada: .*12:00.*Santiago/)).toBeInTheDocument()
    expect(articleValue(articles[0], 'Puntaje')).toHaveTextContent(/^10\s*\/\s*15$/)
    expect(articleValue(articles[0], 'Porcentaje obtenido')).toHaveTextContent(/^66,67\s*%$/)
    expect(articleValue(articles[0], 'Resultado')).toHaveTextContent(/^No aprobado$/)

    expect(second.getByRole('heading')).toHaveTextContent('Montacargas · Vehículos · intento 1')
    expect(second.getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${legacy.attemptId}${search}`,
    )
    expect(second.getByText('Versión de la plantilla: v3')).toBeInTheDocument()
    expect(second.getByText(`Autor: ${worker}`)).toBeInTheDocument()
    expect(second.queryByText('Auditoría desactivada.')).not.toBeInTheDocument()

    expect(screen.queryByText(/Extintor vigente/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Salida bloqueada/)).not.toBeInTheDocument()
    expect(screen.queryByText('No aplica')).not.toBeInTheDocument()
    expect(read).not.toHaveBeenCalled()
    expect(list).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles', workerId: worker })
  })

  it('calculates legacy compliance KPIs and activity strictly on v1 rows with mixed scope labeling', async () => {
    const legacy = legacyAttempt(1)
    const versioned = versionedAttempt(2, {
      auditResult: { ...storedAudit, earned_points: 15, percentage: 100, verdict: 'passed' },
    })
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [versioned, legacy] })
    renderPanel({ list })

    expect(await screen.findAllByRole('article')).toHaveLength(2)
    expect(summaryValue('Intentos')).toHaveTextContent(/^1$/)
    expect(summaryValue('Respuestas conformes')).toHaveTextContent(/^1$/)
    expect(summaryValue('Respuestas no conformes')).toHaveTextContent(/^1$/)
    expect(summaryValue('Conformidad de respuestas')).toHaveTextContent(/^50\s*%$/)
    const summary = screen.getByRole('region', { name: 'Resumen del historial' })
    expect(within(summary).getByText(/Solo inspecciones legacy \(esquema 1\)/)).toBeInTheDocument()
    expect(within(summary).getByText(/no se incluyen/)).toBeInTheDocument()

    const activity = screen.getByRole('figure', { name: 'Actividad de inspecciones' })
    expect(within(activity).getByText('10 de enero: 1 conforme, 1 no conforme')).toBeInTheDocument()
    expect(within(activity).queryByText(/10 de julio/)).not.toBeInTheDocument()
    const latest = screen.getByRole('region', { name: 'Últimas inspecciones' })
    expect(within(latest).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      `/inspecciones/${versioned.attemptId}`,
      `/inspecciones/${legacy.attemptId}`,
    ])
    expect(within(screen.getAllByRole('article')[0]).getByText('Aprobado')).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('preserves the legacy-only summary and card behavior without mixed scope copy', async () => {
    const legacy = legacyAttempt(1)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [legacy] })
    renderPanel({ list })

    const article = await screen.findByRole('article')
    expect(summaryValue('Intentos')).toHaveTextContent(/^1$/)
    expect(summaryValue('Conformidad de respuestas')).toHaveTextContent(/^50\s*%$/)
    expect(screen.getByText('Calculado sobre los resultados mostrados, no sobre el total de asignaciones.'))
      .toBeInTheDocument()
    expect(screen.queryByText(/Solo inspecciones legacy/)).not.toBeInTheDocument()
    expect(within(article).getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${legacy.attemptId}`,
    )
    expect(within(article).queryByText('Inspección configurable (esquema 2)')).not.toBeInTheDocument()
  })

  it('shows v2-only rows with stored audit absence and without legacy compliance zeroes', async () => {
    const disabled = versionedAttempt(2, { auditResult: null })
    const unscored = versionedAttempt(3, {
      attemptId: '33333333-3333-4333-8333-333333333333',
      attemptNo: 3,
      title: 'Sin puntaje',
      auditResult: {
        earned_points: 0,
        max_points: 0,
        passing_percent: 80,
        percentage: null,
        verdict: null,
      },
    })
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [unscored, disabled] })
    renderPanel({ list })

    const articles = await screen.findAllByRole('article')
    expect(articles).toHaveLength(2)
    expect(within(articles[0]).getByText('Sin puntaje · Vehículos · intento 3')).toBeInTheDocument()
    expect(articleValue(articles[0], 'Puntaje')).toHaveTextContent(/^0\s*\/\s*0$/)
    expect(articleValue(articles[0], 'Porcentaje obtenido')).toHaveTextContent(/^Sin porcentaje$/)
    const result = articleValue(articles[0], 'Resultado')!
    expect(result).toHaveTextContent(/^Sin veredicto$/)
    expect(result).toHaveClass('text-slate-950')
    expect(result.querySelector('.pi')).not.toBeInTheDocument()
    expect(within(articles[1]).getByText('Auditoría desactivada.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()
    expect(screen.queryByText('Intentos')).not.toBeInTheDocument()
    expect(screen.getByText(/no tienen indicadores de conformidad legacy/)).toBeInTheDocument()
    expect(screen.queryByText(noResults)).not.toBeInTheDocument()
  })

  it('restores direct-link filters, applies canonical URL changes and restores query on browser back', async () => {
    const search = `?area=vehicles&workerId=${worker}&fromDate=2026-04-04&toDate=2026-04-04&extra=1`
    const legacy = legacyAttempt(1)
    const versioned = versionedAttempt(2)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [versioned, legacy] })
      .mockResolvedValueOnce({ ok: true, data: [legacy] })
      .mockResolvedValueOnce({ ok: true, data: [versioned, legacy] })
    const user = userEvent.setup()
    renderPanelWithControls({ list }, `/inspecciones${search}`)

    expect(await screen.findAllByRole('article')).toHaveLength(2)
    expect(screen.getByLabelText('Área')).toHaveValue('vehicles')
    expect(screen.getByLabelText('Trabajador')).toHaveValue(worker)
    expect(screen.getByLabelText('Desde (fecha de Santiago)')).toHaveValue('2026-04-04')
    expect(screen.getByLabelText('Hasta (fecha de Santiago)')).toHaveValue('2026-04-04')
    expect(list).toHaveBeenCalledExactlyOnceWith({
      area: 'vehicles',
      workerId: worker,
      from: '2026-04-04T03:00:00.000Z',
      to: '2026-04-05T04:00:00.000Z',
    })
    expect(within(screen.getAllByRole('article')[0]).getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${versioned.attemptId}${search}`,
    )

    const nextSearch = `?area=premises&workerId=${worker}&fromDate=2026-01-10&toDate=2026-01-11`
    change('Área', 'premises')
    setDates('2026-01-10', '2026-01-11')
    expect(screen.getByTestId('location')).toHaveTextContent(`/inspecciones${search}|POP`)
    expect(list).toHaveBeenCalledTimes(1)
    await user.click(apply())
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(
      `/inspecciones${nextSearch}|PUSH`,
    ))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    expect(list).toHaveBeenNthCalledWith(2, {
      area: 'premises',
      workerId: worker,
      from: '2026-01-10T03:00:00.000Z',
      to: '2026-01-12T03:00:00.000Z',
    })

    change('Área', 'vehicles')
    await user.click(screen.getByRole('button', { name: 'Volver atrás' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(
      `/inspecciones${search}|POP`,
    ))
    expect(screen.getByLabelText('Área')).toHaveValue('vehicles')
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    expect(list).toHaveBeenNthCalledWith(3, {
      area: 'vehicles',
      workerId: worker,
      from: '2026-04-04T03:00:00.000Z',
      to: '2026-04-05T04:00:00.000Z',
    })
  })

  it('keeps worker options from both lanes after an unfiltered read and resets to the default URL', async () => {
    const legacy = legacyAttempt(1)
    const versioned = versionedAttempt(2)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [versioned, legacy] })
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({ ok: true, data: [versioned, legacy] })
    const user = userEvent.setup()
    renderPanelWithControls({ list })

    expect(await screen.findAllByRole('article')).toHaveLength(2)
    expect(screen.getByRole('option', { name: worker })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: otherWorker })).toBeInTheDocument()
    change('Trabajador', worker)
    await user.click(apply())
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    await user.click(reset())
    expect(await screen.findAllByRole('article')).toHaveLength(2)
    expect(screen.getByTestId('location')).toHaveTextContent('/inspecciones|PUSH')
    expect(screen.getByLabelText('Trabajador')).toHaveValue('')
    expect(list).toHaveBeenCalledTimes(3)
    expect(list).toHaveBeenLastCalledWith({})
  })

  it('rejects invalid known filters without listing until the URL is cleared', async () => {
    const list = vi.fn<VersionedInspectionHistoryClient['list']>().mockResolvedValue(empty)
    const user = userEvent.setup()
    renderPanel({ list }, '/inspecciones?area=unknown')
    expect(await screen.findByRole('alert')).toHaveTextContent(invalidMessage)
    expect(list).not.toHaveBeenCalled()
    expect(screen.queryByRole('form', { name: 'Filtros del historial' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it.each([
    ['?area=', invalidMessage],
    ['?workerId=not-a-uuid', invalidMessage],
    [`?workerId=${worker}&workerId=${worker}`, invalidMessage],
    ['?fromDate=2026-02-30', 'Ingresa fechas válidas.'],
    ['?fromDate=2026-09-07&toDate=2026-09-06', 'La fecha desde no puede ser posterior a la fecha hasta.'],
  ])('rejects invalid known query %s without requests', async (query, message) => {
    const list = vi.fn<VersionedInspectionHistoryClient['list']>().mockResolvedValue(empty)
    renderPanel({ list }, `/inspecciones${query}`)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(list).not.toHaveBeenCalled()
  })

  it('keeps invalid drafts local with text errors and no extra request', async () => {
    const list = vi.fn<VersionedInspectionHistoryClient['list']>().mockResolvedValue(empty)
    const user = userEvent.setup()
    renderPanelWithControls({ list })
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    setDates('2026-09-07', '2026-09-06')
    await user.click(apply())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La fecha desde no puede ser posterior a la fecha hasta.',
    )
    expect(list).toHaveBeenCalledExactlyOnceWith({})
    expect(screen.getByTestId('location')).toHaveTextContent('/inspecciones|POP')
    expect(screen.getByLabelText('Desde (fecha de Santiago)')).toHaveValue('2026-09-07')
    expect(screen.getByLabelText('Hasta (fecha de Santiago)')).toHaveValue('2026-09-06')

    change('Desde (fecha de Santiago)', '2026-09-06')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows loading while pending, hides stale rows on a new filter, and enables controls afterwards', async () => {
    const next = deferred<VersionedInspectionHistoryResult>()
    const legacy = legacyAttempt(1)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [legacy] })
      .mockImplementationOnce(() => next.promise)
    const user = userEvent.setup()
    renderPanel({ list })
    expect(await screen.findByRole('article')).toBeInTheDocument()
    change('Área', 'vehicles')
    await user.click(apply())
    expect(screen.getByRole('status')).toHaveTextContent('Cargando historial')
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(apply()).toBeDisabled()
    await act(async () => next.resolve(empty))
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(apply()).toBeEnabled()
  })

  it('clears private details and worker options on denial and retries unavailable or unsupported reads', async () => {
    const legacy = legacyAttempt(1)
    const versioned = versionedAttempt(2)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [versioned, legacy] })
      .mockResolvedValueOnce({ ok: false, reason: 'unauthorized', message: 'private denial' })
      .mockRejectedValueOnce(new Error('private failure'))
      .mockResolvedValueOnce(empty)
    const user = userEvent.setup()
    renderPanel({ list })
    expect(await screen.findAllByRole('article')).toHaveLength(2)
    change('Trabajador', worker)
    await user.click(apply())
    expect(await screen.findByRole('alert')).toHaveTextContent(deniedMessage)
    expect(list).toHaveBeenNthCalledWith(2, { workerId: worker })
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: worker })).not.toBeInTheDocument()
    expect(screen.queryByText('private denial')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()

    await user.click(reset())
    expect(await screen.findByRole('alert')).toHaveTextContent(unavailableMessage)
    expect(screen.queryByText('private failure')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(4)
    expect(list).toHaveBeenNthCalledWith(3, {})
    expect(list).toHaveBeenNthCalledWith(4, {})
  })

  it('treats explicit unsupported capability as unavailable with retry and no legacy fallback', async () => {
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValueOnce({
        ok: false,
        reason: 'unsupported',
        message: 'private missing rpc',
      })
      .mockResolvedValueOnce(empty)
    const user = userEvent.setup()
    renderPanel({ list })

    expect(await screen.findByRole('alert')).toHaveTextContent(unavailableMessage)
    expect(screen.queryByText(/private missing rpc/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenNthCalledWith(1, {})
    expect(list).toHaveBeenNthCalledWith(2, {})
  })

  it('redirects a legacy attempt hash to the canonical detail URL with replace and current search', async () => {
    const target = legacyAttempt(1)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
    render(
      <MemoryRouter initialEntries={[
        `/inspecciones?workerId=${worker}&area=vehicles#inspection-attempt-${target.attemptId}`,
      ]}>
        <Routes>
          <Route path="/inspecciones" element={<VersionedInspectionHistoryPanel client={{ list }} />} />
          <Route path="/inspecciones/:attemptId" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/inspecciones/${target.attemptId}?workerId=${worker}&area=vehicles|REPLACE`,
    )
    expect(list).not.toHaveBeenCalled()
  })

  it('does not repeat a read when applying the same filter in canonical order', async () => {
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [versionedAttempt(2)] })
    const user = userEvent.setup()
    renderPanelWithControls({ list }, `/inspecciones?workerId=${worker}&area=vehicles`)
    expect(await screen.findAllByRole('article')).toHaveLength(1)
    expect(list).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles', workerId: worker })
    await user.click(apply())
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(
      `/inspecciones?area=vehicles&workerId=${worker}|PUSH`,
    ))
    expect(list).toHaveBeenCalledTimes(1)
  })
})
