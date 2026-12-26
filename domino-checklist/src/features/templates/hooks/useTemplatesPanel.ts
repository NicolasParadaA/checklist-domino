import { useEffect, useRef, useState } from 'react'
import type { TemplateArea } from '../../../shared/kernel/workAreas'
import type { TemplateVersion, TemplatesClient } from '../api/templatesClient'
import {
  canPublishTemplate,
  canSaveTemplate,
  draftItems,
  draftTitle,
  moveTemplateItem,
  type TemplateEditorForm,
  type TemplateItem,
} from '../model/templateRules'

export type TemplateNotice =
  | { readonly kind: 'success'; readonly action: 'saved' | 'published'; readonly version: TemplateVersion }
  | { readonly kind: 'failure'; readonly reason: 'refresh-required' | 'unauthorized' | 'invalid' }

export function useTemplatesPanel(client: TemplatesClient) {
  const nextId = useRef(0)
  const [versions, setVersions] = useState<readonly TemplateVersion[]>([])
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [form, setForm] = useState<TemplateEditorForm | null>(null)
  const [writing, setWriting] = useState(false)
  const [requiresRefresh, setRequiresRefresh] = useState(false)
  const [notice, setNotice] = useState<TemplateNotice | null>(null)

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
  const title = form ? draftTitle(form) : ''
  const items = form ? draftItems(form) : []
  const base = form?.base ?? null
  const canSave = canSaveTemplate(form, editable)
  const canPublish = canPublishTemplate(form, editable)

  function makeItem(text = ''): TemplateItem {
    return { id: ++nextId.current, text }
  }

  function open(version: TemplateVersion | null) {
    setForm({
      base: version, title: version?.title ?? '', area: version?.area ?? 'vehicles',
      items: version ? version.items.map(makeItem) : [makeItem()],
    })
    setNotice(null)
  }

  function patch(change: Partial<TemplateEditorForm>) {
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
    const reordered = moveTemplateItem(form.items, index, offset)
    if (!reordered) return
    patch({ items: reordered })
  }

  function changeTitle(value: string) {
    patch({ title: value })
  }

  function changeArea(value: TemplateArea) {
    patch({ area: value })
  }

  function changeItemText(id: number, value: string) {
    if (!form) return
    patch({ items: form.items.map((entry) => entry.id === id ? { ...entry, text: value } : entry) })
  }

  function removeItem(id: number) {
    if (!form) return
    patch({ items: form.items.filter((entry) => entry.id !== id) })
  }

  function addItem() {
    if (!form) return
    patch({ items: [...form.items, makeItem()] })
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
      setNotice({ kind: 'success', action: publish ? 'published' : 'saved', version })
      return
    }
    const refreshFirst = result.reason === 'stale' || result.reason === 'unconfirmed'
    setRequiresRefresh(refreshFirst)
    setNotice({
      kind: 'failure',
      reason: refreshFirst ? 'refresh-required' : result.reason === 'unauthorized' ? 'unauthorized' : 'invalid',
    })
  }

  return {
    versions,
    load,
    form,
    busy,
    editable,
    canSave,
    canPublish,
    notice,
    open,
    refresh,
    move,
    changeTitle,
    changeArea,
    changeItemText,
    removeItem,
    addItem,
    saveDraft: () => write(false),
    publish: () => write(true),
  }
}
