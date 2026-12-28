import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ConnectedNavigation } from './ConnectedNavigation'

const navigation = () => within(screen.getByRole('navigation', { name: 'Navegación principal' }))

function renderNavigation(role: 'admin' | 'worker', path = '/') {
  render(<MemoryRouter initialEntries={[path]}><ConnectedNavigation role={role} /></MemoryRouter>)
}

function expectLinks(entries: readonly (readonly [string, string])[]) {
  const nav = navigation()
  expect(nav.getByText('PREVEO')).toBeInTheDocument()
  expect(nav.getAllByRole('link')).toHaveLength(entries.length)
  for (const [label, href] of entries) {
    expect(nav.getByRole('link', { name: label })).toHaveAttribute('href', href)
  }
}

describe('connected PREVEO navigation', () => {
  it('links only to built administrator sections and shows other modules without actions', () => {
    renderNavigation('admin')
    expectLinks([
      ['Inicio', '/'],
      ['Checklists', '/checklists'],
      ['Asignaciones', '/asignaciones'],
      ['Historial de inspecciones', '/inspecciones'],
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
    renderNavigation('worker', '/bandeja')
    expectLinks([['Mi bandeja', '/bandeja']])
    expect(navigation().queryByRole('link', { name: 'Inicio' })).not.toBeInTheDocument()
    expect(navigation().queryByText('Próximamente')).not.toBeInTheDocument()
  })

  it('marks the active route with the current-page state', () => {
    renderNavigation('admin', '/checklists')
    expect(navigation().getByRole('link', { name: 'Checklists' })).toHaveAttribute('aria-current', 'page')
    expect(navigation().getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
    expect(navigation().getByRole('link', { name: 'Asignaciones' })).not.toHaveAttribute('aria-current')
  })

  it('keeps Checklists active on the dedicated creation route while other entries keep exact matching', () => {
    renderNavigation('admin', '/checklists/nueva')
    expect(navigation().getByRole('link', { name: 'Checklists' })).toHaveAttribute('aria-current', 'page')
    expect(navigation().getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
    expect(navigation().getByRole('link', { name: 'Asignaciones' })).not.toHaveAttribute('aria-current')
    expect(navigation().getByRole('link', { name: 'Historial de inspecciones' }))
      .not.toHaveAttribute('aria-current')
  })

  it('does not keep sibling sections active on deeper nested routes', () => {
    renderNavigation('admin', '/asignaciones/detalle')
    expect(navigation().getByRole('link', { name: 'Asignaciones' })).not.toHaveAttribute('aria-current')
    expect(navigation().getByRole('link', { name: 'Checklists' })).not.toHaveAttribute('aria-current')
    expect(navigation().getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current')
  })
})
