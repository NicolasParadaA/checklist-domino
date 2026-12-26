import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { InspectionHome } from './InspectionHome'
import type { InspectionHistoryAttempt, InspectionHistoryClient } from '../api/inspectionHistoryClient'

const attempt: InspectionHistoryAttempt = {
  workerId: '44444444-4444-4444-8444-444444444444',
  assignmentId: '99999999-9999-4999-8999-999999999999',
  attemptId: '11111111-1111-4111-8111-111111111111',
  attemptNo: 1,
  templateVersionId: '22222222-2222-4222-8222-222222222222',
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

function renderHome(client: InspectionHistoryClient) {
  render(
    <MemoryRouter>
      <InspectionHome client={client} />
    </MemoryRouter>,
  )
}

describe('administrator inspection home', () => {
  it('shows loaded summary, activity and deep links without the history filters', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>().mockResolvedValue({ ok: true, data: [attempt] })
    renderHome({ list })

    const summary = await screen.findByRole('region', { name: 'Resumen del historial' })
    expect(within(summary).getByText('Intentos').nextElementSibling).toHaveTextContent(/^1$/)
    expect(within(summary).getByText('Conformidad de respuestas').nextElementSibling).toHaveTextContent(/^50\s*%$/)
    const latest = screen.getByRole('region', { name: 'Últimas inspecciones' })
    expect(within(latest).getByRole('link', { name: /Montacargas · intento 1/ })).toHaveAttribute(
      'href',
      `/inspecciones#inspection-attempt-${attempt.attemptId}`,
    )
    expect(screen.getByRole('link', { name: 'Ver todas' })).toHaveAttribute('href', '/inspecciones')
    expect(screen.queryByRole('form', { name: 'Filtros del historial' })).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('hides the summary when history is denied', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: false, reason: 'unauthorized', message: 'private denial' })
    renderHome({ list })

    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para consultar este historial.')
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()
    expect(screen.queryByText('private denial')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('lets an unavailable home read be retried', async () => {
    const list = vi.fn<InspectionHistoryClient['list']>()
      .mockRejectedValueOnce(new Error('private failure'))
      .mockResolvedValueOnce({ ok: true, data: [] })
    const user = userEvent.setup()
    renderHome({ list })

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el historial.')
    expect(screen.queryByText('private failure')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('No hay respuestas para graficar.')).toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenLastCalledWith({})
  })
})
