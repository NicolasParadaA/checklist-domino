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

it('keeps the draft site and answers when the dashboard filter changes', async () => {
  const user = openDashboard()
  const start = screen.getByRole('link', { name: 'Iniciar checklist · Sucursal Centro' })
  expect(start).toHaveAttribute('href', '/preveo/checklist')
  await user.click(start)
  expect(screen.getByRole('heading', { name: 'Checklist de inspección' })).toBeVisible()
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  expect(screen.getByText('0 de 18 puntos')).toBeVisible()
  expect(screen.getByText('0%')).toBeVisible()
  expect(screen.getByText(/se pierde al recargar o cerrar la pestaña/)).toBeVisible()
  const question = 'Extintores operativos, señalizados y con mantención'
  const first = within(screen.getByRole('group', { name: question }))
  await user.click(first.getByRole('button', { name: 'Cumple', pressed: false }))
  await user.click(screen.getByRole('link', { name: 'Seguir después' }))
  const metrics = within(screen.getByRole('region', { name: 'Indicadores' }))
  for (const value of ['86%', '+4 pp', '24', '8', '5']) expect(metrics.getByText(value)).toBeVisible()
  screen.getByRole('textbox', { name: 'Sucursal' }).focus()
  await user.keyboard('{ArrowDown}{End}{Enter}')
  expect(screen.getByRole('textbox', { name: 'Sucursal' })).toHaveValue('Sucursal Norte')
  await user.click(screen.getByRole('link', { name: 'Continuar checklist · Sucursal Centro' }))
  expect(screen.getByText('Sucursal Centro')).toBeVisible()
  expect(screen.getByText('1 de 18 puntos')).toBeVisible()
  const resumed = within(screen.getByRole('group', { name: question }))
  expect(resumed.getByRole('button', { name: 'Cumple', pressed: true })).toBeVisible()
  await user.click(screen.getByRole('link', { name: 'Volver al panel' }))
  expect(screen.getByRole('textbox', { name: 'Sucursal' })).toHaveValue('Sucursal Norte')
})

it('counts No aplica for progress and replaces an answer without counting twice', async () => {
  const user = openDashboard()
  screen.getByRole('textbox', { name: 'Sucursal' }).focus()
  await user.keyboard('{ArrowDown}{End}{Enter}')
  await user.click(screen.getByRole('link', { name: 'Iniciar checklist · Sucursal Norte' }))
  expect(screen.getByText('Sucursal Norte')).toBeVisible()
  const groups = screen.getAllByRole('group')
  expect(groups).toHaveLength(18)
  expect(groups[1]).toHaveAccessibleName('Vías de evacuación libres de obstrucción.')
  expect(groups[2]).toHaveAccessibleName('Uso de EPP adecuado en tareas.')
  const first = within(groups[0])
  await user.click(first.getByRole('button', { name: 'No aplica' }))
  for (const group of groups.slice(1, 12)) {
    await user.click(within(group).getByRole('button', { name: 'Cumple' }))
  }
  expect(screen.getByText('12 de 18 puntos')).toBeVisible()
  expect(screen.getByText('67%')).toBeVisible()
  const progress = screen.getByRole('progressbar', { name: 'Progreso del checklist' })
  expect(progress).toHaveAttribute('aria-valuenow', '67')
  expect(first.getByRole('button', { name: 'No aplica', pressed: true })).toBeVisible()
  await user.click(first.getByRole('button', { name: 'No cumple' }))
  expect(first.getAllByRole('button', { pressed: true })).toEqual([first.getByRole('button', { name: 'No cumple' })])
  expect(screen.getByText('12 de 18 puntos')).toBeVisible()
  expect(progress).toHaveAttribute('aria-valuenow', '67')
})

it('starts empty on a fresh app mount even at the direct checklist URL', async () => {
  const user = userEvent.setup()
  const app = <MemoryRouter basename="/preveo" initialEntries={['/preveo/checklist']}><PreveoApp /></MemoryRouter>
  const session = render(app)
  await user.click(screen.getAllByRole('button', { name: 'Cumple' })[0])
  expect(screen.getByText('1 de 18 puntos')).toBeVisible()
  session.unmount()
  render(app)
  expect(screen.getByText('0 de 18 puntos')).toBeVisible()
  expect(screen.queryByRole('button', { pressed: true })).not.toBeInTheDocument()
})

it('separates the required question note from general observations across navigation', async () => {
  const user = openDashboard()
  await user.click(screen.getByRole('link', { name: 'Iniciar checklist · Sucursal Centro' }))
  const question = 'Extintores operativos, señalizados y con mantención'
  const action = `Evidencia y nota: ${question}`
  await user.click(within(screen.getByRole('group', { name: question })).getByRole('button', { name: 'No cumple' }))
  expect(screen.getByRole('button', { name: action })).toHaveAccessibleDescription('Observación obligatoria antes de finalizar.')
  await user.click(screen.getByRole('button', { name: action }))
  const note = await screen.findByRole('textbox', { name: 'Observación' })
  await waitFor(() => expect(note).toHaveFocus())
  await user.type(note, 'Sello vencido')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.queryByText('Observación obligatoria antes de finalizar.')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Observaciones' }))
  const general = await screen.findByRole('textbox', { name: 'Observación' })
  expect(general).toHaveValue('')
  await user.type(general, 'Pasillo despejado')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('link', { name: 'Seguir después' }))
  await user.click(screen.getByRole('link', { name: 'Continuar checklist · Sucursal Centro' }))
  await user.click(screen.getByRole('button', { name: action }))
  expect(await screen.findByRole('textbox', { name: 'Observación' })).toHaveValue('Sello vencido')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Observaciones' }))
  expect(await screen.findByRole('textbox', { name: 'Observación' })).toHaveValue('Pasillo despejado')
})

it('keeps the current photo until a replacement loads and removes only the photo', async () => {
  const user = openDashboard()
  await user.click(screen.getByRole('link', { name: 'Iniciar checklist · Sucursal Centro' }))
  await user.click(screen.getByRole('button', { name: 'Agregar evidencia (foto)' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Inspección general' }))
  const input = dialog.getByLabelText('Archivo de foto')
  await waitFor(() => expect(dialog.getByRole('button', { name: /Agregar foto/ })).toHaveFocus())
  async function select(name: string) {
    await user.upload(input, new File([name], name, { type: 'image/png' }))
    return dialog.findByAltText(`Comprobando: ${name}`)
  }
  // jsdom reads files but does not decode images.
  fireEvent.load(await select('antes.png'))
  expect(dialog.getByAltText('Vista previa: antes.png')).toBeVisible()
  fireEvent.error(await select('dañada.png'))
  expect(dialog.getByRole('alert')).toHaveTextContent('Elegí otra foto para reintentar.')
  expect(dialog.getByAltText('Vista previa: antes.png')).toBeVisible()
  const replacement = await select('nueva.png')
  expect(dialog.getByRole('status')).toHaveTextContent('Procesando foto')
  const note = dialog.getByRole('textbox', { name: 'Observación' })
  await user.type(note, 'Detalle')
  fireEvent.load(replacement)
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument()
  expect(dialog.queryByAltText('Vista previa: antes.png')).not.toBeInTheDocument()
  expect(dialog.getByAltText('Vista previa: nueva.png')).toBeVisible()
  await user.click(dialog.getByRole('button', { name: 'Quitar foto' }))
  expect(dialog.queryByAltText('Vista previa: nueva.png')).not.toBeInTheDocument()
  expect(note).toHaveValue('Detalle')
})

async function startInspection() {
  const user = openDashboard()
  await user.click(screen.getByRole('link', { name: 'Iniciar checklist · Sucursal Centro' }))
  const groups = screen.getAllByRole('group')
  const first = screen.getByRole('heading', { name: 'Extintores operativos, señalizados y con mantención' })
  // jsdom has no layout. Only this heading needs a scroll target.
  first.scrollIntoView = vi.fn()
  const answer = (index: number, name: string) => fireEvent.click(within(groups[index]).getByRole('button', { name }))
  const finish = screen.getByRole('button', { name: 'Finalizar inspección' })
  const evidence = screen.getByRole('button', { name: 'Evidencia y nota: ' + first.textContent })
  return { user, groups, first, answer, finish, evidence }
}

it('focuses the first missing answer and clears the message after correction', async () => {
  const { user, first, answer, finish } = await startInspection()
  answer(1, 'Cumple')
  await user.click(finish)
  expect(first).toHaveFocus()
  expect(screen.getByText('Respondé el punto 1 antes de finalizar.')).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  answer(0, 'Cumple')
  expect(screen.queryByText('Respondé el punto 1 antes de finalizar.')).not.toBeInTheDocument()
  await user.click(screen.getByRole('link', { name: 'Seguir después' }))
  expect(screen.getByRole('link', { name: 'Continuar checklist · Sucursal Centro' })).toBeVisible()
})

it('requires a nonblank note for No cumple and keeps the draft when confirmation is cancelled', async () => {
  const { user, groups, first, answer, finish, evidence } = await startInspection()
  groups.forEach((_, index) => answer(index, index === 0 ? 'No cumple' : 'Cumple'))
  await user.click(evidence)
  await user.type(await screen.findByRole('textbox', { name: 'Observación' }), '   ')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(finish)
  expect(first).toHaveFocus()
  expect(screen.getByText('La observación del punto 1 es obligatoria para «No cumple».')).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(evidence)
  const note = await screen.findByRole('textbox', { name: 'Observación' })
  await user.clear(note)
  await user.type(note, 'Sello vencido')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(finish)
  const confirm = await screen.findByRole('dialog', { name: 'Confirmar finalización' })
  const cancel = within(confirm).getByRole('button', { name: 'Cancelar' })
  await waitFor(() => expect(cancel).toHaveFocus())
  await user.click(cancel)
  await waitFor(() => expect(finish).toHaveFocus())
  expect(screen.getByText('18 de 18 puntos')).toBeVisible()
  expect(finish).toBeEnabled()
  await user.click(evidence)
  expect(await screen.findByRole('textbox', { name: 'Observación' })).toHaveValue('Sello vencido')
})

it('completes once and retains question and general evidence in the summary and list', async () => {
  const { user, groups, answer, finish, evidence } = await startInspection()
  groups.forEach((_, index) => answer(index, 'Cumple'))
  answer(0, 'No cumple')
  answer(1, 'No aplica')
  async function addPhoto(container: HTMLElement, name: string) {
    const dialog = within(container)
    await user.upload(dialog.getByLabelText('Archivo de foto'), new File(['foto'], name, { type: 'image/png' }))
    fireEvent.load(await dialog.findByAltText('Comprobando: ' + name))
    expect(dialog.getByAltText('Vista previa: ' + name)).toBeVisible()
  }
  await user.click(evidence)
  const questionDialog = await screen.findByRole('dialog', { name: 'Extintores operativos, señalizados y con mantención' })
  await addPhoto(questionDialog, 'punto.png')
  await user.type(within(questionDialog).getByRole('textbox', { name: 'Observación' }), 'Sello vencido')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Agregar evidencia (foto)' }))
  const generalDialog = await screen.findByRole('dialog', { name: 'Inspección general' })
  await addPhoto(generalDialog, 'general.png')
  const generalNote = within(generalDialog).getByRole('textbox', { name: 'Observación' })
  await user.type(generalNote, 'Pasillo despejado')
  expect(generalNote).toHaveValue('Pasillo despejado')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(finish)
  const confirm = await screen.findByRole('dialog', { name: 'Confirmar finalización' })
  await waitFor(() => expect(within(confirm).getByRole('button', { name: 'Cancelar' })).toHaveFocus())
  const accept = within(confirm).getByRole('button', { name: 'Confirmar finalización' })
  document.documentElement.scrollTop = 724
  act(() => { fireEvent.click(accept); fireEvent.click(accept) })
  const success = await screen.findByRole('region', { name: 'Inspección finalizada' })
  await waitFor(() => expect(success).toHaveFocus())
  expect(document.documentElement.scrollTop).toBe(0)
  expect(success).toHaveTextContent('Progreso: 18 de 18')
  expect(success).toHaveTextContent('Cumplimiento: 94%')
  expect(success).toHaveTextContent('Cumple: 16 · No cumple: 1')
  expect(success).toHaveTextContent('Hallazgos abiertos: 1 · Acciones pendientes: 0')
  expect(success).toHaveTextContent('2. Vías de evacuación libres de obstrucción. · No aplica')
  expect(success).toHaveTextContent('Observación: Sello vencido')
  expect(success).toHaveTextContent('Observación general: Pasillo despejado')
  expect(within(success).getByAltText('Evidencia del punto 1: punto.png')).toBeVisible()
  expect(within(success).getByAltText('Evidencia general: general.png')).toBeVisible()
  await user.click(within(success).getByRole('link', { name: 'Volver al panel' }))
  expect(await screen.findByText('Últimas inspecciones')).toBeVisible()
  const metrics = within(screen.getByRole('region', { name: 'Indicadores' }))
  for (const value of ['25', '9', '5']) expect(metrics.getByText(value)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Iniciar checklist · Sucursal Centro' })).toBeVisible()
  await user.click(screen.getByRole('link', { name: 'Ver todas' }))
  const centerRows = screen.getAllByRole('button', { name: /Sucursal Centro/ })
  expect(centerRows).toHaveLength(7)
  await user.click(centerRows[0])
  const summary = await screen.findByRole('dialog', { name: 'Resumen de inspección' })
  expect(summary).toHaveTextContent('Demo · Checklist de inspección · v1')
  expect(summary).toHaveTextContent('Hallazgo abierto')
  expect(summary).toHaveTextContent('Observación: Sello vencido')
  expect(within(summary).getByAltText('Evidencia del punto 1: punto.png')).toBeVisible()
  expect(within(summary).getByAltText('Evidencia general: general.png')).toBeVisible()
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
