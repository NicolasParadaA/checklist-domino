import { useRef, useState } from 'react'
import { PrimeReactProvider } from 'primereact/api'
import { Avatar } from 'primereact/avatar'
import { Badge } from 'primereact/badge'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { Dropdown } from 'primereact/dropdown'
import { Menu } from 'primereact/menu'
import { Sidebar } from 'primereact/sidebar'
import { Link, NavLink, Route, Routes, useMatch } from 'react-router'
import { Checklist } from './Checklist'
import { ChecklistLibrary } from './ChecklistLibrary'
import { defaultTemplate, templates } from './templates'
import { createCompletion, type ChecklistDraft } from './completion'
import { Dashboard } from './Dashboard'
import { InspectionList } from './InspectionList'
import { overview, sampleInspections, sites } from './overview'

const allSites = 'Todas las sucursales'
const upcoming = [
  ['Hallazgos', 'pi-exclamation-triangle'],
  ['Plan de acción', 'pi-list'], ['Documentos', 'pi-folder'], ['Configuración', 'pi-cog'],
]

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Navegación principal" className="space-y-6">
      <div className="flex items-center gap-2 px-3 py-4 text-2xl font-bold">
        <span aria-hidden="true" className="pi pi-shield text-3xl" /> PREVEO
      </div>
      {[
        ['/', 'Inicio', 'pi-home'],
        ['/checklists', 'Checklists', 'pi-check-square'],
      ].map(([to, label, icon]) => (
        <NavLink key={to} end to={to} onClick={onNavigate} className={({ isActive }) =>
          `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 ${isActive ? 'bg-blue-600 text-white' : 'text-slate-200 hover:bg-blue-900'}`}>
          <span aria-hidden="true" className={`pi text-xl ${icon}`} /> {label}
        </NavLink>
      ))}
      <div>
        <p className="px-3 text-xs font-semibold text-slate-300">Próximamente</p>
        <ul className="mt-2 space-y-1">
          {upcoming.map(([title, icon]) => (
            <li key={title} className="flex items-center gap-3 px-3 py-3 text-sm font-medium text-slate-200">
              <span aria-hidden="true" className={`pi text-xl ${icon}`} /> {title}
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
}

export function PreveoApp() {
  return <PrimeReactProvider><Reports /></PrimeReactProvider>
}

function Reports() {
  const [today, setToday] = useState(() => new Date())
  const [inspections, setInspections] = useState(() => sampleInspections(today))
  const [site, setSite] = useState(allSites)
  const [period, setPeriod] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [dialog, setDialog] = useState<'about' | 'alerts' | null>(null)
  const [drafts, setDrafts] = useState<Partial<Record<string, ChecklistDraft>>>({})
  const completionId = useRef(0)
  const account = useRef<Menu>(null)
  const checklistRoute = useMatch('/checklist')
  const libraryRoute = useMatch('/checklists/:templateId')
  const selectedSite = site === allSites ? sites[0] : site
  const defaultDraft = drafts[defaultTemplate.id]

  function complete(draftToFinish: ChecklistDraft) {
    const completedAt = new Date()
    const inspection = createCompletion(draftToFinish, `demo-completed-${++completionId.current}`, completedAt)
    setToday(completedAt)
    setInspections(rows => [inspection, ...rows])
    setDrafts(current => {
      const next = { ...current }
      delete next[draftToFinish.template.id]
      return next
    })
    return inspection
  }

  if (checklistRoute || libraryRoute) {
    const selected = checklistRoute ? defaultTemplate : templates.find(item => item.id === libraryRoute?.params.templateId)
    if (!selected || selected.status !== 'published') {
      return <main className="space-y-4 p-6 font-sans text-slate-900">
        <h1 className="text-xl font-semibold">Checklist no disponible</h1>
        <p>{selected ? 'Esta plantilla todavía es un borrador.' : 'No se encontró esa plantilla.'}</p>
        <Link className="inline-flex min-h-11 items-center text-blue-700" to="/checklists">Volver a la biblioteca</Link>
      </main>
    }
    const draft = drafts[selected.id] ?? { template: selected, site: selectedSite, answers: {} }
    return <Checklist key={selected.id} draft={draft} fromLibrary={Boolean(libraryRoute)}
      onChange={updated => setDrafts(current => ({ ...current, [selected.id]: updated }))} onComplete={complete} />
  }

  const filtered = inspections.filter(row => site === allSites || row.site === site)
  const report = overview(filtered, today, period)
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 lg:flex">
      <aside className="hidden shrink-0 flex-col bg-blue-950 p-4 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:overflow-y-auto xl:w-64">
        <Navigation />
      </aside>
      <Sidebar visible={menuOpen} onHide={() => setMenuOpen(false)} className="max-w-full bg-blue-950 text-white"
        closeIcon={<span className="pi pi-times text-white" aria-hidden="true" />}>
        <Navigation onNavigate={() => setMenuOpen(false)} />
      </Sidebar>
      <main className="min-w-0 flex-1 p-4 sm:p-6 xl:p-8">
        <div className="mx-auto w-full max-w-7xl space-y-6">
          <header className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <div className="lg:hidden">
                  <Button text icon="pi pi-bars" aria-label="Abrir navegación" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} />
                </div>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Hola, equipo</h1>
              </div>
              <p className="mt-1 text-slate-600">Tu prevención, simple y bajo control.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Dropdown ariaLabel="Sucursal" aria-label="Sucursal" pt={{ select: { 'aria-label': 'Sucursal' } }}
                options={[allSites, ...sites]} value={site} onChange={event => setSite(event.value)}
                className="max-w-full" />
              <Button text rounded severity="secondary" aria-label={`Notificaciones: ${report.pendingActions} acciones pendientes`}
                onClick={() => setDialog('alerts')}>
                <span aria-hidden="true" className="pi pi-bell text-xl" />
                {report.pendingActions > 0 && <Badge severity="danger" className="absolute top-1 right-2" />}
              </Button>
              <Button text rounded aria-label="Cuenta de demostración" aria-haspopup="menu" aria-controls="account-menu"
                aria-expanded={accountOpen} onClick={event => account.current?.toggle(event)}>
                <Avatar icon="pi pi-user" shape="circle" />
              </Button>
              <Menu id="account-menu" ref={account} popup onShow={() => setAccountOpen(true)} onHide={() => setAccountOpen(false)} model={[
                { label: 'Acerca de la demo', icon: 'pi pi-info-circle', command: () => setDialog('about') },
              ]} />
              <span className="text-xs font-semibold text-slate-600">Datos de prueba</span>
            </div>
          </header>
          <Routes>
            <Route index element={
              <>
                <Link to="/checklist" className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                  <span aria-hidden="true" className="pi pi-check-square" />
                  <span>{defaultDraft ? 'Continuar checklist' : 'Iniciar checklist'} · {defaultDraft?.site ?? selectedSite}</span>
                </Link>
                <Dashboard report={report} period={period} onPeriod={setPeriod} />
              </>
            } />
            <Route path="checklists" element={<ChecklistLibrary templates={templates} drafts={drafts} />} />
            <Route path="inspecciones" element={
              <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">Inspecciones finalizadas</h2>
                  <Link to="/" className="text-blue-700 hover:text-blue-800 focus-visible:outline-2">Volver al inicio</Link>
                </div>
                <InspectionList rows={report.current} />
              </section>
            } />
            <Route path="*" element={<Link to="/" className="text-blue-700">Página no encontrada. Volver al inicio</Link>} />
          </Routes>
        </div>
      </main>
      <Dialog header={dialog === 'alerts' ? 'Notificaciones' : 'Acerca de la demo'} visible={dialog !== null}
        onHide={() => setDialog(null)} className="mx-4 w-full max-w-md">
        {dialog === 'alerts'
          ? <p>Acciones pendientes en las inspecciones del período: {report.pendingActions}.</p>
          : <p>PREVEO usa datos de prueba. No se conecta a la cuenta real ni conserva los cambios al recargar.</p>}
      </Dialog>
    </div>
  )
}
