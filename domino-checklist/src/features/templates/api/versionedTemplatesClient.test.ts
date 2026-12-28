import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { VersionedAnswerDefinition } from '../model/versionedAnswerModel'
import {
  createVersionedTemplatesClient,
  type SaveVersionedTemplateDraftInput,
} from './versionedTemplatesClient'

const versionId = '11111111-1111-4111-8111-111111111111'
const templateId = '22222222-2222-4222-8222-222222222222'
const otherTemplateId = '33333333-3333-4333-8333-333333333333'
const otherVersionId = '44444444-4444-4444-8444-444444444444'
const draftRevision = '55555555-5555-4555-8555-555555555555'
const nextRevision = '66666666-6666-4666-8666-666666666666'
const creationKey = '77777777-7777-4777-8777-777777777777'
const publishedAt = '2026-12-09T10:00:00.123456+00:00'

const definition: VersionedAnswerDefinition = {
  default_options: [
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', label: 'Conforme', outcome: 'favorable', credit: 'full' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
    { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
  ],
  questions: [
    { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', prompt: 'Luces', weight: 5 },
    {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      prompt: 'Frenos',
      weight: 5,
      options: [
        { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', label: 'Aplica', outcome: 'informative', credit: 'full' },
        { id: '10101010-1010-4010-8010-101010101010', label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
      ],
    },
  ],
  audit: { enabled: true, passing_percent: 80 },
}

function draftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: versionId,
    template_id: templateId,
    version: 3,
    title: 'Montacargas',
    area: 'vehicles',
    items: ['Luces', 'Frenos'],
    published_at: null,
    answer_schema: 2,
    answer_model: definition,
    draft_revision: draftRevision,
    ...overrides,
  }
}

const expectedDraft = {
  id: versionId,
  templateId,
  version: 3,
  title: 'Montacargas',
  area: 'vehicles',
  items: ['Luces', 'Frenos'],
  publishedAt: null,
  draftRevision,
  definition,
}

function setup(body: unknown, status = 200, fails = false) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    if (fails) throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(body), {
      status, headers: { 'Content-Type': 'application/json' },
    })
  })
  const sdk = createClient('https://templates.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return { fetch, client: createVersionedTemplatesClient(sdk) }
}

const createInput = {
  templateId: null, creationKey, title: 'Montacargas', area: 'vehicles', definition,
} satisfies SaveVersionedTemplateDraftInput
const updateInput = {
  templateId, expectedVersionId: versionId, expectedDraftRevision: draftRevision,
  title: 'Montacargas', area: 'vehicles', definition,
} satisfies SaveVersionedTemplateDraftInput

const failureLanes = [
  ['42501', 'unauthorized'],
  ['40001', 'stale'],
  ['P0002', 'stale'],
  ['22023', 'invalid'],
  ['55000', 'invalid'],
  ['PGRST202', 'unsupported'],
  ['XX000', 'unconfirmed'],
] as const

describe('versioned templates read client', () => {
  it('reads one exact JSONB version without object-accept negotiation', async () => {
    const { client, fetch } = setup(draftRow())
    await expect(client.read(versionId)).resolves.toEqual({ ok: true, data: expectedDraft })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_v2_read')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe('application/vnd.pgrst.object+json')
    expect(JSON.parse(String(request?.body))).toEqual({ p_version_id: versionId })
  })

  it('reads published versions without a draft revision and normalizes returned UUIDs', async () => {
    const { client } = setup(draftRow({
      id: versionId.toUpperCase(), template_id: templateId.toUpperCase(),
      published_at: publishedAt, draft_revision: null,
    }))
    await expect(client.read(versionId)).resolves.toEqual({
      ok: true, data: { ...expectedDraft, publishedAt, draftRevision: null },
    })
  })

  it('returns success null only for an SQL null sidecar', async () => {
    const { client, fetch } = setup(null)
    await expect(client.read(versionId)).resolves.toEqual({ ok: true, data: null })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('refuses malformed or foreign rows instead of treating them as absence', async () => {
    const cases: Array<[string, unknown]> = [
      ['foreign version', draftRow({ id: otherVersionId })],
      ['other answer schema', draftRow({ answer_schema: 1 })],
      ['malformed definition', draftRow({ answer_model: { ...definition, default_options: [] } })],
      ['draft without revision', draftRow({ draft_revision: null })],
      ['published with revision', draftRow({ published_at: publishedAt, draft_revision: draftRevision })],
      ['invalid published instant', draftRow({ published_at: '2026-12-09' })],
      ['reordered items', draftRow({ items: ['Frenos', 'Luces'] })],
      ['mismatched item text', draftRow({ items: ['Luces', 'Luces'] })],
      ['extra item', draftRow({ items: ['Luces', 'Frenos', 'Cinturón'] })],
      ['invalid version number', draftRow({ version: 0 })],
      ['unknown area', draftRow({ area: 'office' })],
      ['blank title', draftRow({ title: '   ' })],
      ['array response', [draftRow()]],
      ['string response', 'null'],
    ]
    for (const [name, row] of cases) {
      const { client, fetch } = setup(row)
      await expect(client.read(versionId), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('maps read failure lanes and transport losses without retrying', async () => {
    for (const [code, reason] of failureLanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.read(versionId), code).resolves.toEqual({ ok: false, reason })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.read(versionId)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects a non-UUID version id before any read', async () => {
    const { client, fetch } = setup(draftRow())
    await expect(client.read('not-a-uuid')).resolves.toEqual({ ok: false, reason: 'invalid' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('versioned templates save draft client', () => {
  it('creates a new template with the exact creation key and null predecessors', async () => {
    const { client, fetch } = setup(draftRow({ version: 1, draft_revision: nextRevision }))
    await expect(client.saveDraft(createInput)).resolves.toEqual({
      ok: true, data: { ...expectedDraft, version: 1, draftRevision: nextRevision },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_v2_save_draft')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe('application/vnd.pgrst.object+json')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_template_id: null,
      p_expected_version_id: null,
      p_title: 'Montacargas',
      p_area: 'vehicles',
      p_definition: definition,
      p_expected_draft_revision: null,
      p_creation_key: creationKey,
    })
  })

  it('edits an existing v2 draft in place with exact version and revision tokens', async () => {
    const { client, fetch } = setup(draftRow({ draft_revision: nextRevision }))
    await expect(client.saveDraft(updateInput)).resolves.toEqual({
      ok: true, data: { ...expectedDraft, draftRevision: nextRevision },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const body = JSON.parse(String(fetch.mock.calls[0][1]?.body))
    expect(body).toEqual({
      p_template_id: templateId,
      p_expected_version_id: versionId,
      p_title: 'Montacargas',
      p_area: 'vehicles',
      p_definition: definition,
      p_expected_draft_revision: draftRevision,
      p_creation_key: null,
    })
  })

  it('bootstraps a v1 draft or clones a published version with a null revision token', async () => {
    const input: SaveVersionedTemplateDraftInput = { ...updateInput, expectedDraftRevision: null }
    for (const row of [
      draftRow({ version: 2, draft_revision: nextRevision }),
      draftRow({ id: otherVersionId, version: 4, draft_revision: nextRevision }),
    ]) {
      const { client, fetch } = setup(row)
      const result = await client.saveDraft(input)
      expect(result).toMatchObject({ ok: true, data: { templateId, publishedAt: null, draftRevision: nextRevision } })
      expect(fetch).toHaveBeenCalledTimes(1)
      const body = JSON.parse(String(fetch.mock.calls[0][1]?.body))
      expect(body.p_expected_draft_revision).toBeNull()
      expect(body.p_creation_key).toBeNull()
      expect(body.p_expected_version_id).toBe(versionId)
      expect(body.p_template_id).toBe(templateId)
    }
  })

  it('refuses malformed, published or foreign save responses without retrying', async () => {
    const cases: Array<[string, SaveVersionedTemplateDraftInput, unknown]> = [
      ['published response', createInput, draftRow({ published_at: publishedAt, draft_revision: null })],
      ['draft without revision', createInput, draftRow({ draft_revision: null })],
      ['other answer schema', createInput, draftRow({ answer_schema: 1 })],
      ['malformed definition', createInput, draftRow({ answer_model: { ...definition, audit: { enabled: false, passing_percent: 10 } } })],
      ['invalid published instant', createInput, draftRow({ published_at: 'yesterday' })],
      ['wrong template id on update', updateInput, draftRow({ template_id: otherTemplateId, draft_revision: nextRevision })],
      ['in-place edit returns another version', updateInput, draftRow({ id: otherVersionId, draft_revision: nextRevision })],
      ['in-place edit returns the pre-save revision', updateInput, draftRow()],
      ['items out of order', createInput, draftRow({ items: ['Frenos', 'Luces'] })],
      ['malformed returned id', createInput, draftRow({ id: 'not-a-uuid' })],
      ['string response', createInput, 'saved'],
    ]
    for (const [name, input, row] of cases) {
      const { client, fetch } = setup(row)
      await expect(client.saveDraft(input), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('maps save failure lanes and transport losses without retrying or replacing the creation key', async () => {
    for (const [code, reason] of failureLanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.saveDraft(createInput), code).resolves.toEqual({ ok: false, reason })
      expect(fetch).toHaveBeenCalledTimes(1)
      const body = JSON.parse(String(fetch.mock.calls[0][1]?.body))
      expect(body.p_creation_key).toBe(creationKey)
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.saveDraft(createInput)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects malformed local tokens, title, area or definition before any write', async () => {
    const missingKey = { templateId: null, title: 'Montacargas', area: 'vehicles', definition } as unknown as SaveVersionedTemplateDraftInput
    const cases: Array<[string, SaveVersionedTemplateDraftInput]> = [
      ['invalid creation key', { ...createInput, creationKey: 'not-a-uuid' }],
      ['missing creation key', missingKey],
      ['invalid template id', { ...updateInput, templateId: 'not-a-uuid' }],
      ['invalid expected version id', { ...updateInput, expectedVersionId: 'not-a-uuid' }],
      ['invalid expected draft revision', { ...updateInput, expectedDraftRevision: 'not-a-uuid' }],
      ['malformed definition', {
        ...createInput, definition: { ...definition, questions: [{ id: 'bad', prompt: 'Luces', weight: 1 }] },
      } as unknown as SaveVersionedTemplateDraftInput],
      ['blank title', { ...createInput, title: '  ' }],
      ['unknown area', { ...createInput, area: 'office' } as unknown as SaveVersionedTemplateDraftInput],
    ]
    for (const [name, input] of cases) {
      const { client, fetch } = setup(draftRow())
      await expect(client.saveDraft(input), name).resolves.toEqual({ ok: false, reason: 'invalid' })
      expect(fetch, name).not.toHaveBeenCalled()
    }
  })
})
