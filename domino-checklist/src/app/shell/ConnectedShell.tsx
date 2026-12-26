import { Button } from 'primereact/button'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import type { AppRole } from '../../features/auth'
import { ConnectedNavigation } from './ConnectedNavigation'
import { SECTION_PATHS, type ConnectedSectionId } from './connectedSections'

export function ConnectedShell({
  children,
  session,
  role,
  sections,
}: {
  children: ReactNode
  session: ReactNode
  role: AppRole
  sections: readonly ConnectedSectionId[]
}) {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const main = useRef<HTMLElement>(null)
  const previousPathname = useRef(location.pathname)
  const shortcut = role === 'admin' && sections.includes('asignaciones')
    ? { path: SECTION_PATHS.asignaciones, label: 'Crear asignación', icon: 'pi-calendar' }
    : role === 'worker' && sections.includes('bandeja')
      ? { path: SECTION_PATHS.bandeja, label: 'Ir a mi bandeja', icon: 'pi-inbox' }
      : null

  useEffect(() => {
    if (previousPathname.current === location.pathname) return
    previousPathname.current = location.pathname
    main.current?.focus({ preventScroll: true })
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
  }, [location.pathname])

  return (
    <div className="preveo-shell relative min-h-screen bg-slate-50 font-sans text-slate-900 lg:flex">
      <aside id="preveo-navigation" className={`${open ? 'block' : 'hidden'} absolute inset-x-4 top-16 z-10 max-h-3/4 overflow-y-auto rounded-2xl bg-blue-950 p-4 text-white shadow-lg lg:sticky lg:inset-x-auto lg:top-0 lg:flex lg:h-screen lg:max-h-none lg:w-60 lg:shrink-0 lg:flex-col lg:rounded-none lg:shadow-none xl:w-64`}>
        <ConnectedNavigation role={role} availableSections={sections} onNavigate={() => setOpen(false)} />
      </aside>
      <main ref={main} tabIndex={-1} className="min-w-0 flex-1 p-4 sm:p-6 xl:p-8">
        <div className="mx-auto w-full max-w-7xl space-y-6">
          <header className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <Button type="button" icon="pi pi-bars" text rounded aria-label="Menú PREVEO"
                  aria-expanded={open} aria-controls="preveo-navigation"
                  className="min-h-11 min-w-11 lg:hidden" onClick={() => setOpen((previous) => !previous)} />
                <h1 className="m-0 text-2xl font-bold tracking-tight sm:text-3xl">Hola, equipo</h1>
              </div>
              <p className="m-0 text-slate-600">Tu prevención, simple y bajo control.</p>
            </div>
            {session}
          </header>
          {shortcut && location.pathname !== shortcut.path && (
            <Link to={shortcut.path} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white no-underline hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              <span aria-hidden="true" className={`pi ${shortcut.icon}`} /> {shortcut.label}
            </Link>
          )}
          {children}
        </div>
      </main>
    </div>
  )
}
