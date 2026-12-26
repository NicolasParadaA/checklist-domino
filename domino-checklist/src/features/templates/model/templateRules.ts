import type { TemplateArea } from '../../../shared/kernel/workAreas'
import type { TemplateVersion } from '../api/templatesClient'

export type TemplateItem = { readonly id: number; readonly text: string }

export type TemplateEditorForm = {
  readonly base: TemplateVersion | null
  readonly title: string
  readonly area: TemplateArea
  readonly items: readonly TemplateItem[]
}

export type LibraryStatus = 'all' | 'draft' | 'published'

export function filterTemplateVersions(
  versions: readonly TemplateVersion[],
  search: string,
  status: LibraryStatus,
): readonly TemplateVersion[] {
  const query = search.trim().toLocaleLowerCase('es')
  return versions.filter((version) => {
    const versionStatus = version.publishedAt ? 'published' : 'draft'
    return (status === 'all' || status === versionStatus) &&
      version.title.toLocaleLowerCase('es').includes(query)
  })
}

export function draftTitle(form: TemplateEditorForm): string {
  return form.title.trim()
}

export function draftItems(form: TemplateEditorForm): readonly string[] {
  return form.items.map((item) => item.text.trim())
}

export function canSaveTemplate(form: TemplateEditorForm | null, editable: boolean): boolean {
  if (!form || !editable) return false
  const title = draftTitle(form)
  const items = draftItems(form)
  return title.length > 0 && items.every((item) => item.length > 0)
}

export function canPublishTemplate(form: TemplateEditorForm | null, editable: boolean): boolean {
  if (!form || !form.base || form.base.publishedAt || !canSaveTemplate(form, editable)) return false
  const base = form.base
  const title = draftTitle(form)
  const items = draftItems(form)
  return items.length > 0 &&
    title === base.title &&
    form.area === base.area &&
    items.length === base.items.length &&
    items.every((item, index) => item === base.items[index])
}

export function moveTemplateItem(
  items: readonly TemplateItem[],
  index: number,
  offset: number,
): readonly TemplateItem[] | null {
  const target = index + offset
  const inBounds = (position: number) => Number.isInteger(position) && position >= 0 && position < items.length
  if (!inBounds(index) || !inBounds(target)) return null
  const reordered = [...items]
  ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
  return reordered
}
