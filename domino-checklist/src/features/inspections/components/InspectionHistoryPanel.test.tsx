import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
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

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function setDates(from: string, to: string) {
  change('Desde (fecha de Santiago)', from)
  change('Hasta (fecha de Santiago)', to)
}

const apply = () => screen.getByRole('button', { name: 'Aplicar filtros' })
const reset = () => screen.getByRole('button', { name: 'Restablecer' })

function renderPanel(client: InspectionHistoryClient, path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <InspectionHistoryPanel client={client} />
    </MemoryRouter>,
  )
}

describe('administrator inspection history', () => {
  it('keeps both same-assignment snapshots in order and displays Santiago time and original details', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue({
      ok: true, data: [attempt(2), attempt(1)],
    })
    renderPanel({ list })
    const articles = await screen.findAllByRole('article')
    expect(articles).toHaveLength(2)
    const second = within(articles[0])
    const first = within(articles[1])
    expect(second.getByRole('heading')).toHaveTextContent('intento 2')
    expect(second.getByText('Freno: Conforme')).toBeInTheDocument()
    expect(second.getByText('Observación: Cambiar baliza')).toBeInTheDocument()
    expect(second.getByText(/Enviada: .*11:00.*Santiago/)).toBeInTheDocument()
    expect(first.getByRole('heading')).toHaveTextContent('intento 1')
    expect(first.getByText('Versión de la plantilla: v3')).toBeInTheDocument()
    expect(first.getByText(`Autor: ${worker}`)).toBeInTheDocument()
    expect(first.getByText('Freno: No conforme')).toBeInTheDocument()
    expect(first.getByText('Observación: Ajustar freno')).toBeInTheDocument()
    expect(first.getByText(/Enviada: .*12:00.*Santiago/)).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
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

  it('charts the loaded answers by Santiago day and links the displayed recent attempts', async () => {
    const beforeMidnight = { ...attempt(1), submittedAt: '2026-07-11T03:50:00Z' }
    const afterMidnight = { ...attempt(2), submittedAt: '2026-07-11T04:10:00Z' }
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [afterMidnight, beforeMidnight] })
      .mockResolvedValueOnce(empty)
    renderPanel({ list })
    const activity = await screen.findByRole('figure', { name: 'Actividad de inspecciones' })
    expect(within(activity).getByText('10 de julio: 1 conforme, 1 no conforme')).toBeInTheDocument()
    expect(within(activity).getByText('11 de julio: 1 conforme, 1 no conforme')).toBeInTheDocument()
    const latest = screen.getByRole('region', { name: 'Últimas inspecciones' })
    const links = within(latest).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      [afterMidnight, beforeMidnight].map(({ attemptId }) => `/inspecciones#inspection-attempt-${attemptId}`),
    )
    expect(links[0]).toHaveAttribute('href', `/inspecciones#inspection-attempt-${afterMidnight.attemptId}`)
    const articles = screen.getAllByRole('article')
    expect(document.getElementById(`inspection-attempt-${afterMidnight.attemptId}`)).toBe(articles[0])
    await userEvent.click(links[0])
    expect(articles[0]).toHaveFocus()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
    await userEvent.click(reset())
    expect(await screen.findByText('No hay respuestas para graficar.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Últimas inspecciones' })).queryByRole('link')).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('focuses the requested attempt after opening its inspection deep link', async () => {
    const target = attempt(1)
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue({ ok: true, data: [attempt(2), target] })
    renderPanel({ list }, `/inspecciones#inspection-attempt-${target.attemptId}`)
    await waitFor(() => expect(document.getElementById(`inspection-attempt-${target.attemptId}`)).toHaveFocus())
  })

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
    await user.click(reset())
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el historial.')
    expect(screen.queryByText('private failure')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText(noResults)).toBeInTheDocument()
    expect(list).toHaveBeenNthCalledWith(3, {})
    expect(list).toHaveBeenNthCalledWith(4, {})
  })

  it('rejects an impossible civil date instead of normalizing it to the next month', () => {
    expect(historyDateBounds('2026-02-30', '')).toEqual({ ok: false, message: 'Ingresa fechas válidas.' })
  })
})
