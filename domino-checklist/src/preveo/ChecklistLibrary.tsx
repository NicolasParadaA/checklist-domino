import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from 'primereact/button'
import { Column } from 'primereact/column'
import { DataTable } from 'primereact/datatable'
import { Dropdown } from 'primereact/dropdown'
import { InputText } from 'primereact/inputtext'
import { Paginator } from 'primereact/paginator'
import { Tag } from 'primereact/tag'
import { Link } from 'react-router'
import type { ChecklistDraft, ChecklistTemplate } from './completion'

type Props = {
  templates: ChecklistTemplate[]
  drafts: Partial<Record<string, ChecklistDraft>>
  onCreate: () => void
  onEdit: (template: ChecklistTemplate) => void
}

const statuses = [
  { label: 'Todos los estados', value: 'all' },
  { label: 'Publicados', value: 'published' },
  { label: 'Borradores', value: 'draft' },
]
const rows = 2

export function ChecklistLibrary({ templates, drafts, onCreate, onEdit }: Props) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [first, setFirst] = useState(0)
  const statusInput = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    // PrimeReact v10 updates defaultValue, but not the keyboard input's live value on reset.
    const input = statusInput.current
    if (input) input.value = input.defaultValue
  }, [status])
  const search = query.trim().toLocaleLowerCase('es')
  const filtered = templates.filter(item => (status === 'all' || status === item.status)
    && item.title.toLocaleLowerCase('es').includes(search))
  const page = filtered.slice(first, first + rows)

  function state(item: ChecklistTemplate) {
    const published = item.status === 'published'
    return <Tag value={`${published ? 'Publicado' : 'Borrador'} · v${item.version}`}
      className={published ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'} />
  }

  function action(item: ChecklistTemplate) {
    if (item.status === 'draft') return <span className="text-sm text-slate-600">Sin publicar</span>
    const draft = drafts[`${item.id}@${item.version}`]
    const label = draft ? `Continuar · ${draft.site} · v${draft.template.version}` : 'Iniciar'
    return <Link to={`/checklists/${item.id}/${item.version}`} aria-label={`${label}: ${item.title}`}
      className="inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-2">
      {label}
    </Link>
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Checklists</h2>
          <p className="text-sm text-slate-600">Plantillas de la demo. Solo podés iniciar versiones publicadas.</p>
        </div>
        <Button label="Crear checklist" icon="pi pi-plus" onClick={onCreate} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm font-medium">Buscar por nombre
          <InputText type="search" className="w-full min-w-0" value={query}
            onChange={event => { setQuery(event.target.value); setFirst(0) }} />
        </label>
        <div className="grid min-w-0 gap-1 text-sm font-medium">
          <span>Estado</span>
          <Dropdown focusInputRef={statusInput} ariaLabel="Estado" aria-label="Estado" pt={{ select: { 'aria-label': 'Estado' } }}
            className="w-full min-w-0" options={statuses} value={status}
            onChange={event => { setStatus(event.value); setFirst(0) }} />
        </div>
      </div>
      <p role="status" className="text-sm text-slate-600">{filtered.length
        ? `${filtered.length} ${filtered.length === 1 ? 'resultado' : 'resultados'}`
        : 'No hay checklists que coincidan con estos filtros.'}</p>
      {!filtered.length ? (
        <Button label="Restablecer filtros" outlined onClick={() => { setQuery(''); setStatus('all'); setFirst(0) }} />
      ) : <>
        <div role="region" aria-label="Tabla de checklists" className="hidden md:block">
          <DataTable value={page}>
            <Column field="title" header="Nombre" />
            <Column header="Estado y versión" body={state} />
            <Column header="Acción" body={(item: ChecklistTemplate) => <div className="flex flex-wrap items-center gap-2">{action(item)}<Button label={item.status === 'draft' ? 'Continuar editando' : 'Editar plantilla'} text onClick={() => onEdit(item)} /></div>} />
          </DataTable>
        </div>
        <ul aria-label="Fichas de checklists" className="divide-y divide-slate-200 md:hidden">
          {page.map(item => <li key={`${item.id}@${item.version}`} className="space-y-2 py-3">
            <h3 className="font-semibold">{item.title}</h3>
            {state(item)}
            <div className="flex flex-wrap items-center gap-2">{action(item)}<Button label={item.status === 'draft' ? 'Continuar editando' : 'Editar plantilla'} text onClick={() => onEdit(item)} /></div>
          </li>)}
        </ul>
        <Paginator first={first} rows={rows} totalRecords={filtered.length} alwaysShow={false}
          template="PrevPageLink CurrentPageReport NextPageLink" currentPageReportTemplate="{currentPage} de {totalPages}"
          pt={{ prevPageButton: { 'aria-label': 'Página anterior' }, nextPageButton: { 'aria-label': 'Página siguiente' } }}
          onPageChange={event => setFirst(event.first)} />
      </>}
    </section>
  )
}
