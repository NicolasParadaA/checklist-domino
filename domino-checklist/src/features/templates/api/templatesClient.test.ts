import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createTemplatesClient, type SaveTemplateDraftInput } from './templatesClient'

const draft = {
  id: 'version-a1', template_id: 'template-a', version: 1, title: 'Montacargas',
  area: 'vehicles', items: ['Luces', 'Frenos'], published_at: null,
}
const input: SaveTemplateDraftInput = {
  templateId: null, expectedVersionId: null, title: 'Montacargas', area: 'vehicles', items: ['Luces', 'Frenos'],
}
const publishTime = '2026-12-09T10:00:00+00:00'

function setup(body: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  }))
  const sdk = createClient('https://templates.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createTemplatesClient(sdk) }
}

describe('templates Data API client', () => {
  it('lists the newest version per template without changing item order', async () => {
    const latest = { ...draft, id: 'version-a2', version: 2 }
    const { client, fetch } = setup([latest, { ...draft, published_at: publishTime }])
    await expect(client.list()).resolves.toEqual({ ok: true, data: [{
      id: 'version-a2', templateId: 'template-a', version: 2, title: 'Montacargas', area: 'vehicles',
      items: ['Luces', 'Frenos'], publishedAt: null,
    }] })
    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe('/rest/v1/checklist_template_versions')
    expect(url.searchParams.get('select')).toBe('id,template_id,version,title,area,items,published_at')
    expect(url.searchParams.get('order')).toBe('version.desc')
  })

  it('sends only the named save arguments including explicit nulls on create', async () => {
    const { client, fetch } = setup(draft)
    await expect(client.saveDraft(input)).resolves.toMatchObject({ ok: true, data: { id: draft.id, publishedAt: null } })
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_save_draft')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).toBe('application/vnd.pgrst.object+json')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_template_id: null, p_expected_version_id: null, p_title: 'Montacargas',
      p_area: 'vehicles', p_items: ['Luces', 'Frenos'],
    })
  })

  it('publishes exactly the selected draft version', async () => {
    const { client, fetch } = setup({ ...draft, published_at: publishTime })
    await expect(client.publish('template-a', 'version-a1')).resolves.toMatchObject({
      ok: true, data: { id: 'version-a1', publishedAt: publishTime },
    })
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_publish')
    expect(JSON.parse(String(request?.body))).toEqual({ p_template_id: 'template-a', p_version_id: 'version-a1' })
  })

  it('reports access denial without exposing backend details or retrying', async () => {
    const { client, fetch } = setup({ code: '42501', message: 'Internal permission details' }, 403)
    await expect(client.publish('template-a', 'version-a1')).resolves.toEqual({ ok: false, reason: 'unauthorized' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('does not confirm publication when the API returns a different version', async () => {
    const { client, fetch } = setup({ ...draft, id: 'version-a2', published_at: publishTime })
    await expect(client.publish('template-a', 'version-a1')).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
