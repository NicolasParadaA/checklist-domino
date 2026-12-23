import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ConnectedNavigation } from './ConnectedNavigation'

const navigation = () => within(screen.getByRole('navigation', { name: 'Navegación principal' }))

function expectLinks(entries: readonly (readonly [string, string])[]) {
  const nav = navigation()
  expect(nav.getByText('PREVEO')).toBeInTheDocument()
  expect(nav.getAllByRole('link')).toHaveLength(entries.length)
  for (const [label, hash] of entries) {
    expect(nav.getByRole('link', { name: label })).toHaveAttribute('href', hash)
  }
}

 describe('connected PREVEO navigation', () => {
  it('links only to built administrator sections and shows other modules without actions', () => {
    render(<ConnectedNavigation role="admin" />)
    expectLinks([
      ['Inicio', '#inicio'],
      ['Checklists', '#checklists'],
      ['Asignaciones', '#asignaciones'],
      ['Historial de inspecciones', '#inspecciones'],
    ])
    const nav = navigation()
    expect(nav.getByText('Próximamente')).toBeInTheDocument()
    for (const label of ['Hallazgos', 'Plan de acción', 'Documentos', 'Configuración']) {
      expect(nav.getByText(label)).toBeInTheDocument()
      expect(nav.queryByRole('link', { name: label })).not.toBeInTheDocument()
      expect(nav.queryByRole('button', { name: label })).not.toBeInTheDocument()
    }
  })

  it('shows only the worker sections for a worker', () => {
    render(<ConnectedNavigation role="worker" />)
    expectLinks([['Inicio', '#inicio'], ['Mi bandeja', '#bandeja']])
    expect(navigation().queryByText('Próximamente')).not.toBeInTheDocument()
  })
})
