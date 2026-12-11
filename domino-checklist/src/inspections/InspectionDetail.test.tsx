import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { InspectionDetail } from './InspectionDetail'
import type { OpenedInspection } from './inspectionsClient'

// A local wall clock, serialized as the instant the backend stores.
const submittedAt = new Date(2026, 11, 12, 10, 11).toISOString()
const sent: OpenedInspection = {
  id: 'assignment-1', title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-03-28',
  templateVersionId: 'c1111111-1111-4111-8111-111111111111',
  items: ['  Extintor  ', 'Señalización'],
  attemptId: 'd2222222-2222-4222-8222-222222222222', submittedAt,
}
const unsent: OpenedInspection = { ...sent, attemptId: null, submittedAt: null }

it('shows the exact pinned items in their frozen order, without answer or send controls', () => {
  render(<InspectionDetail inspection={unsent} />)

  expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByText('Vehículos · v2 · Vence el 2026-03-28')).toBeInTheDocument()
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    '  Extintor  ', 'Señalización',
  ])
  expect(screen.queryAllByRole('button')).toHaveLength(0)
  expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Aún no se ha enviado.')
})

it('marks a confirmed attempt as Enviada with the stored send time', () => {
  render(<InspectionDetail inspection={sent} />)

  expect(screen.getByRole('alert')).toHaveTextContent('Enviada el 12/12/2026 10:11')
  expect(screen.getByText('12/12/2026 10:11').tagName).toBe('TIME')
  expect(screen.getByText('12/12/2026 10:11')).toHaveAttribute('dateTime', submittedAt)
})
