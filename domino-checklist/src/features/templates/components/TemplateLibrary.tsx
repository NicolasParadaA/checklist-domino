import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { useState } from 'react'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { TemplateVersion } from '../api/templatesClient'
import { filterTemplateVersions, type LibraryStatus } from '../model/templateRules'

type TemplateLibraryProps = {
  versions: readonly TemplateVersion[]
  load: 'loading' | 'ready' | 'error'
  busy: boolean
  editable: boolean
  activeVersionId: string | null
  onNew: () => void
  onRefresh: () => void
  onOpen: (version: TemplateVersion) => void
}

export function TemplateLibrary({
  versions,
  load,
  busy,
  editable,
  activeVersionId,
  onNew,
  onRefresh,
  onOpen,
}: TemplateLibraryProps) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<LibraryStatus>('all')
  const matchingVersions = filterTemplateVersions(versions, search, status)

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="templates-heading" className="m-0 text-2xl font-semibold tracking-tight">Plantillas</h2>
          <p className="m-0 mt-1 text-sm text-slate-600">Biblioteca de checklists y sus versiones.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" icon="pi pi-plus" label="Nueva plantilla" onClick={onNew} disabled={!editable} />
          <Button type="button" label="Actualizar lista" outlined onClick={onRefresh} disabled={busy} />
        </div>
      </div>
      {load === 'loading' && <p role="status">Cargando plantillas…</p>}
      {load === 'error' && <Message severity="error" text="No pudimos cargar las plantillas." />}
      {load === 'ready' && versions.length === 0 && <p>No hay plantillas todavía.</p>}
      {versions.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            Buscar checklist
            <input type="search" className="p-inputtext p-component min-h-11 w-full min-w-0"
              value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            Estado de publicación
            <select className="p-inputtext p-component min-h-11 w-full min-w-0"
              value={status} onChange={(event) => setStatus(event.target.value as LibraryStatus)}>
              <option value="all">Todos los estados</option>
              <option value="draft">Borradores</option>
              <option value="published">Publicadas</option>
            </select>
          </label>
        </div>
      )}
      {load === 'ready' && versions.length > 0 && matchingVersions.length === 0 && (
        <p role="status" className="text-sm text-slate-600">No hay checklists que coincidan con los filtros.</p>
      )}
      {matchingVersions.length > 0 && (
        <div>
          <div aria-hidden="true" className="hidden grid-cols-3 gap-3 rounded-t-lg bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 sm:grid">
            <span>Nombre</span><span>Área y versión</span><span>Estado</span>
          </div>
          <ul className="m-0 list-none divide-y divide-solid divide-slate-200 p-0">
            {matchingVersions.map((version) => (
              <li key={version.id} className="min-w-0">
                <button type="button" disabled={!editable} onClick={() => onOpen(version)} aria-pressed={activeVersionId === version.id}
                  aria-label={`${version.title} · ${AREA_LABELS[version.area]} · v${version.version} · ${version.publishedAt ? 'Publicada' : 'Borrador'}`}
                  className="grid min-h-11 w-full cursor-pointer items-center justify-items-start gap-2 border-0 bg-white px-4 py-4 text-left text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 aria-pressed:bg-blue-50 disabled:cursor-default disabled:opacity-60 sm:grid-cols-3 sm:gap-3">
                  <span className="max-w-full text-base font-semibold wrap-anywhere">{version.title}</span>
                  <span className="text-sm text-slate-600">{AREA_LABELS[version.area]} · v{version.version}</span>
                  <span className={`rounded-md px-2 py-1 text-xs font-semibold ${version.publishedAt ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
                    {version.publishedAt ? 'Publicada' : 'Borrador'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
