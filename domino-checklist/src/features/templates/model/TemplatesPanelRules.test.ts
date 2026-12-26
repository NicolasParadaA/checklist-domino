import { expect, it } from 'vitest'
import type { TemplateVersion } from '../api/templatesClient'
import {
  canPublishTemplate,
  canSaveTemplate,
  draftItems,
  draftTitle,
  filterTemplateVersions,
  moveTemplateItem,
  type TemplateEditorForm,
} from './templateRules'

const draft: TemplateVersion = {
  id: 'v1', templateId: 'lifts', version: 1, title: 'Montacargas diario', area: 'vehicles',
  items: ['Baliza', 'Freno'], publishedAt: null,
}
const published: TemplateVersion = {
  ...draft, id: 'v2', templateId: 'weekly-lifts', version: 2, title: 'Montacargas semanal',
  items: ['Batería'], publishedAt: '2026-12-09T10:00:00Z',
}
const other: TemplateVersion = {
  ...draft, id: 'v3', templateId: 'kitchen', version: 1, title: 'Cocina', area: 'premises',
}

function form(base: TemplateVersion | null, overrides: Partial<TemplateEditorForm> = {}): TemplateEditorForm {
  return {
    base,
    title: base?.title ?? '',
    area: base?.area ?? 'vehicles',
    items: (base?.items ?? []).map((text, index) => ({ id: index + 1, text })),
    ...overrides,
  }
}

it('filters loaded versions by trimmed case-insensitive title and publication status', () => {
  const versions = [draft, published, other]
  expect(filterTemplateVersions(versions, '', 'all')).toEqual([draft, published, other])
  expect(filterTemplateVersions(versions, '  MONTACARGAS ', 'all')).toEqual([draft, published])
  expect(filterTemplateVersions(versions, 'montacargas', 'draft')).toEqual([draft])
  expect(filterTemplateVersions(versions, '', 'published')).toEqual([published])
  expect(filterTemplateVersions(versions, 'extintores', 'all')).toEqual([])
})

it('trims editor draft values and requires an editable, titled form with complete items', () => {
  const complete = form(null, {
    title: '  Montacargas  ',
    items: [{ id: 1, text: '  Baliza ' }, { id: 2, text: 'Freno' }],
  })
  expect(draftTitle(complete)).toBe('Montacargas')
  expect(draftItems(complete)).toEqual(['Baliza', 'Freno'])
  expect(canSaveTemplate(complete, true)).toBe(true)
  expect(canSaveTemplate(complete, false)).toBe(false)
  expect(canSaveTemplate(null, true)).toBe(false)
  expect(canSaveTemplate(form(null, { title: '   ', items: [{ id: 1, text: 'Baliza' }] }), true)).toBe(false)
  expect(canSaveTemplate(form(null, { title: 'Montacargas', items: [{ id: 1, text: '  ' }] }), true)).toBe(false)
})

it('only allows publishing an unchanged unpublished base version with at least one item', () => {
  const editable = form(draft)
  expect(canPublishTemplate(editable, true)).toBe(true)
  expect(canPublishTemplate(editable, false)).toBe(false)
  expect(canPublishTemplate(form(null), true)).toBe(false)
  expect(canPublishTemplate(form({ ...draft, publishedAt: '2026-12-09T10:00:00Z' }), true)).toBe(false)
  expect(canPublishTemplate(form(draft, { title: 'Montacargas revisado' }), true)).toBe(false)
  expect(canPublishTemplate(form(draft, { area: 'premises' }), true)).toBe(false)
  expect(canPublishTemplate(form(draft, {
    items: [{ id: 1, text: 'Freno' }, { id: 2, text: 'Baliza' }],
  }), true)).toBe(false)
  expect(canPublishTemplate(form(draft, {
    items: [{ id: 1, text: 'Baliza' }, { id: 2, text: 'Freno' }, { id: 3, text: 'Luces' }],
  }), true)).toBe(false)
  expect(canPublishTemplate(form({ ...draft, items: [] }), true)).toBe(false)
})

it('reorders items without mutating the original array and ignores out-of-range moves', () => {
  const items = [{ id: 1, text: 'Uno' }, { id: 2, text: 'Dos' }, { id: 3, text: 'Tres' }]
  expect(moveTemplateItem(items, 1, -1)).toEqual([items[1], items[0], items[2]])
  expect(moveTemplateItem(items, 1, 1)).toEqual([items[0], items[2], items[1]])
  expect(items.map((item) => item.text)).toEqual(['Uno', 'Dos', 'Tres'])
  expect(moveTemplateItem(items, 0, -1)).toBeNull()
  expect(moveTemplateItem(items, 2, 1)).toBeNull()
})

it('ignores non-integer or out-of-range source and destination moves without mutating items', () => {
  const items = [{ id: 1, text: 'Uno' }, { id: 2, text: 'Dos' }, { id: 3, text: 'Tres' }]
  expect(moveTemplateItem(items, -1, 1)).toBeNull()
  expect(moveTemplateItem(items, items.length, -1)).toBeNull()
  expect(moveTemplateItem(items, 0.5, 1)).toBeNull()
  expect(moveTemplateItem(items, 1, 0.5)).toBeNull()
  expect(moveTemplateItem(items, Number.NaN, 1)).toBeNull()
  expect(moveTemplateItem(items, 1, Number.NaN)).toBeNull()
  expect(moveTemplateItem(items, 0, -1)).toBeNull()
  expect(moveTemplateItem(items, 2, 1)).toBeNull()
  expect(items.map((item) => item.text)).toEqual(['Uno', 'Dos', 'Tres'])
})
