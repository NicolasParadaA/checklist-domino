import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
  VersionedInspectionHistoryClient,
} from '../api/versionedInspectionHistoryClient'
import type { VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import { VersionedInspectionHome } from './VersionedInspectionHome'

const storedAnswer: VersionedStoredAnswer = {
  question_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  option_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  prompt: '¿Extintor vigente?',
  label: 'Conforme',
  outcome: 'favorable',
  credit: 'full',
  weight: 10,
  observation: null,
}

const audits = {
  passed: {
    earned_points: 10,
    max_points: 10,
    passing_percent: 80,
    percentage: 100,
    verdict: 'passed',
  },
  failed: {
    earned_points: 10,
    max_points: 15,
    passing_percent: 80,
    percentage: 66.67,
    verdict: 'failed',
  },
  unscored: {
    earned_points: 0,
    max_points: 0,
    passing_percent: 80,
    percentage: null,
    verdict: null,
  },
} as const

function legacyAttempt(no: number): VersionedInspectionHistoryAttemptV1 {
  return {
    workerId: '44444444-4444-4444-8444-444444444444',
    assignmentId: '99999999-9999-4999-8999-999999999999',
    attemptId: `11111111-1111-4111-8111-11111111111${no}`,
    attemptNo: no,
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
    answerSchema: 1,
    auditResult: null,
  }
}

function versionedAttempt(
  no: number,
  auditResult: VersionedInspectionHistoryAttemptV2['auditResult'],
): VersionedInspectionHistoryAttemptV2 {
  return {
    workerId: '55555555-5555-4555-8555-555555555555',
    assignmentId: '99999999-9999-4999-8999-999999999998',
    attemptId: `33333333-3333-4333-8333-33333333333${no}`,
    attemptNo: no,
    templateVersionId: '44444444-4444-4444-8444-444444444445',
    title: 'Montacargas configurable',
    area: 'vehicles',
    version: 4,
    items: [storedAnswer.prompt],
    answers: [storedAnswer],
    status: 'submitted',
    submittedAt: '2026-01-10T15:00:00Z',
    answerSchema: 2,
    auditResult,
  }
}

function renderHome(client: VersionedInspectionHistoryClient) {
  render(
    <MemoryRouter>
      <VersionedInspectionHome client={client} />
    </MemoryRouter>,
  )
}

function summaryValue(regionName: string, label: string) {
  const summary = screen.getByRole('region', { name: regionName })
  return within(summary).getByText(label, { selector: 'dt' }).nextElementSibling
}

describe('versioned administrator inspection home', () => {
  it('loads v2 history for the home summary, activity and links without filters or legacy reads', async () => {
    const attempts = [
      versionedAttempt(1, audits.passed),
      versionedAttempt(2, audits.failed),
      versionedAttempt(3, audits.unscored),
      versionedAttempt(4, null),
    ]
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: attempts })
    renderHome({ list })

    const summary = await screen.findByRole('region', { name: 'Resumen de inspecciones configurables' })
    expect(summaryValue('Resumen de inspecciones configurables', 'Inspecciones configurables'))
      .toHaveTextContent(/^4$/)
    expect(summaryValue('Resumen de inspecciones configurables', 'Aprobadas')).toHaveTextContent(/^1$/)
    expect(summaryValue('Resumen de inspecciones configurables', 'No aprobadas')).toHaveTextContent(/^1$/)
    expect(summaryValue('Resumen de inspecciones configurables', 'Sin veredicto')).toHaveTextContent(/^2$/)
    expect(within(summary).getByText(/los veredictos provienen de la auditoría guardada/))
      .toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()

    const activity = screen.getByRole('figure', { name: 'Actividad de inspecciones' })
    expect(within(activity).getByText(/10 de enero: 0 legacy, 1 aprobadas, 1 no aprobadas, 2 sin veredicto/))
      .toBeInTheDocument()
    const latest = screen.getByRole('region', { name: 'Últimas inspecciones' })
    expect(within(latest).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      attempts.map((attempt) => `/inspecciones/${attempt.attemptId}`),
    )
    expect(screen.getByRole('link', { name: 'Ver todas' })).toHaveAttribute('href', '/inspecciones')
    expect(screen.queryByRole('form', { name: 'Filtros del historial' })).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('shows legacy compliance and configurable audit summaries separately for mixed history', async () => {
    const legacy = legacyAttempt(1)
    const versioned = versionedAttempt(2, audits.passed)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [versioned, legacy] })
    renderHome({ list })

    const legacySummary = await screen.findByRole('region', { name: 'Resumen del historial' })
    expect(within(legacySummary).getByText('Intentos', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^1$/)
    expect(within(legacySummary).getByText('Conformidad de respuestas', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^50\s*%$/)
    expect(within(legacySummary).getByText(/Solo inspecciones legacy \(esquema 1\)/)).toBeInTheDocument()
    expect(within(legacySummary).getByText(/no se incluyen/)).toBeInTheDocument()

    expect(summaryValue('Resumen de inspecciones configurables', 'Inspecciones configurables'))
      .toHaveTextContent(/^1$/)
    expect(summaryValue('Resumen de inspecciones configurables', 'Aprobadas')).toHaveTextContent(/^1$/)
    expect(summaryValue('Resumen de inspecciones configurables', 'No aprobadas')).toHaveTextContent(/^0$/)
    expect(summaryValue('Resumen de inspecciones configurables', 'Sin veredicto')).toHaveTextContent(/^0$/)

    const activity = screen.getByRole('figure', { name: 'Actividad de inspecciones' })
    expect(within(activity).getByText(/10 de enero: 1 legacy, 1 aprobadas, 0 no aprobadas, 0 sin veredicto/))
      .toBeInTheDocument()
    const latest = screen.getByRole('region', { name: 'Últimas inspecciones' })
    expect(within(latest).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      `/inspecciones/${versioned.attemptId}`,
      `/inspecciones/${legacy.attemptId}`,
    ])
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('preserves the legacy-only dashboard when the v2 read returns only schema 1 rows', async () => {
    const legacy = legacyAttempt(1)
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: true, data: [legacy] })
    renderHome({ list })

    const summary = await screen.findByRole('region', { name: 'Resumen del historial' })
    expect(within(summary).getByText('Intentos', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^1$/)
    expect(screen.queryByRole('region', { name: 'Resumen de inspecciones configurables' }))
      .not.toBeInTheDocument()
    const activity = screen.getByRole('figure', { name: 'Actividad de inspecciones' })
    expect(within(activity).getByText('10 de enero: 1 conforme, 1 no conforme')).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('hides the summary when history is denied', async () => {
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
      .mockResolvedValue({ ok: false, reason: 'unauthorized', message: 'private denial' })
    renderHome({ list })

    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para consultar este historial.')
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resumen de inspecciones configurables' }))
      .not.toBeInTheDocument()
    expect(screen.queryByText('private denial')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
  })

  it('lets an unavailable home read be retried', async () => {
    const list = vi.fn<VersionedInspectionHistoryClient['list']>()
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
