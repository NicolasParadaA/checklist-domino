import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { VersionedAuditResult, VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import { VersionedInspectionResult } from './VersionedInspectionResult'

const answers: readonly VersionedStoredAnswer[] = [
  {
    question_id: '11111111-1111-4111-8111-111111111111',
    option_id: '22222222-2222-4222-8222-222222222222',
    prompt: '¿Extintor vigente?',
    label: 'Conforme',
    outcome: 'favorable',
    credit: 'full',
    weight: 10,
    observation: null,
  },
  {
    question_id: '33333333-3333-4333-8333-333333333333',
    option_id: '44444444-4444-4444-8444-444444444444',
    prompt: 'Señalización',
    label: 'No aplica',
    outcome: 'not_applicable',
    credit: 'excluded',
    weight: 5,
    observation: 'Falta señalización en pasillo',
  },
]

function readOnlyAudit() {
  return screen.getByRole('region', { name: 'Auditoría' })
}

function auditValue(label: string) {
  return within(readOnlyAudit()).getByText(label, { selector: 'dt' }).nextElementSibling
}

function expectReadOnlyAndWrapping() {
  const result = screen.getByRole('region', { name: 'Resultado de la inspección' })
  expect(result).toHaveClass('wrap-anywhere', 'min-w-0')
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
  for (const role of [
    'button', 'textbox', 'checkbox', 'radio', 'combobox', 'spinbutton', 'slider', 'switch',
  ]) {
    expect(screen.queryByRole(role), role).not.toBeInTheDocument()
  }
  expect(result.querySelector('input, select, textarea, button, form, [contenteditable="true"]'))
    .toBeNull()
}

describe('versioned inspection result view', () => {
  it('shows the ordered prompts, selected labels and observations without editable controls', () => {
    render(<VersionedInspectionResult answers={answers} auditResult={null} />)

    const list = screen.getByRole('list')
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('¿Extintor vigente?: Conforme')
    expect(items[0]).not.toHaveTextContent('Observación')
    expect(items[1]).toHaveTextContent('Señalización: No aplica')
    expect(items[1]).toHaveTextContent('Observación: Falta señalización en pasillo')
    expectReadOnlyAndWrapping()
  })

  it('distinguishes disabled audit with no points, threshold, percentage or verdict', () => {
    render(<VersionedInspectionResult answers={answers} auditResult={null} />)

    const audit = readOnlyAudit()
    expect(audit).toHaveTextContent('Auditoría desactivada.')
    expect(audit).not.toHaveTextContent('Puntaje')
    expect(audit).not.toHaveTextContent('Umbral de aprobación')
    expect(audit).not.toHaveTextContent('Porcentaje')
    expect(audit).not.toHaveTextContent('Sin porcentaje')
    expect(audit).not.toHaveTextContent('Sin veredicto')
    expect(audit).not.toHaveTextContent('Aprobado')
    expect(audit).not.toHaveTextContent('%')
    expectReadOnlyAndWrapping()
  })

  it('shows earned over max, threshold, stored es-CL percentage and stored failed verdict', () => {
    const audit: VersionedAuditResult = {
      earned_points: 75,
      max_points: 100,
      passing_percent: 80,
      percentage: 75,
      verdict: 'failed',
    }
    render(<VersionedInspectionResult answers={answers} auditResult={audit} />)

    expect(auditValue('Puntaje')).toHaveTextContent(/^75\s*\/\s*100$/)
    expect(auditValue('Umbral de aprobación')).toHaveTextContent(/^80\s*%$/)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^75\s*%$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^No aprobado$/)
    expect(within(readOnlyAudit()).queryByText(/^Aprobado$/)).not.toBeInTheDocument()
    expect(within(readOnlyAudit()).getByText(/no se recalculan/i)).toBeInTheDocument()
    expectReadOnlyAndWrapping()
  })

  it('shows an enabled zero maximum distinctly with no percentage and no verdict', () => {
    const audit: VersionedAuditResult = {
      earned_points: 0,
      max_points: 0,
      passing_percent: 75,
      percentage: null,
      verdict: null,
    }
    render(<VersionedInspectionResult answers={answers} auditResult={audit} />)

    expect(auditValue('Puntaje')).toHaveTextContent(/^0\s*\/\s*0$/)
    expect(auditValue('Umbral de aprobación')).toHaveTextContent(/^75\s*%$/)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^Sin porcentaje$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^Sin veredicto$/)
    const auditRegion = readOnlyAudit()
    expect(auditRegion).not.toHaveTextContent('Auditoría desactivada')
    expect(auditRegion).not.toHaveTextContent(/\bNo aprobado\b/)
    expect(auditRegion).not.toHaveTextContent(/\bAprobado\b/)
    expect(auditRegion).not.toHaveTextContent(/\b0\s*%/)
    expectReadOnlyAndWrapping()
  })

  it('formats stored fractional values in es-CL and keeps a stored failed verdict when rounding looks equal', () => {
    const audit: VersionedAuditResult = {
      earned_points: 2,
      max_points: 3,
      passing_percent: 66.67,
      percentage: 66.66666666666667,
      verdict: 'failed',
    }
    render(<VersionedInspectionResult answers={answers} auditResult={audit} />)

    expect(auditValue('Umbral de aprobación')).toHaveTextContent(/^66,67\s*%$/)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^66,67\s*%$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^No aprobado$/)
    expect(within(readOnlyAudit()).getByText(/redondeados/i)).toBeInTheDocument()
    expect(within(readOnlyAudit()).getByText(/no se recalculan/i)).toBeInTheDocument()
  })

  it('shows a stored passed verdict different from a rounded or derived calculation', () => {
    const audit: VersionedAuditResult = {
      earned_points: 1,
      max_points: 3,
      passing_percent: 33.33,
      percentage: 33.33333333333333,
      verdict: 'passed',
    }
    const { rerender } = render(<VersionedInspectionResult answers={answers} auditResult={audit} />)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^33,33\s*%$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^Aprobado$/)

    const divergent: VersionedAuditResult = {
      earned_points: 50,
      max_points: 100,
      passing_percent: 80,
      percentage: 50,
      verdict: 'passed',
    }
    rerender(<VersionedInspectionResult answers={answers} auditResult={divergent} />)
    expect(auditValue('Puntaje')).toHaveTextContent(/^50\s*\/\s*100$/)
    expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^50\s*%$/)
    expect(auditValue('Resultado')).toHaveTextContent(/^Aprobado$/)
    expect(within(readOnlyAudit()).queryByText('No aprobado')).not.toBeInTheDocument()
  })
})
