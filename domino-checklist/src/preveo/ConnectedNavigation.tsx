type NavigationEntry = {
  id: string
  label: string
  icon: string
}

const adminEntries: readonly NavigationEntry[] = [
  { id: 'inicio', label: 'Inicio', icon: 'pi-home' },
  { id: 'checklists', label: 'Checklists', icon: 'pi-check-square' },
  { id: 'asignaciones', label: 'Asignaciones', icon: 'pi-calendar' },
  { id: 'inspecciones', label: 'Historial de inspecciones', icon: 'pi-list' },
]

const workerEntries: readonly NavigationEntry[] = [
  { id: 'inicio', label: 'Inicio', icon: 'pi-home' },
  { id: 'bandeja', label: 'Mi bandeja', icon: 'pi-inbox' },
]

const upcoming = [
  ['Hallazgos', 'pi-exclamation-triangle'],
  ['Plan de acción', 'pi-list'],
  ['Documentos', 'pi-folder'],
  ['Configuración', 'pi-cog'],
]

export function ConnectedNavigation({
  role,
  availableSections,
  onNavigate,
}: {
  role: 'admin' | 'worker'
  availableSections?: readonly string[]
  onNavigate?: () => void
}) {
  const entries = (role === 'admin' ? adminEntries : workerEntries).filter(({ id }) =>
    id === 'inicio' || !availableSections || availableSections.includes(id),
  )

  return (
    <nav aria-label="Navegación principal" className="space-y-6">
      <div className="flex items-center gap-2 px-3 py-4 text-2xl font-bold tracking-tight">
        <span aria-hidden="true" className="pi pi-shield text-3xl" /> PREVEO
      </div>
      <ul className="m-0 list-none space-y-1 p-0">
        {entries.map(({ id, label, icon }) => (
          <li key={id}>
            <a href={`#${id}`} onClick={onNavigate} className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-white no-underline hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              <span aria-hidden="true" className={`pi text-xl ${icon}`} /> {label}
            </a>
          </li>
        ))}
      </ul>
      {role === 'admin' ? (
        <div>
          <p className="m-0 px-3 text-xs font-semibold text-slate-300">Próximamente</p>
          <ul className="m-0 mt-2 list-none space-y-1 p-0">
            {upcoming.map(([label, icon]) => (
              <li key={label} className="flex items-center gap-3 px-3 py-3 text-sm font-medium text-slate-300">
                <span aria-hidden="true" className={`pi text-xl ${icon}`} /> {label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </nav>
  )
}
