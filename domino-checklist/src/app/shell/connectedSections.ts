import type { AppRole } from '../../features/auth'
import { CHECKLISTS_PATH } from '../../features/templates'

export type ConnectedSectionId = 'inicio' | 'checklists' | 'asignaciones' | 'inspecciones' | 'bandeja'

export const SECTION_PATHS = {
  inicio: '/',
  checklists: CHECKLISTS_PATH,
  asignaciones: '/asignaciones',
  inspecciones: '/inspecciones',
  bandeja: '/bandeja',
} as const satisfies Record<ConnectedSectionId, string>

export type ConnectedNavigationEntry = {
  id: ConnectedSectionId
  label: string
  icon: string
  /** Whether the link stays active on nested routes below its section path. */
  matchNested: boolean
}

const adminEntries: readonly ConnectedNavigationEntry[] = [
  { id: 'inicio', label: 'Inicio', icon: 'pi-home', matchNested: false },
  { id: 'checklists', label: 'Checklists', icon: 'pi-check-square', matchNested: true },
  { id: 'asignaciones', label: 'Asignaciones', icon: 'pi-calendar', matchNested: false },
  { id: 'inspecciones', label: 'Historial de inspecciones', icon: 'pi-list', matchNested: false },
]

const workerEntries: readonly ConnectedNavigationEntry[] = [
  { id: 'bandeja', label: 'Mi bandeja', icon: 'pi-inbox', matchNested: false },
]

export function connectedNavigationEntries(
  role: AppRole,
  availableSections?: readonly ConnectedSectionId[],
): readonly ConnectedNavigationEntry[] {
  return (role === 'admin' ? adminEntries : workerEntries).filter(({ id }) =>
    id === 'inicio' || !availableSections || availableSections.includes(id),
  )
}
