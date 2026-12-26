import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { HistorySummary } from './InspectionSummary'

it('keeps counts prominent when there are no evaluated responses', () => {
  render(<HistorySummary attempts={[]} />)
  const summary = within(screen.getByRole('region', { name: 'Resumen del historial' }))
  const value = (label: string) => summary.getByText(label, { selector: 'dt' }).nextElementSibling
  expect(value('Conformidad de respuestas')).toHaveTextContent('Sin respuestas evaluadas')
  expect(value('Conformidad de respuestas')).toHaveClass('text-base')
  for (const label of ['Intentos', 'Respuestas no conformes', 'Respuestas conformes']) {
    expect(value(label)).toHaveTextContent(/^0$/)
    expect(value(label)).toHaveClass('text-3xl')
  }
})
