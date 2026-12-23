import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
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
    <Stack component="section" aria-labelledby="templates-heading" spacing={2}>
      <Typography id="templates-heading" component="h2" variant="h5">Plantillas</Typography>
      {load === 'loading' && <Typography role="status">Cargando plantillas…</Typography>}
      {load === 'error' && <Alert severity="error">No pudimos cargar las plantillas.</Alert>}
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Button onClick={() => open(null)} disabled={!editable}>Nueva plantilla</Button>
        <Button onClick={() => void refresh()} disabled={busy}>Actualizar lista</Button>
      </Stack>
      {load === 'ready' && versions.length === 0 && <Typography>No hay plantillas todavía.</Typography>}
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
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
          {matchingVersions.map((version) => (
            <li key={version.id} className="min-w-0">
              <button type="button" disabled={!editable} onClick={() => open(version)} aria-pressed={base?.id === version.id}
                aria-label={`${version.title} · ${AREAS[version.area]} · v${version.version} · ${version.publishedAt ? 'Publicada' : 'Borrador'}`}
                className="flex h-full w-full flex-col gap-2 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-left text-slate-900 hover:border-blue-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 aria-pressed:border-blue-600 disabled:opacity-60">
                <span className="max-w-full text-base font-semibold wrap-anywhere">{version.title}</span>
                <span className="text-sm text-slate-600">{AREAS[version.area]} · v{version.version}</span>
                <span className={`rounded-full px-2 py-1 text-xs font-semibold ${version.publishedAt ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
                  {version.publishedAt ? 'Publicada' : 'Borrador'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}
      {form && (
        <Box component="form" onSubmit={submit}>
          <Stack spacing={2}>
            {base?.publishedAt && <Typography variant="body2">Guardar cambios crea un borrador nuevo.</Typography>}
            <TextField label="Título" value={form.title} disabled={!editable} onChange={(event) => patch({ title: event.target.value })} />
            <TextField select label="Área" value={form.area} disabled={!editable}
              onChange={(event) => patch({ area: event.target.value as TemplateArea })}>
              {TEMPLATE_AREAS.map((area) => <MenuItem key={area} value={area}>{AREAS[area]}</MenuItem>)}
            </TextField>
            {form.items.map((item, index) => (
              <Stack key={item.id} spacing={0.5}>
                <TextField label={`Ítem ${index + 1}`} value={item.text} disabled={!editable}
                  onChange={(event) => patch({ items: form.items.map((entry) =>
                    entry.id === item.id ? { ...entry, text: event.target.value } : entry) })} />
                <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', '& button': { minHeight: 44 } }}>
                  <Button aria-label={`Subir ítem ${index + 1}`} disabled={!editable || index === 0} onClick={() => move(index, -1)}>Subir</Button>
                  <Button aria-label={`Bajar ítem ${index + 1}`} disabled={!editable || index === form.items.length - 1} onClick={() => move(index, 1)}>Bajar</Button>
                  <Button aria-label={`Eliminar ítem ${index + 1}`} disabled={!editable}
                    onClick={() => patch({ items: form.items.filter((entry) => entry.id !== item.id) })}>Eliminar</Button>
                </Stack>
              </Stack>
            ))}
            <Button disabled={!editable} onClick={() => patch({ items: [...form.items, makeItem()] })}>Agregar ítem</Button>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button type="submit" variant="contained" disabled={!canSave}>Guardar borrador</Button>
              <Button variant="outlined" disabled={!canPublish} onClick={() => void write(true)}>Publicar versión</Button>
            </Stack>
            <Typography variant="body2" color="text.secondary">Para publicar, guarda el borrador con al menos un ítem.</Typography>
          </Stack>
        </Box>
      )}
    </Stack>
  )
}
