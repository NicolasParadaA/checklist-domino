import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { PreveoApp } from './PreveoApp'
import { overview, totals, type Inspection } from './overview'

// Canvas rendering is checked in a browser; the text alternative stays under test here.
vi.mock('primereact/chart', () => ({ Chart: () => null }))

function openDashboard() {
  render(<MemoryRouter basename="/preveo" initialEntries={['/preveo']}><PreveoApp /></MemoryRouter>)
  return userEvent.setup()
}

it('shows the fictional dashboard and an accessible breakdown of evaluated answers', () => {
  openDashboard()
  expect(screen.getByText('Datos de prueba')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
  const metrics = within(screen.getByRole('region', { name: 'Indicadores' }))
  for (const value of ['86%', '+4 pp', '24', '8', '5']) expect(metrics.getByText(value)).toBeVisible()
  const days = within(screen.getByRole('list', { name: 'Respuestas por día' })).getAllByRole('listitem')
  expect(days).toHaveLength(7)
  expect(days[6]).toHaveTextContent('11 cumple, 1 no cumple')
})

it('labels the keyboard controls for both dashboard filters', () => {
  openDashboard()
  expect(screen.getByRole('textbox', { name: 'Sucursal' })).toHaveValue('Todas las sucursales')
  expect(screen.getByRole('textbox', { name: 'Período del panel' })).toHaveValue('Últimos 7 días')
})

it('dismisses the account popup on an outside click', async () => {
  const user = openDashboard()
  const account = screen.getByRole('button', { name: 'Cuenta de demostración' })
  expect(account).toHaveAttribute('aria-expanded', 'false')
  // jsdom has no layout. A null offsetParent makes PrimeReact hide the popup after measuring it.
  const parent = vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body)
  vi.useFakeTimers()
  try {
    fireEvent.click(account)
    // The outside-click listener is attached when the opening transition finishes.
    await act(async () => { await vi.runAllTimersAsync() })
  } finally {
    vi.useRealTimers()
    parent.mockRestore()
  }
  expect(await screen.findByRole('menuitem', { name: 'Acerca de la demo' })).toBeVisible()
  expect(account).toHaveAttribute('aria-expanded', 'true')
  await user.click(screen.getByRole('heading', { name: 'Hola, equipo' }))
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  expect(account).toHaveAttribute('aria-expanded', 'false')
})

it('opens the filtered list and a completion summary without leaving the demo', async () => {
  const user = openDashboard()
  const link = screen.getByRole('link', { name: 'Ver todas' })
  expect(link).toHaveAttribute('href', '/preveo/inspecciones')
  await user.click(link)
  expect(await screen.findByRole('heading', { name: 'Inspecciones finalizadas' })).toBeVisible()
  const center = screen.getAllByRole('button', { name: /Sucursal Centro/ })
  await user.click(center[0])
  const dialog = await screen.findByRole('dialog', { name: 'Resumen de inspección' })
  expect(dialog).toHaveTextContent('Cumple: 11 · No cumple: 1')
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('link', { name: 'Volver al inicio' }))
  expect(await screen.findByText('Últimas inspecciones')).toBeVisible()
})

it('weights individual answers and leaves an unevaluated score empty', () => {
  const row: Inspection = { id: '1', site: 'Centro', completedAt: new Date(2026, 11, 6),
    complies: 0, doesNotComply: 0, openFindings: 0, pendingActions: 0 }
  expect(totals([row]).score).toBeNull()
  expect(totals([{ ...row, complies: 9 }, { ...row, doesNotComply: 1 }]).score).toBe(90)
})

it('uses local calendar days for adjacent seven-day periods', () => {
  const today = new Date(2026, 11, 7, 10)
  const first: Inspection = { id: '1', site: 'Centro', completedAt: new Date(2026, 11, 1),
    complies: 1, doesNotComply: 0, openFindings: 0, pendingActions: 0 }
  const last = { ...first, id: '2', completedAt: new Date(2026, 10, 30, 23, 59) }
  expect(overview([last, first], today, 0).current).toEqual([first])
  expect(overview([last, first], today, 1).current).toEqual([last])
  expect(overview([], today, 0)).toMatchObject({ current: [], score: null, change: null })
})
