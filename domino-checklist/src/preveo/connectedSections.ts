import type { AppRole } from '../auth/appRole'

export type ConnectedSectionId = 'inicio' | 'checklists' | 'asignaciones' | 'inspecciones' | 'bandeja'

export const SECTION_PATHS = {
  inicio: '/',
  checklists: '/checklists',
  asignaciones: '/asignaciones',
  inspecciones: '/inspecciones',
  bandeja: '/bandeja',
} as const satisfies Record<ConnectedSectionId, string>

export type ConnectedNavigationEntry = {
  id: ConnectedSectionId
  label: string
  icon: string
}

const adminEntries: readonly ConnectedNavigationEntry[] = [
  { id: 'inicio', label: 'Inicio', icon: 'pi-home' },
  { id: 'checklists', label: 'Checklists', icon: 'pi-check-square' },
  { id: 'asignaciones', label: 'Asignaciones', icon: 'pi-calendar' },
  { id: 'inspecciones', label: 'Historial de inspecciones', icon: 'pi-list' },
]

const workerEntries: readonly ConnectedNavigationEntry[] = [
  { id: 'inicio', label: 'Inicio', icon: 'pi-home' },
  { id: 'bandeja', label: 'Mi bandeja', icon: 'pi-inbox' },
]

export function connectedNavigationEntries(
  role: AppRole,
  availableSections?: readonly ConnectedSectionId[],
): readonly ConnectedNavigationEntry[] {
  return (role === 'admin' ? adminEntries : workerEntries).filter(({ id }) =>
    id === 'inicio' || !availableSections || availableSections.includes(id),
  )
}
