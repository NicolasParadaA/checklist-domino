import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { historyDateBounds } from '../model/historyCalendar'
import { InspectionHistoryPanel } from './InspectionHistoryPanel'
import type { InspectionHistoryAttempt, InspectionHistoryClient, InspectionHistoryResult } from '../api/inspectionHistoryClient'

const worker = '44444444-4444-4444-8444-444444444444'
const retiredWorker = '55555555-5555-4555-8555-555555555555'
const empty = { ok: true, data: [] } as const
const attempt = (no: number, workerId = worker): InspectionHistoryAttempt => ({
  workerId, assignmentId: '99999999-9999-4999-8999-999999999999',
  attemptId: `11111111-1111-4111-8111-11111111111${no}`, attemptNo: no,
  templateVersionId: '22222222-2222-4222-8222-222222222222',
  title: 'Montacargas', area: 'vehicles', version: 3, items: ['Baliza', 'Freno'],
  answers: no === 1
    ? [{ result: 'conforme', observation: null }, { result: 'no_conforme', observation: 'Ajustar freno' }]
    : [{ result: 'no_conforme', observation: 'Cambiar baliza' }, { result: 'conforme', observation: null }],
  status: 'submitted', submittedAt: no === 1 ? '2026-01-10T15:00:00Z' : '2026-07-10T15:00:00Z',
})
const noResults = 'No hay inspecciones para los filtros seleccionados.'
const invalidMessage = 'Los filtros del enlace no son válidos. Corrígelos o límpialos para consultar el historial.'

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function setDates(from: string, to: string) {
  change('Desde (fecha de Santiago)', from)
  change('Hasta (fecha de Santiago)', to)
}

const apply = () => screen.getByRole('button', { name: 'Aplicar filtros' })
const reset = () => screen.getByRole('button', { name: 'Restablecer' })

function renderPanel(client: InspectionHistoryClient, path = '/inspecciones') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <InspectionHistoryPanel client={client} />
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

function renderPanelWithControls(client: InspectionHistoryClient, path = '/inspecciones') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <InspectionHistoryPanel client={client} />
      <LocationProbe />
      <HistoryBack />
    </MemoryRouter>,
  )
}

describe('administrator inspection history', () => {
  it('keeps both same-assignment snapshots as summary-only clickable articles with current search', async () => {
    const firstAttempt = attempt(1)
    const secondAttempt = attempt(2)
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue({
      ok: true, data: [secondAttempt, firstAttempt],
    })
    renderPanel({ list }, `/inspecciones?workerId=${worker}&area=vehicles`)
    const articles = await screen.findAllByRole('article')
    expect(articles).toHaveLength(2)
    const second = within(articles[0])
    const first = within(articles[1])
    expect(second.getByRole('heading')).toHaveTextContent('intento 2')
    expect(second.getByRole('link')).toHaveAttribute(
      'href',
      `/inspecciones/${secondAttempt.attemptId}?workerId=${worker}&area=vehicles`,
    )
    expect(second.getByText('Versión de la plantilla: v3')).toBeInTheDocument()
    expect(second.getByText(`Autor: ${worker}`)).toBeInTheDocument()
    expect(second.getByText(/Enviada: .*11:00.*Santiago/)).toBeInTheDocument()
    expect(first.getByRole('heading')).toHaveTextContent('intento 1')
    expect(first.getByRole('link')).toHaveAttribute(
      'href',
      `/inspecciones/${firstAttempt.attemptId}?workerId=${worker}&area=vehicles`,
    )
    expect(first.getByText('Versión de la plantilla: v3')).toBeInTheDocument()
    expect(first.getByText(`Autor: ${worker}`)).toBeInTheDocument()
    expect(first.getByText(/Enviada: .*12:00.*Santiago/)).toBeInTheDocument()
    expect(screen.queryByText(/Cambiar baliza/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    expect(second.queryByText(/Conforme/)).not.toBeInTheDocument()
    expect(first.queryByText(/Conforme/)).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles', workerId: worker })
  })

  it('summarizes only the loaded attempts and their evaluated responses without another read', async () => {
    const other = { ...attempt(2, retiredWorker), items: ['Batería'], answers: [{ result: 'no_conforme', observation: 'Revisar' }] } as const
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [attempt(1), other] })
      .mockResolvedValueOnce({ ok: true, data: [other] })
      .mockResolvedValueOnce(empty)
    const user = userEvent.setup()
    renderPanel({ list })
    const summary = await screen.findByRole('region', { name: 'Resumen del historial' })
    const value = (label: string) => within(summary).getByText(label, { selector: 'dt' }).nextElementSibling
    expect(value('Intentos')).toHaveTextContent(/^2$/)
    expect(value('Respuestas conformes')).toHaveTextContent(/^1$/)
    expect(value('Respuestas no conformes')).toHaveTextContent(/^2$/)
    expect(value('Conformidad de respuestas')).toHaveTextContent(/^33,3\s*%$/)
    expect(list).toHaveBeenCalledExactlyOnceWith({})

    change('Trabajador', retiredWorker)
    await user.click(apply())
    const filteredSummary = await screen.findByRole('region', { name: 'Resumen del historial' })
    expect(within(filteredSummary).getByText('Intentos').nextElementSibling).toHaveTextContent(/^1$/)
    expect(within(filteredSummary).getByText('Conformidad de respuestas').nextElementSibling).toHaveTextContent(/^0\s*%$/)
    expect(list).toHaveBeenNthCalledWith(2, { workerId: retiredWorker })

    await user.click(reset())
    expect(await screen.findByText('Sin respuestas evaluadas')).toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(3)
    expect(list).toHaveBeenLastCalledWith({})
  })

  it('charts the loaded answers by Santiago day and links the displayed recent attempts canonically', async () => {
    const beforeMidnight = { ...attempt(1), submittedAt: '2026-07-11T03:50:00Z' }
    const afterMidnight = { ...attempt(2), submittedAt: '2026-07-11T04:10:00Z' }
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [afterMidnight, beforeMidnight] })
      .mockResolvedValueOnce(empty)
    const user = userEvent.setup()
    renderPanel({ list }, '/inspecciones?area=vehicles')
    const activity = await screen.findByRole('figure', { name: 'Actividad de inspecciones' })
    expect(within(activity).getByText('10 de julio: 1 conforme, 1 no conforme')).toBeInTheDocument()
    expect(within(activity).getByText('11 de julio: 1 conforme, 1 no conforme')).toBeInTheDocument()
    const latest = screen.getByRole('region', { name: 'Últimas inspecciones' })
    const links = within(latest).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      [afterMidnight, beforeMidnight].map(({ attemptId }) => `/inspecciones/${attemptId}?area=vehicles`),
    )
    expect(list).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles' })
    await user.click(reset())
    expect(await screen.findByText('No hay respuestas para graficar.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Últimas inspecciones' })).queryByRole('link')).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('redirects a legacy attempt hash to the canonical detail URL with replace and current search', async () => {
    const target = attempt(1)
    const list = vi.fn<InspectionHistoryClient['list']>()
    render(
      <MemoryRouter initialEntries={[
        `/inspecciones?workerId=${worker}&area=vehicles#inspection-attempt-${target.attemptId}`,
      ]}>
        <Routes>
          <Route path="/inspecciones" element={<InspectionHistoryPanel client={{ list }} />} />
          <Route path="/inspecciones/:attemptId" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/inspecciones/${target.attemptId}?workerId=${worker}&area=vehicles|REPLACE`,
    )
    expect(list).not.toHaveBeenCalled()
  })

  it.each(['#inspection-attempt-not-an-id', `#inspection-attempt-${worker}x`, `#other-${worker}`])(
    'ignores invalid or unrelated legacy hash %s', async (hash) => {
      const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue(empty)
      render(
        <MemoryRouter initialEntries={[`/inspecciones?area=vehicles${hash}`]}>
          <Routes>
            <Route path="/inspecciones" element={<InspectionHistoryPanel client={{ list }} />} />
            <Route path="/inspecciones/:attemptId" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      )
      expect(await screen.findByText(noResults)).toBeInTheDocument()
      expect(screen.queryByTestId('location')).not.toBeInTheDocument()
      expect(screen.getByRole('form', { name: 'Filtros del historial' })).toBeInTheDocument()
      expect(list).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles' })
    },
  )

  it('applies explicit filters, retains historical workers, and resets to an unfiltered read', async () => {
    const unfiltered = { ok: true, data: [attempt(1), attempt(2, retiredWorker)] } as const
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValueOnce(unfiltered).mockResolvedValueOnce(empty).mockResolvedValueOnce(unfiltered)
    const user = userEvent.setup()
    renderPanel({ list })
    expect(await screen.findAllByRole('article')).toHaveLength(2)
    const checkDefaultLabels = () => {
      expect(screen.getByLabelText('Área')).toHaveDisplayValue('Todas las áreas')
      expect(screen.getByLabelText('Trabajador')).toHaveDisplayValue('Todos los trabajadores')
      for (const label of ['Área', 'Trabajador']) {
        const select = screen.getByRole('combobox', { name: label })
        const caption = screen.getByText(label, { selector: 'label' })
        expect(caption).toHaveAttribute('for', select.id)
        expect(caption.nextElementSibling).toBe(select)
      }
    }
    checkDefaultLabels()
    change('Área', 'vehicles')
    change('Trabajador', retiredWorker)
    setDates('2026-01-10', '')
    expect(list).toHaveBeenCalledTimes(1)
    await user.click(apply())
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(list).toHaveBeenNthCalledWith(2, {
      area: 'vehicles', from: '2026-01-10T03:00:00.000Z', workerId: retiredWorker,
    })
    expect(screen.getByRole('option', { name: retiredWorker })).toBeInTheDocument()
    await user.click(reset())
    expect(await screen.findAllByRole('article')).toHaveLength(2)
    expect(screen.getByLabelText('Trabajador')).toHaveValue('')
    checkDefaultLabels()
    expect(list).toHaveBeenNthCalledWith(3, {})
  })

  it.each([
    ['2026-04-04', '2026-04-04T03:00:00.000Z', '2026-04-05T04:00:00.000Z'],
    ['2026-09-06', '2026-09-06T04:00:00.000Z', '2026-09-07T03:00:00.000Z'],
  ])('queries the entire inclusive Santiago day %s across the clock change', async (day, from, to) => {
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue(empty)
    const user = userEvent.setup()
    renderPanel({ list })
    await screen.findByText(noResults)
    setDates(day, day)
    await user.click(apply())
    await screen.findByText(noResults)
    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenLastCalledWith({ from, to })
  })

  it('announces loading, then empty results, and refuses a reversed range without reading again', async () => {
    let finish!: (value: InspectionHistoryResult) => void
    const list = vi.fn<InspectionHistoryClient['list']>(() => new Promise((resolve) => { finish = resolve }))
    const user = userEvent.setup()
    renderPanel({ list })
    expect(screen.getByRole('status')).toHaveTextContent('Cargando historial')
    expect(apply()).toBeDisabled()
    await act(async () => { finish(empty) })
    expect(await screen.findByRole('status')).toHaveTextContent(noResults)
    setDates('2026-09-07', '2026-09-06')
    await user.click(apply())
    expect(await screen.findByRole('alert')).toHaveTextContent('La fecha desde no puede ser posterior a la fecha hasta.')
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('clears private details and worker options on denial, and lets an unavailable read be retried', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [attempt(1)] })
      .mockResolvedValueOnce({ ok: false, reason: 'unauthorized', message: 'private denial' })
      .mockRejectedValueOnce(new Error('private failure'))
      .mockResolvedValueOnce(empty)
    const user = userEvent.setup()
    renderPanel({ list })
    expect(await screen.findByRole('article')).toBeInTheDocument()
    change('Trabajador', worker)
    await user.click(apply())
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para consultar este historial.')
    expect(list).toHaveBeenNthCalledWith(2, { workerId: worker })
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: worker })).not.toBeInTheDocument()
    expect(screen.queryByText('private denial')).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(2)
    await user.click(reset())
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el historial.')
    expect(screen.queryByText('private failure')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(list).toHaveBeenNthCalledWith(3, {})
    expect(list).toHaveBeenNthCalledWith(4, {})
  })

  it('keeps unsaved drafts local and applies filters into the URL with filtered summary and links', async () => {
    const filteredAttempt = attempt(1)
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [attempt(1), attempt(2)] })
      .mockResolvedValueOnce({ ok: true, data: [filteredAttempt] })
    const user = userEvent.setup()
    renderPanelWithControls({ list })
    expect(await screen.findAllByRole('article')).toHaveLength(2)
    expect(screen.getByTestId('location')).toHaveTextContent('/inspecciones|POP')

    change('Área', 'vehicles')
    change('Trabajador', worker)
    setDates('2026-01-10', '2026-01-11')
    expect(screen.getByTestId('location')).toHaveTextContent('/inspecciones|POP')
    expect(list).toHaveBeenCalledExactlyOnceWith({})
    expect(screen.getByLabelText('Área')).toHaveValue('vehicles')
    expect(screen.getByLabelText('Trabajador')).toHaveValue(worker)
    expect(screen.getByLabelText('Desde (fecha de Santiago)')).toHaveValue('2026-01-10')
    expect(screen.getByLabelText('Hasta (fecha de Santiago)')).toHaveValue('2026-01-11')

    await user.click(apply())
    const search = `?area=vehicles&workerId=${worker}&fromDate=2026-01-10&toDate=2026-01-11`
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(`/inspecciones${search}|PUSH`))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    expect(list).toHaveBeenNthCalledWith(2, {
      area: 'vehicles',
      from: '2026-01-10T03:00:00.000Z',
      to: '2026-01-12T03:00:00.000Z',
      workerId: worker,
    })
    const article = await screen.findByRole('article')
    expect(within(article).getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${filteredAttempt.attemptId}${search}`,
    )
    const latest = screen.getByRole('region', { name: 'Últimas inspecciones' })
    expect(within(latest).getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${filteredAttempt.attemptId}${search}`,
    )
    const summary = screen.getByRole('region', { name: 'Resumen del historial' })
    expect(within(summary).getByText('Intentos').nextElementSibling).toHaveTextContent(/^1$/)

    change('Área', 'premises')
    expect(screen.getByTestId('location')).toHaveTextContent(`/inspecciones${search}|PUSH`)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('restores direct-link filters, resets to the default URL, and restores the query on browser back', async () => {
    const search = `?area=vehicles&workerId=${worker}&fromDate=2026-04-04&toDate=2026-04-04`
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [attempt(1)] })
      .mockResolvedValueOnce({ ok: true, data: [attempt(1), attempt(2)] })
      .mockResolvedValueOnce({ ok: true, data: [attempt(1)] })
    const user = userEvent.setup()
    renderPanelWithControls({ list }, `/inspecciones${search}`)
    expect(await screen.findByRole('article')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(`/inspecciones${search}|POP`)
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
    const article = screen.getByRole('article')
    expect(within(article).getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${attempt(1).attemptId}${search}`,
    )
    expect(within(screen.getByRole('region', { name: 'Últimas inspecciones' })).getByRole('link'))
      .toHaveAttribute('href', `/inspecciones/${attempt(1).attemptId}${search}`)

    await user.click(reset())
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/inspecciones|PUSH'))
    expect(await screen.findAllByRole('article')).toHaveLength(2)
    expect(list).toHaveBeenNthCalledWith(2, {})
    expect(screen.getByLabelText('Área')).toHaveValue('')
    expect(screen.getByLabelText('Trabajador')).toHaveValue('')
    expect(screen.getByLabelText('Desde (fecha de Santiago)')).toHaveValue('')
    expect(screen.getByLabelText('Hasta (fecha de Santiago)')).toHaveValue('')

    change('Área', 'premises')
    await user.click(screen.getByRole('button', { name: 'Volver atrás' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(`/inspecciones${search}|POP`))
    expect(screen.getByLabelText('Área')).toHaveValue('vehicles')
    expect(screen.getByLabelText('Trabajador')).toHaveValue(worker)
    expect(screen.getByLabelText('Desde (fecha de Santiago)')).toHaveValue('2026-04-04')
    expect(screen.getByLabelText('Hasta (fecha de Santiago)')).toHaveValue('2026-04-04')
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    expect(list).toHaveBeenNthCalledWith(3, {
      area: 'vehicles',
      workerId: worker,
      from: '2026-04-04T03:00:00.000Z',
      to: '2026-04-05T04:00:00.000Z',
    })
  })

  it('keeps the selected worker option on a filtered initial load without a roster', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue({ ok: true, data: [attempt(1)] })
    renderPanel({ list }, `/inspecciones?workerId=${retiredWorker}`)
    expect(await screen.findByRole('article')).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({ workerId: retiredWorker })
    expect(screen.getByLabelText('Trabajador')).toHaveValue(retiredWorker)
    expect(screen.getByRole('option', { name: retiredWorker })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: worker })).not.toBeInTheDocument()
  })

  it('ignores unknown params without sending them and preserves the search on links', async () => {
    const search = '?anio=2026&area=vehicles'
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue({ ok: true, data: [attempt(1)] })
    renderPanel({ list }, `/inspecciones${search}`)
    expect(await screen.findByRole('article')).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles' })
    const article = screen.getByRole('article')
    expect(within(article).getByRole('link')).toHaveAttribute(
      'href', `/inspecciones/${attempt(1).attemptId}${search}`,
    )
    expect(within(screen.getByRole('region', { name: 'Últimas inspecciones' })).getByRole('link'))
      .toHaveAttribute('href', `/inspecciones/${attempt(1).attemptId}${search}`)
  })

  it.each([
    ['?area=unknown', invalidMessage],
    ['?area=', invalidMessage],
    ['?workerId=not-a-uuid', invalidMessage],
    [`?workerId=${worker}&workerId=${worker}`, invalidMessage],
    ['?area=vehicles&area=premises', invalidMessage],
    ['?fromDate=2026-04-04&fromDate=2026-04-04', invalidMessage],
    ['?fromDate=2026-02-30', 'Ingresa fechas válidas.'],
    ['?fromDate=', 'Ingresa fechas válidas.'],
    ['?fromDate=2026-09-07&toDate=2026-09-06', 'La fecha desde no puede ser posterior a la fecha hasta.'],
  ])('rejects invalid query %s without listing until the settings are cleared', async (query, message) => {
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue(empty)
    const user = userEvent.setup()
    renderPanel({ list }, `/inspecciones${query}`)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(list).not.toHaveBeenCalled()
    expect(screen.queryByRole('form', { name: 'Filtros del historial' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('does not repeat a read when applying the same filter in canonical order', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue({ ok: true, data: [attempt(1)] })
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

  it('clears an unsaved draft on reset without another list read', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue(empty)
    const user = userEvent.setup()
    renderPanel({ list })
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    change('Área', 'vehicles')
    await user.click(reset())
    expect(screen.getByLabelText('Área')).toHaveValue('')
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('rejects an impossible civil date instead of normalizing it to the next month', () => {
    expect(historyDateBounds('2026-02-30', '')).toEqual({ ok: false, message: 'Ingresa fechas válidas.' })
  })
})
