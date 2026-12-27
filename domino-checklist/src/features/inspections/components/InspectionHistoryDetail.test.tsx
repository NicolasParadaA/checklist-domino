import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  InspectionHistoryAttempt,
  InspectionHistoryDetailClient,
  InspectionHistoryDetailResult,
} from '../api/inspectionHistoryClient'
import { InspectionHistoryDetail } from './InspectionHistoryDetail'

const worker = '44444444-4444-4444-8444-444444444444'
const idA = '11111111-1111-4111-8111-111111111111'
const idB = '22222222-2222-4222-8222-222222222222'
const hiddenMessage = 'No se pudo mostrar la inspección.'
const unavailableMessage = 'No se pudo cargar la inspección.'

const attempt: InspectionHistoryAttempt = {
  workerId: worker,
  assignmentId: '99999999-9999-4999-8999-999999999999',
  attemptId: idA,
  attemptNo: 1,
  templateVersionId: '55555555-5555-4555-8555-555555555555',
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
}

function variant(attemptId: string, title: string): InspectionHistoryAttempt {
  return {
    ...attempt,
    attemptId,
    title,
    items: ['Puerta'],
    answers: [{ result: 'no_conforme', observation: `Revisar ${title}` }],
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

function renderDetail(
  client: InspectionHistoryDetailClient,
  attemptId = idA,
  entry = `/inspecciones/${attemptId}`,
) {
  const tree = (nextClient: InspectionHistoryDetailClient, nextId: string) => (
    <MemoryRouter initialEntries={[entry]}>
      <InspectionHistoryDetail client={nextClient} attemptId={nextId} />
    </MemoryRouter>
  )
  const result = render(tree(client, attemptId))
  return {
    ...result,
    rerenderDetail: (nextClient: InspectionHistoryDetailClient, nextId: string) => {
      result.rerender(tree(nextClient, nextId))
    },
  }
}

describe('inspection history detail', () => {
  it('loads the requested attempt and renders its original immutable data read-only', async () => {
    const pending = deferred<InspectionHistoryDetailResult>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>(() => pending.promise)
    renderDetail({ read }, idA, `/inspecciones/${idA}?workerId=${worker}&area=vehicles`)

    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')
    expect(read).toHaveBeenCalledExactlyOnceWith(idA)
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?workerId=${worker}&area=vehicles`,
    )

    await act(async () => pending.resolve({ ok: true, data: attempt }))

    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(screen.getByText('Área: Vehículos')).toBeInTheDocument()
    expect(screen.getByText('Intento: 1')).toBeInTheDocument()
    expect(screen.getByText('Versión de la plantilla: v3')).toBeInTheDocument()
    expect(screen.getByText(`Autor: ${worker}`)).toBeInTheDocument()
    expect(screen.getByText(/Enviada: .*12:00.*Santiago/)).toBeInTheDocument()
    expect(screen.getByText('Baliza: Conforme')).toBeInTheDocument()
    expect(screen.getByText('Freno: No conforme')).toBeInTheDocument()
    expect(screen.getByText('Observación: Ajustar freno')).toBeInTheDocument()
    expect(screen.queryByText(/Observación: null/)).not.toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?workerId=${worker}&area=vehicles`,
    )
  })

  it('keeps the loaded attempt without another read when the same request rerenders', async () => {
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockResolvedValue({ ok: true, data: attempt })
    const client = { read }
    const view = renderDetail(client, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail(client, idA)

    expect(read).toHaveBeenCalledExactlyOnceWith(idA)
    expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(screen.getByText('Observación: Ajustar freno')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows the same nonrevealing state for an invalid path, missing and denied without invalid reads', async () => {
    const invalidRead = vi.fn<InspectionHistoryDetailClient['read']>()
    renderDetail({ read: invalidRead }, 'not-an-id', '/inspecciones/not-an-id')
    expect(await screen.findByRole('alert')).toHaveTextContent(hiddenMessage)
    expect(invalidRead).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    cleanup()

    for (const reason of ['missing', 'unauthorized'] as const) {
      const read = vi.fn<InspectionHistoryDetailClient['read']>()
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

  it('offers an explicit retry for an unavailable read and hides the failure while retrying', async () => {
    const retry = deferred<InspectionHistoryDetailResult>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unavailable' })
      .mockImplementationOnce(() => retry.promise)
    const user = userEvent.setup()
    renderDetail({ read }, idA)

    expect(await screen.findByRole('alert')).toHaveTextContent(unavailableMessage)
    expect(screen.queryByText(/private/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))

    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenNthCalledWith(1, idA)
    expect(read).toHaveBeenNthCalledWith(2, idA)
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await act(async () => retry.resolve({ ok: true, data: attempt }))
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })

  it('treats a rejected exact read as unavailable without exposing the failure', async () => {
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockRejectedValue(new Error('private transport detail'))
    renderDetail({ read }, idA)

    expect(await screen.findByRole('alert')).toHaveTextContent(unavailableMessage)
    expect(screen.queryByText(/private transport detail/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('hides a displayed attempt as soon as a different attempt is requested', async () => {
    const next = deferred<InspectionHistoryDetailResult>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: attempt })
      .mockImplementationOnce(() => next.promise)
    const view = renderDetail({ read }, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail({ read }, idB)

    expect(read).toHaveBeenNthCalledWith(2, idB)
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')

    await act(async () => next.resolve({ ok: true, data: variant(idB, 'Bodega') }))
    expect(await screen.findByRole('heading', { name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
  })

  it('shows loading instead of the previous result when returning to the same attempt after an invalid path', async () => {
    const returning = deferred<InspectionHistoryDetailResult>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: attempt })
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

    await act(async () => returning.resolve({ ok: true, data: variant(idA, 'Montacargas actualizado') }))
    expect(await screen.findByRole('heading', { name: 'Montacargas actualizado' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
  })

  it('hides the attempt when returning to it while another is pending and ignores the late response', async () => {
    const otherPending = deferred<InspectionHistoryDetailResult>()
    const returning = deferred<InspectionHistoryDetailResult>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: attempt })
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

    await act(async () => otherPending.resolve({ ok: true, data: variant(idB, 'Bodega') }))
    expect(screen.queryByRole('heading', { name: 'Bodega' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')

    await act(async () => returning.resolve({ ok: true, data: variant(idA, 'Montacargas renovado') }))
    expect(await screen.findByRole('heading', { name: 'Montacargas renovado' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Bodega' })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('ignores a late response for a previously requested attempt', async () => {
    const first = deferred<InspectionHistoryDetailResult>()
    const second = deferred<InspectionHistoryDetailResult>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
    const view = renderDetail({ read }, idA)
    view.rerenderDetail({ read }, idB)
    expect(read).toHaveBeenNthCalledWith(1, idA)
    expect(read).toHaveBeenNthCalledWith(2, idB)

    await act(async () => second.resolve({ ok: true, data: variant(idB, 'Bodega') }))
    expect(await screen.findByRole('heading', { name: 'Bodega' })).toBeInTheDocument()
    expect(screen.getByText('Observación: Revisar Bodega')).toBeInTheDocument()

    await act(async () => first.resolve({ ok: true, data: attempt }))
    expect(screen.getByRole('heading', { name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ajustar freno/)).not.toBeInTheDocument()
  })

  it('clears a displayed attempt and ignores stale results when the detail service changes', async () => {
    const firstRead = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: attempt })
    const secondPending = deferred<InspectionHistoryDetailResult>()
    const secondRead = vi.fn<InspectionHistoryDetailClient['read']>(
      () => secondPending.promise,
    )
    const view = renderDetail({ read: firstRead }, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail({ read: secondRead }, idA)
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cargando inspección')
    expect(secondRead).toHaveBeenCalledExactlyOnceWith(idA)

    await act(async () => secondPending.resolve({ ok: true, data: variant(idA, 'Nuevo servicio') }))
    expect(await screen.findByRole('heading', { name: 'Nuevo servicio' })).toBeInTheDocument()

    const stalePending = deferred<InspectionHistoryDetailResult>()
    const staleRead = vi.fn<InspectionHistoryDetailClient['read']>(
      () => stalePending.promise,
    )
    const thirdPending = deferred<InspectionHistoryDetailResult>()
    const thirdRead = vi.fn<InspectionHistoryDetailClient['read']>(
      () => thirdPending.promise,
    )
    view.rerenderDetail({ read: staleRead }, idA)
    view.rerenderDetail({ read: thirdRead }, idA)
    await act(async () => thirdPending.resolve({ ok: true, data: variant(idA, 'Tercer servicio') }))
    expect(await screen.findByRole('heading', { name: 'Tercer servicio' })).toBeInTheDocument()
    await act(async () => stalePending.resolve({ ok: true, data: variant(idA, 'Servicio atrasado') }))
    expect(screen.getByRole('heading', { name: 'Tercer servicio' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Servicio atrasado' })).not.toBeInTheDocument()
  })

  it('stops showing an attempt and makes no read when the path becomes invalid', async () => {
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
      .mockResolvedValue({ ok: true, data: attempt })
    const view = renderDetail({ read }, idA)
    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()

    view.rerenderDetail({ read }, 'not-an-id')
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(hiddenMessage)
    expect(read).toHaveBeenCalledTimes(1)
  })
})
