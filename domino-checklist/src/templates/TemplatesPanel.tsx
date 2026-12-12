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

export function TemplatesPanel({ client }: { client: TemplatesClient }) {
  const nextId = useRef(0)
  const [versions, setVersions] = useState<readonly TemplateVersion[]>([])
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [form, setForm] = useState<Form | null>(null)
  const [writing, setWriting] = useState(false)
  const [requiresRefresh, setRequiresRefresh] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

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
    <section className="templates-panel" aria-labelledby="templates-heading">
      <h2 id="templates-heading">Plantillas</h2>
      {load === 'loading' && <p role="status">Cargando plantillas…</p>}
      {load === 'error' && (
        <Message className="templates-panel__notice" severity="error" text="No pudimos cargar las plantillas." />
      )}
      <div className="templates-panel__actions">
        <Button type="button" text label="Nueva plantilla" onClick={() => open(null)} disabled={!editable} />
        <Button type="button" text label="Actualizar lista" onClick={() => void refresh()} disabled={busy} />
      </div>
      {load === 'ready' && versions.length === 0 && <p>No hay plantillas todavía.</p>}
      {versions.map((version) => (
        <Button
          key={version.id}
          type="button"
          outlined
          label={`${version.title} · ${AREAS[version.area]} · v${version.version} · ${version.publishedAt ? 'Publicada' : 'Borrador'}`}
          disabled={!editable}
          onClick={() => open(version)}
          aria-pressed={base?.id === version.id}
          className="templates-panel__version"
        />
      ))}
      {notice && <Message className="templates-panel__notice" severity={notice.severity} text={notice.text} />}
      {form && (
        <form className="templates-panel__form" onSubmit={submit}>
          {base?.publishedAt && <p className="templates-panel__note">Guardar cambios crea un borrador nuevo.</p>}
          <div className="templates-panel__field">
            <label htmlFor="template-title">Título</label>
            <InputText id="template-title" value={form.title} disabled={!editable} onChange={(event) => patch({ title: event.target.value })} />
          </div>
          <div className="templates-panel__field">
            <label htmlFor="template-area">Área</label>
            <select
              id="template-area"
              className="p-inputtext p-component"
              value={form.area}
              disabled={!editable}
              onChange={(event) => patch({ area: event.target.value as TemplateArea })}
            >
              {TEMPLATE_AREAS.map((area) => <option key={area} value={area}>{AREAS[area]}</option>)}
            </select>
          </div>
          {form.items.map((item, index) => (
            <div key={item.id} className="templates-panel__item">
              <div className="templates-panel__field">
                <label htmlFor={`template-item-${item.id}`}>Ítem {index + 1}</label>
                <InputText id={`template-item-${item.id}`} value={item.text} disabled={!editable}
                  onChange={(event) => patch({ items: form.items.map((entry) =>
                    entry.id === item.id ? { ...entry, text: event.target.value } : entry) })} />
              </div>
              <div className="templates-panel__actions">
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
          <div className="templates-panel__actions templates-panel__submit">
            <Button type="submit" label="Guardar borrador" disabled={!canSave} />
            <Button type="button" outlined label="Publicar versión" disabled={!canPublish} onClick={() => void write(true)} />
          </div>
          <p className="templates-panel__note">Para publicar, guarda el borrador con al menos un ítem.</p>
        </form>
      )}
    </section>
  )
}
