import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { TEMPLATE_AREAS, type TemplateArea, type TemplateVersion, type TemplatesClient } from './templatesClient'

const AREAS: Record<TemplateArea, string> = {
  premises: 'Instalaciones', vehicles: 'Vehículos', prevention: 'Prevención',
}

type Item = { id: number; text: string }
type Form = { base: TemplateVersion | null; title: string; area: TemplateArea; items: Item[] }
type Notice = { severity: 'error' | 'success'; text: string }
type LibraryStatus = 'all' | 'draft' | 'published'

export function TemplatesPanel({ client }: { client: TemplatesClient }) {
  const nextId = useRef(0)
  const [versions, setVersions] = useState<readonly TemplateVersion[]>([])
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [form, setForm] = useState<Form | null>(null)
  const [writing, setWriting] = useState(false)
  const [requiresRefresh, setRequiresRefresh] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<LibraryStatus>('all')

  useEffect(() => {
    let active = true
    void client.list().then((result) => {
      if (!active) return
      if (result.ok) {
        setVersions(result.data)
        setLoad('ready')
      } else setLoad('error')
    })
    return () => { active = false }
  }, [client])

  const query = search.trim().toLocaleLowerCase('es')
  const matchingVersions = versions.filter((version) => {
    const versionStatus = version.publishedAt ? 'published' : 'draft'
    return (status === 'all' || status === versionStatus) && version.title.toLocaleLowerCase('es').includes(query)
  })
  const busy = writing || load === 'loading'
  const editable = !busy && !requiresRefresh && load === 'ready'
  const title = form?.title.trim() ?? ''
  const items = form?.items.map((item) => item.text.trim()) ?? []
  const base = form?.base
  const canSave = editable && !!title && items.every(Boolean)
  const canPublish = canSave && base && !base.publishedAt && items.length > 0 &&
    title === base.title && form?.area === base.area && items.length === base.items.length &&
    items.every((item, index) => item === base.items[index])

  function makeItem(text = ''): Item {
    return { id: ++nextId.current, text }
  }

  function open(version: TemplateVersion | null) {
    setForm({
      base: version, title: version?.title ?? '', area: version?.area ?? 'vehicles',
      items: version ? version.items.map(makeItem) : [makeItem()],
    })
    setNotice(null)
  }

  function patch(change: Partial<Form>) {
    setForm((current) => current ? { ...current, ...change } : current)
  }

  async function refresh() {
    setLoad('loading')
    const result = await client.list()
    if (!result.ok) {
      setLoad('error')
      return
    }
    setVersions(result.data)
    setLoad('ready')
    if (requiresRefresh) setForm(null)
    setRequiresRefresh(false)
    setNotice(null)
  }

  function move(index: number, offset: number) {
    if (!form) return
    const reordered = [...form.items]
    const target = index + offset
    if (target < 0 || target >= reordered.length) return
    ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
    patch({ items: reordered })
  }

  async function write(publish: boolean) {
    if (!form || !canSave || (publish && !canPublish)) return
    setWriting(true)
    setNotice(null)
    const result = publish && base
      ? await client.publish(base.templateId, base.id)
      : await client.saveDraft({ templateId: base?.templateId ?? null, expectedVersionId: base?.id ?? null,
          title, area: form.area, items })
    setWriting(false)
    if (result.ok) {
      const version = result.data
      setVersions((previous) => [version, ...previous.filter((entry) => entry.templateId !== version.templateId)])
      open(version)
      setNotice({ severity: 'success', text: `${publish ? 'Versión publicada' : 'Borrador guardado'}: v${version.version}.` })
      return
    }
    const refreshFirst = result.reason === 'stale' || result.reason === 'unconfirmed'
    setRequiresRefresh(refreshFirst)
    const text = refreshFirst
      ? 'No pudimos confirmar el estado de la plantilla. Actualizar la lista cierra este formulario; revisa la lista antes de volver a guardar.'
      : result.reason === 'unauthorized' ? 'No tienes permiso para administrar plantillas.'
        : 'Revisa el título, el área y los ítems antes de guardar.'
    setNotice({ severity: 'error', text })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void write(false)
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6" aria-labelledby="templates-heading">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="templates-heading" className="m-0 text-2xl font-semibold tracking-tight">Plantillas</h2>
          <p className="m-0 mt-1 text-sm text-slate-600">Biblioteca de checklists y sus versiones.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" icon="pi pi-plus" label="Nueva plantilla" onClick={() => open(null)} disabled={!editable} />
          <Button type="button" label="Actualizar lista" outlined onClick={() => void refresh()} disabled={busy} />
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
                <button type="button" disabled={!editable} onClick={() => open(version)} aria-pressed={base?.id === version.id}
                  aria-label={`${version.title} · ${AREAS[version.area]} · v${version.version} · ${version.publishedAt ? 'Publicada' : 'Borrador'}`}
                  className="grid min-h-11 w-full cursor-pointer items-center justify-items-start gap-2 border-0 bg-white px-4 py-4 text-left text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 aria-pressed:bg-blue-50 disabled:cursor-default disabled:opacity-60 sm:grid-cols-3 sm:gap-3">
                  <span className="max-w-full text-base font-semibold wrap-anywhere">{version.title}</span>
                  <span className="text-sm text-slate-600">{AREAS[version.area]} · v{version.version}</span>
                  <span className={`rounded-md px-2 py-1 text-xs font-semibold ${version.publishedAt ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
                    {version.publishedAt ? 'Publicada' : 'Borrador'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {notice && <Message severity={notice.severity} text={notice.text} />}
      {form && (
        <form className="flex flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 sm:p-6" onSubmit={submit}>
          {base?.publishedAt && <p className="m-0 text-sm text-slate-600">Guardar cambios crea un borrador nuevo.</p>}
          <label className="flex flex-col gap-1 text-sm font-medium">
            Título
            <InputText value={form.title} disabled={!editable} onChange={(event) => patch({ title: event.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Área
            <select className="p-inputtext p-component min-h-11 w-full" value={form.area} disabled={!editable}
              onChange={(event) => patch({ area: event.target.value as TemplateArea })}>
              {TEMPLATE_AREAS.map((area) => <option key={area} value={area}>{AREAS[area]}</option>)}
            </select>
          </label>
          {form.items.map((item, index) => (
            <div key={item.id} className="flex flex-col gap-2 rounded-xl border border-solid border-slate-200 p-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                Ítem {index + 1}
                <InputText value={item.text} disabled={!editable} onChange={(event) => patch({ items: form.items.map((entry) =>
                  entry.id === item.id ? { ...entry, text: event.target.value } : entry) })} />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" text label="Subir" aria-label={`Subir ítem ${index + 1}`}
                  disabled={!editable || index === 0} onClick={() => move(index, -1)} />
                <Button type="button" text label="Bajar" aria-label={`Bajar ítem ${index + 1}`}
                  disabled={!editable || index === form.items.length - 1} onClick={() => move(index, 1)} />
                <Button type="button" text label="Eliminar" aria-label={`Eliminar ítem ${index + 1}`} disabled={!editable}
                  onClick={() => patch({ items: form.items.filter((entry) => entry.id !== item.id) })} />
              </div>
            </div>
          ))}
          <Button type="button" text label="Agregar ítem" disabled={!editable}
            onClick={() => patch({ items: [...form.items, makeItem()] })} />
          <aside className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700" aria-label="Funciones pendientes">
            <p className="m-0"><span className="font-semibold">Próximamente:</span> secciones y descripción, reglas de respuesta y evidencia por ítem, y vista previa.</p>
          </aside>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" label="Guardar borrador" disabled={!canSave} />
            <Button type="button" outlined label="Publicar versión" disabled={!canPublish} onClick={() => void write(true)} />
          </div>
          <p className="m-0 text-sm text-slate-600">Para publicar, guarda el borrador con al menos un ítem.</p>
        </form>
      )}
    </section>
  )
}
