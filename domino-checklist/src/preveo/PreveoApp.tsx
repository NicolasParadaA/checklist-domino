import { useRef, useState } from 'react'
import { PrimeReactProvider } from 'primereact/api'
import { Avatar } from 'primereact/avatar'
import { Badge } from 'primereact/badge'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { ChecklistBuilder } from './ChecklistBuilder'
import { Dropdown } from 'primereact/dropdown'
import { Menu } from 'primereact/menu'
import { Sidebar } from 'primereact/sidebar'
import { Link, NavLink, Route, Routes, useLocation, useMatch } from 'react-router'
import { Checklist } from './Checklist'
import { ChecklistLibrary } from './ChecklistLibrary'
import { defaultTemplate, templates as initialTemplates } from './templates'
import type { ChecklistTemplate } from './completion'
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

function ChecklistEntry({ draft, fromLibrary, onChange, onComplete }: {
  draft?: ChecklistDraft
  fromLibrary: boolean
  onChange: (draft: ChecklistDraft) => void
  onComplete: (draft: ChecklistDraft) => ReturnType<typeof createCompletion>
}) {
  const [completedDraft, setCompletedDraft] = useState<ChecklistDraft | null>(null)
  const currentDraft = completedDraft ?? draft
  if (!currentDraft || currentDraft.template.status !== 'published') {
    return <main className="space-y-4 p-6 font-sans text-slate-900">
      <h1 className="text-xl font-semibold">Checklist no disponible</h1>
      <p>{currentDraft ? 'Esta plantilla todavía es un borrador.' : 'No se encontró esa plantilla.'}</p>
      <Link className="inline-flex min-h-11 items-center text-blue-700" to="/checklists">Volver a la biblioteca</Link>
    </main>
  }
  return <Checklist key={`${currentDraft.template.id}@${currentDraft.template.version}`} draft={currentDraft} fromLibrary={fromLibrary}
    onChange={onChange} onComplete={draftToFinish => {
      const inspection = onComplete(draftToFinish)
      setCompletedDraft(draftToFinish)
      return inspection
    }} />
}

function ChecklistPreview({ template, site, onClose }: { template: ChecklistTemplate; site: string; onClose: () => void }) {
  const [draft, setDraft] = useState<ChecklistDraft>({ template, site, answers: {} })
  return <Checklist preview draft={draft} fromLibrary onChange={setDraft}
    onComplete={() => { throw new Error('La vista previa no finaliza inspecciones') }} onClosePreview={onClose} />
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
  const [catalog, setCatalog] = useState<ChecklistTemplate[]>(initialTemplates)
  const [builderTemplate, setBuilderTemplate] = useState<ChecklistTemplate | null>(null)
  const [builderOpen, setBuilderOpen] = useState(false)
  const [previewTemplate, setPreviewTemplate] = useState<ChecklistTemplate | null>(null)
  const completionId = useRef(0)
  const templateId = useRef(0)
  const account = useRef<Menu>(null)
  const location = useLocation()
  const checklistRoute = useMatch('/checklist')
  const libraryRoute = useMatch('/checklists/:templateId')
  const versionedLibraryRoute = useMatch('/checklists/:templateId/:version')
  const selectedSite = site === allSites ? sites[0] : site
  function versionKey(template: ChecklistTemplate) { return `${template.id}@${template.version}` }
  function latestPublished(id: string) {
    return catalog.filter(item => item.id === id && item.status === 'published').sort((a, b) => b.version - a.version)[0]
  }
  const libraryTemplates = catalog.filter(item => item.status === 'draft' || latestPublished(item.id)?.version === item.version || Boolean(drafts[versionKey(item)]))
  const latestDefault = latestPublished(defaultTemplate.id) ?? defaultTemplate
  const defaultDraft = Object.values(drafts)
    .filter((draft): draft is ChecklistDraft => Boolean(draft && draft.template.id === defaultTemplate.id))
    .sort((left, right) => right.template.version - left.template.version)[0]

  function complete(draftToFinish: ChecklistDraft) {
    const completedAt = new Date()
    const inspection = createCompletion(draftToFinish, `demo-completed-${++completionId.current}`, completedAt)
    setToday(completedAt)
    setInspections(rows => [inspection, ...rows])
    setDrafts(current => {
      const next = { ...current }
      delete next[versionKey(draftToFinish.template)]
      return next
    })
    return inspection
  }

  function storeTemplateRevision(current: ChecklistTemplate[], template: ChecklistTemplate) {
    if (current.some(item => item.id === template.id && item.version === template.version && item.status === 'published')) return current
    return [...current.filter(item => !(item.id === template.id && item.version === template.version)), template]
  }
  function saveDraft(template: ChecklistTemplate) {
    setCatalog(current => storeTemplateRevision(current, template))
    setBuilderTemplate(template)
  }
  function publishTemplate(template: ChecklistTemplate) {
    setCatalog(current => storeTemplateRevision(current, template))
    setBuilderOpen(false)
    setBuilderTemplate(null)
    setPreviewTemplate(null)
  }
  function editTemplate(template: ChecklistTemplate) {
    const published = latestPublished(template.id)
    const resumable = template.status === 'draft'
      && (!published || template.version === published.version + 1) ? template : undefined
    const draft = resumable ?? (published
      ? catalog.find(item => item.id === published.id && item.status === 'draft' && item.version === published.version + 1)
        ?? { ...published, version: published.version + 1, status: 'draft' as const }
      : template)
    setCatalog(current => current.some(item => item.id === draft.id && item.version === draft.version)
      ? current : [...current, draft])
    setBuilderTemplate(draft)
    setBuilderOpen(true)
  }

  if (builderOpen && builderTemplate) {
    return <>
      <ChecklistBuilder initial={builderTemplate} previewOpen={previewTemplate !== null}
        onCancel={() => { setBuilderOpen(false); setBuilderTemplate(null) }}
        onSave={saveDraft} onPreview={setPreviewTemplate} onPublish={publishTemplate} />
      <Dialog header="Vista previa" visible={previewTemplate !== null} onHide={() => setPreviewTemplate(null)} modal className="mx-4 w-full max-w-3xl">
        {previewTemplate && <ChecklistPreview key={`preview-${previewTemplate.id}-${previewTemplate.version}`} template={previewTemplate} site={selectedSite} onClose={() => setPreviewTemplate(null)} />}
      </Dialog>
    </>
  }

  if (checklistRoute || libraryRoute || versionedLibraryRoute) {
    const route = versionedLibraryRoute ?? libraryRoute
    const requested = versionedLibraryRoute?.params.version
      ? catalog.find(item => item.id === versionedLibraryRoute.params.templateId && item.status === 'published' && item.version === Number(versionedLibraryRoute.params.version))
      : undefined
    const routeLatest = latestPublished(route?.params.templateId ?? '')
    const requestedAllowed = Boolean(requested && (routeLatest?.version === requested.version || drafts[versionKey(requested)]))
    const retainedDraft = route && !versionedLibraryRoute
      ? Object.values(drafts).filter((item): item is ChecklistDraft => Boolean(item && item.template.id === route.params.templateId))
        .sort((left, right) => right.template.version - left.template.version)[0]
      : undefined
    const unpublishedTemplate = route && !versionedLibraryRoute
      ? catalog.filter(item => item.id === route.params.templateId && item.status === 'draft')
        .sort((left, right) => right.version - left.version)[0]
      : undefined
    const selected = checklistRoute ? defaultDraft?.template ?? latestDefault : versionedLibraryRoute
      ? requested && requestedAllowed ? requested : undefined
      : retainedDraft?.template ?? routeLatest ?? unpublishedTemplate
    const draft = selected
      ? selected.status === 'published'
        ? drafts[versionKey(selected)] ?? { template: selected, site: selectedSite, answers: {} }
        : { template: selected, site: selectedSite, answers: {} }
      : undefined
    return <ChecklistEntry key={location.key} draft={draft} fromLibrary={Boolean(libraryRoute || versionedLibraryRoute)}
      onChange={updated => setDrafts(current => ({ ...current, [versionKey(updated.template)]: updated }))} onComplete={complete} />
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
            <Route path="checklists" element={<ChecklistLibrary templates={libraryTemplates} drafts={drafts}
              onCreate={() => { setBuilderTemplate({ id: `plantilla-demo-${++templateId.current}`, title: '', description: '', version: 1, status: 'draft', questions: [] }); setBuilderOpen(true) }}
              onEdit={editTemplate} />} />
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
