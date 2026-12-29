import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { VersionedAnswerDefinition } from '../model/versionedAnswerModel'
import { createVersionedTemplatesClient } from './versionedTemplatesClient'

const versionId = '11111111-1111-4111-8111-111111111111'
const templateId = '22222222-2222-4222-8222-222222222222'
const otherTemplateId = '33333333-3333-4333-8333-333333333333'
const otherVersionId = '44444444-4444-4444-8444-444444444444'
const thirdVersionId = '66666666-6666-4666-8666-666666666666'
const thirdTemplateId = '77777777-7777-4777-8777-777777777777'
const fourthVersionId = '88888888-8888-4888-8888-888888888888'
const fourthTemplateId = '99999999-9999-4999-8999-999999999999'
const draftRevision = '55555555-5555-4555-8555-555555555555'
const publishedAt = '2026-12-09T10:00:00.123456+00:00'

const definition: VersionedAnswerDefinition = {
  default_options: [
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', label: 'Conforme', outcome: 'favorable', credit: 'full' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
    { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
  ],
  questions: [
    { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', prompt: 'Luces', weight: 5 },
  ],
  audit: { enabled: true, passing_percent: 80 },
}

function listRow(overrides: Record<string, unknown> = {}) {
  return {
    id: versionId,
    template_id: templateId,
    version: 3,
    title: 'Montacargas',
    area: 'vehicles',
    published_at: publishedAt,
    answer_schema: 2,
    draft_revision: null,
    ...overrides,
  }
}

function v2DraftRow(overrides: Record<string, unknown> = {}) {
  return listRow({
    published_at: null,
    answer_schema: 2,
    draft_revision: draftRevision,
    ...overrides,
  })
}

function v1DraftRow(overrides: Record<string, unknown> = {}) {
  return listRow({
    version: 1,
    title: 'Legado',
    area: 'premises',
    published_at: null,
    answer_schema: 1,
    draft_revision: null,
    ...overrides,
  })
}

function v1PublishedRow(overrides: Record<string, unknown> = {}) {
  return v1DraftRow({ published_at: publishedAt, ...overrides })
}

function publishedVersionRow(overrides: Record<string, unknown> = {}) {
  return {
    ...listRow(),
    items: ['Luces'],
    answer_model: definition,
    draft_revision: null,
    ...overrides,
  }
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

const expectedMetadata = {
  id: versionId,
  templateId,
  version: 3,
  title: 'Montacargas',
  area: 'vehicles',
  publishedAt: publishedAt,
  answerSchema: 2,
  draftRevision: null,
}

const expectedPublished = {
  id: versionId,
  templateId,
  version: 3,
  title: 'Montacargas',
  area: 'vehicles',
  items: ['Luces'],
  publishedAt,
  draftRevision: null,
  definition,
}

describe('versioned templates admin list client', () => {
  it('lists mixed v1 and v2 metadata in server order without definitions', async () => {
    const rows = [
      v1DraftRow({ id: otherVersionId, template_id: otherTemplateId }),
      listRow({ id: versionId, template_id: templateId, title: 'Publicada v2' }),
      v2DraftRow({
        id: thirdVersionId, template_id: thirdTemplateId, version: 2, title: 'Borrador v2', area: 'prevention',
      }),
      v1PublishedRow({
        id: fourthVersionId, template_id: fourthTemplateId, title: 'Publicada v1',
      }),
    ]
    const { client, fetch } = setup(rows)
    const result = await client.list()
    expect(result).toEqual({
      ok: true,
      data: [
        {
          id: otherVersionId,
          templateId: otherTemplateId,
          version: 1,
          title: 'Legado',
          area: 'premises',
          publishedAt: null,
          answerSchema: 1,
          draftRevision: null,
        },
        {
          id: versionId,
          templateId,
          version: 3,
          title: 'Publicada v2',
          area: 'vehicles',
          publishedAt: publishedAt,
          answerSchema: 2,
          draftRevision: null,
        },
        {
          id: thirdVersionId,
          templateId: thirdTemplateId,
          version: 2,
          title: 'Borrador v2',
          area: 'prevention',
          publishedAt: null,
          answerSchema: 2,
          draftRevision,
        },
        {
          id: fourthVersionId,
          templateId: fourthTemplateId,
          version: 1,
          title: 'Publicada v1',
          area: 'premises',
          publishedAt: publishedAt,
          answerSchema: 1,
          draftRevision: null,
        },
      ],
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_v2_list')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe('application/vnd.pgrst.object+json')
    if (!result.ok) throw new Error('Expected a list result.')
    for (const entry of result.data) {
      expect(Object.keys(entry).sort()).toEqual([
        'answerSchema', 'area', 'draftRevision', 'id', 'publishedAt', 'templateId', 'title', 'version',
      ])
      expect(entry).not.toHaveProperty('definition')
      expect(entry).not.toHaveProperty('answerModel')
    }
  })

  it('normalizes returned UUIDs and accepts an empty metadata array', async () => {
    const upper = setup([
      listRow({
        id: versionId.toUpperCase(),
        template_id: templateId.toUpperCase(),
        published_at: null,
        draft_revision: draftRevision.toUpperCase(),
      }),
    ])
    await expect(upper.client.list()).resolves.toEqual({
      ok: true,
      data: [{
        ...expectedMetadata,
        publishedAt: null,
        draftRevision,
      }],
    })
    const empty = setup([])
    await expect(empty.client.list()).resolves.toEqual({ ok: true, data: [] })
  })

  it('rejects malformed metadata, ranges, schema, revision and definition leaks without retrying', async () => {
    const cases: Array<[string, unknown]> = [
      ['definition leak', [listRow({ answer_model: definition })]],
      ['missing schema', [listRow({ answer_schema: undefined })]],
      ['string schema', [listRow({ answer_schema: '2' })]],
      ['unsupported schema', [listRow({ answer_schema: 3 })]],
      ['null schema', [listRow({ answer_schema: null })]],
      ['schema 1 with revision', [v1DraftRow({ draft_revision: draftRevision })]],
      ['schema 1 published with revision', [v1PublishedRow({ draft_revision: draftRevision })]],
      ['schema 2 draft without revision', [v2DraftRow({ draft_revision: null })]],
      ['schema 2 draft malformed revision', [v2DraftRow({ draft_revision: 'not-a-uuid' })]],
      ['schema 2 published with revision', [listRow({ draft_revision: draftRevision })]],
      ['schema 2 draft with published instant', [v2DraftRow({ published_at: publishedAt })]],
      ['zero version', [listRow({ version: 0 })]],
      ['negative version', [listRow({ version: -1 })]],
      ['fractional version', [listRow({ version: 1.5 })]],
      ['string version', [listRow({ version: '3' })]],
      ['out of range version', [listRow({ version: 2147483648 })]],
      ['invalid published instant', [listRow({ published_at: '2026-12-09' })]],
      ['blank title', [listRow({ title: '   ' })]],
      ['unknown area', [listRow({ area: 'office' })]],
      ['malformed version id', [listRow({ id: 'not-a-uuid' })]],
      ['malformed template id', [listRow({ template_id: 'not-a-uuid' })]],
      ['duplicate version id', [v2DraftRow(), v2DraftRow()]],
      ['lifecycle field leak', [listRow({ archived_at: publishedAt })]],
      ['object response', listRow()],
      ['null response', null],
      ['string response', '[]'],
    ]
    for (const [name, row] of cases) {
      const { client, fetch } = setup(row)
      await expect(client.list(), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('maps list failures truthfully without a legacy fallback or retry', async () => {
    const lanes = [
      ['42501', 'unauthorized'],
      ['40001', 'stale'],
      ['P0002', 'missing'],
      ['22023', 'invalid'],
      ['55000', 'unsupported'],
      ['PGRST202', 'unsupported'],
      ['XX000', 'unconfirmed'],
    ] as const
    for (const [code, reason] of lanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.list(), code).resolves.toEqual({ ok: false, reason })
      expect(fetch, code).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, code).toBe('/rest/v1/rpc/checklist_template_v2_list')
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.list()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned templates publish client', () => {
  it('publishes with exact template, version and draft revision and parses canonical output', async () => {
    const { client, fetch } = setup(publishedVersionRow())
    await expect(client.publish(templateId, versionId, draftRevision)).resolves.toEqual({
      ok: true,
      data: expectedPublished,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_v2_publish')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe('application/vnd.pgrst.object+json')
    expect(JSON.parse(String(request?.body))).toEqual({
      p_template_id: templateId,
      p_version_id: versionId,
      p_expected_draft_revision: draftRevision,
    })
  })

  it('rejects malformed publish inputs before any write', async () => {
    const cases: Array<[string, string, string, string]> = [
      ['invalid template', 'nope', versionId, draftRevision],
      ['invalid version', templateId, 'nope', draftRevision],
      ['invalid revision', templateId, versionId, 'nope'],
      ['empty template', '', versionId, draftRevision],
      ['empty revision', templateId, versionId, ''],
      ['null revision', templateId, versionId, null as unknown as string],
    ]
    for (const [name, t, v, r] of cases) {
      const { client, fetch } = setup(publishedVersionRow())
      await expect(client.publish(t, v, r), name).resolves.toEqual({ ok: false, reason: 'invalid' })
      expect(fetch, name).not.toHaveBeenCalled()
    }
  })

  it('rejects malformed, foreign or unpublished publish responses without retrying', async () => {
    const cases: Array<[string, unknown]> = [
      ['still draft', publishedVersionRow({ published_at: null, draft_revision: draftRevision })],
      ['published with revision', publishedVersionRow({ draft_revision: draftRevision })],
      ['schema 1 response', publishedVersionRow({ answer_schema: 1 })],
      ['missing schema', publishedVersionRow({ answer_schema: undefined })],
      ['malformed definition', publishedVersionRow({ answer_model: { ...definition, default_options: [] } })],
      ['foreign version id', publishedVersionRow({ id: otherVersionId })],
      ['foreign template id', publishedVersionRow({ template_id: otherTemplateId })],
      ['reordered items', publishedVersionRow({ items: ['Frenos'] })],
      ['invalid published instant', publishedVersionRow({ published_at: 'yesterday' })],
      ['null published at', publishedVersionRow({ published_at: null })],
      ['array response', [publishedVersionRow()]],
      ['string response', 'published'],
    ]
    for (const [name, row] of cases) {
      const { client, fetch } = setup(row)
      await expect(client.publish(templateId, versionId, draftRevision), name)
        .resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
    }
  })

  it('maps publish failure lanes truthfully without legacy fallback or retry', async () => {
    const lanes = [
      ['42501', 'unauthorized'],
      ['40001', 'stale'],
      ['P0002', 'missing'],
      ['22023', 'invalid'],
      ['55000', 'unsupported'],
      ['PGRST202', 'unsupported'],
      ['XX000', 'unconfirmed'],
    ] as const
    for (const [code, reason] of lanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.publish(templateId, versionId, draftRevision), code)
        .resolves.toEqual({ ok: false, reason })
      expect(fetch, code).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, code).toBe('/rest/v1/rpc/checklist_template_v2_publish')
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.publish(templateId, versionId, draftRevision))
      .resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })

  it('coalesces an identical in-flight publish and blocks concurrent different publishes', async () => {
    let finish: (response: Response) => void = () => {}
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise((resolve) => { finish = resolve }))
    const sdk = createClient('https://templates.example.test', 'fake-key', {
      global: { fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const client = createVersionedTemplatesClient(sdk)
    const first = client.publish(templateId, versionId, draftRevision)
    const same = client.publish(templateId, versionId, draftRevision)
    const different = await client.publish(otherTemplateId, otherVersionId, draftRevision)
    expect(different).toEqual({ ok: false, reason: 'unconfirmed' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    finish(new Response(JSON.stringify(publishedVersionRow()), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }))
    await expect(first).resolves.toEqual({ ok: true, data: expectedPublished })
    await expect(same).resolves.toEqual({ ok: true, data: expectedPublished })
    expect(fetch).toHaveBeenCalledTimes(1)

    const next = setup(publishedVersionRow())
    await expect(next.client.publish(templateId, versionId, draftRevision))
      .resolves.toEqual({ ok: true, data: expectedPublished })
    expect(next.fetch).toHaveBeenCalledTimes(1)
  })
})

function lifecycleRow(overrides: Record<string, unknown> = {}) {
  return { ...listRow(), archived_at: null, ...overrides }
}

const archivedAt = '2026-12-10T12:00:00.123456+00:00'

describe('versioned templates lifecycle list client', () => {
  it('lists lifecycle metadata with archivedAt from the dedicated RPC only', async () => {
    const rows = [
      lifecycleRow({
        ...v1DraftRow({ id: otherVersionId, template_id: otherTemplateId }),
        archived_at: archivedAt,
      }),
      lifecycleRow({ id: versionId, template_id: templateId, title: 'Publicada v2' }),
      lifecycleRow({
        ...v2DraftRow({ id: thirdVersionId, template_id: thirdTemplateId, version: 2, title: 'Borrador v2' }),
      }),
      lifecycleRow({
        ...v1PublishedRow({ id: fourthVersionId, template_id: fourthTemplateId, title: 'Publicada v1' }),
        archived_at: archivedAt,
      }),
    ]
    const { client, fetch } = setup(rows)
    await expect(client.listLifecycle()).resolves.toEqual({
      ok: true,
      data: [
        {
          id: otherVersionId,
          templateId: otherTemplateId,
          version: 1,
          title: 'Legado',
          area: 'premises',
          publishedAt: null,
          answerSchema: 1,
          draftRevision: null,
          archivedAt,
        },
        {
          id: versionId,
          templateId,
          version: 3,
          title: 'Publicada v2',
          area: 'vehicles',
          publishedAt: publishedAt,
          answerSchema: 2,
          draftRevision: null,
          archivedAt: null,
        },
        {
          id: thirdVersionId,
          templateId: thirdTemplateId,
          version: 2,
          title: 'Borrador v2',
          area: 'vehicles',
          publishedAt: null,
          answerSchema: 2,
          draftRevision,
          archivedAt: null,
        },
        {
          id: fourthVersionId,
          templateId: fourthTemplateId,
          version: 1,
          title: 'Publicada v1',
          area: 'premises',
          publishedAt: publishedAt,
          answerSchema: 1,
          draftRevision: null,
          archivedAt,
        },
      ],
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_v2_lifecycle_list')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe('application/vnd.pgrst.object+json')
  })

  it('normalizes UUIDs and accepts an empty lifecycle list', async () => {
    const upper = setup([lifecycleRow({
      id: versionId.toUpperCase(), template_id: templateId.toUpperCase(),
      published_at: null, draft_revision: draftRevision.toUpperCase(), archived_at: archivedAt,
    })])
    await expect(upper.client.listLifecycle()).resolves.toEqual({
      ok: true,
      data: [{ ...expectedMetadata, publishedAt: null, draftRevision, archivedAt }],
    })
    await expect(setup([]).client.listLifecycle()).resolves.toEqual({ ok: true, data: [] })
  })

  it('strictly rejects malformed lifecycle metadata without a fallback or retry', async () => {
    const missingArchived: Record<string, unknown> = lifecycleRow()
    delete missingArchived.archived_at
    const cases: Array<[string, unknown]> = [
      ['missing archived_at', [missingArchived]],
      ['invalid archived_at instant', [lifecycleRow({ archived_at: '2026-12-10' })]],
      ['numeric archived_at', [lifecycleRow({ archived_at: 123 })]],
      ['extra answer model', [lifecycleRow({ answer_model: definition })]],
      ['missing draft revision', [lifecycleRow({ ...v2DraftRow(), draft_revision: undefined })]],
      ['schema 1 with revision', [lifecycleRow({ ...v1DraftRow(), draft_revision: draftRevision })]],
      ['schema 2 published with revision', [lifecycleRow({ draft_revision: draftRevision })]],
      ['duplicate version id', [lifecycleRow(), lifecycleRow()]],
      ['object response', lifecycleRow()],
      ['null response', null],
      ['string response', '[]'],
    ]
    for (const [name, row] of cases) {
      const { client, fetch } = setup(row)
      await expect(client.listLifecycle(), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, name).toBe('/rest/v1/rpc/checklist_template_v2_lifecycle_list')
    }
  })

  it('maps lifecycle list failures truthfully without calling the old list or retrying', async () => {
    const lanes = [
      ['42501', 'unauthorized'],
      ['40001', 'stale'],
      ['P0002', 'missing'],
      ['22023', 'invalid'],
      ['55000', 'unsupported'],
      ['PGRST202', 'unsupported'],
      ['XX000', 'unconfirmed'],
    ] as const
    for (const [code, reason] of lanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.listLifecycle(), code).resolves.toEqual({ ok: false, reason })
      expect(fetch, code).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, code).toBe('/rest/v1/rpc/checklist_template_v2_lifecycle_list')
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.listLifecycle()).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned templates archive client', () => {
  it('archives with exact template input and parses the exact matching result', async () => {
    const { client, fetch } = setup({
      template_id: templateId.toUpperCase(), archived_at: archivedAt,
    })
    await expect(client.archive(templateId)).resolves.toEqual({
      ok: true, data: { templateId, archivedAt },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, request] = fetch.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_archive')
    expect(request?.method).toBe('POST')
    expect(new Headers(request?.headers).get('Accept')).not.toBe('application/vnd.pgrst.object+json')
    expect(JSON.parse(String(request?.body))).toEqual({ p_template_id: templateId })
  })

  it('rejects malformed archive inputs before any write', async () => {
    for (const input of ['nope', '', null, 123]) {
      const { client, fetch } = setup({ template_id: templateId, archived_at: archivedAt })
      await expect(client.archive(input as unknown as string)).resolves.toEqual({ ok: false, reason: 'invalid' })
      expect(fetch).not.toHaveBeenCalled()
    }
  })

  it('rejects malformed, foreign or null archive results without retrying', async () => {
    const cases: Array<[string, unknown]> = [
      ['mismatched template', { template_id: otherTemplateId, archived_at: archivedAt }],
      ['missing archived_at', { template_id: templateId }],
      ['extra key', { template_id: templateId, archived_at: archivedAt, template_removed: false }],
      ['null archived_at', { template_id: templateId, archived_at: null }],
      ['invalid archived_at', { template_id: templateId, archived_at: '2026-12-10' }],
      ['array result', [{ template_id: templateId, archived_at: archivedAt }]],
      ['string result', 'archived'],
    ]
    for (const [name, body] of cases) {
      const { client, fetch } = setup(body)
      await expect(client.archive(templateId), name).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, name).toBe('/rest/v1/rpc/checklist_template_archive')
    }
  })

  it('maps archive failures and losses truthfully without fallback or retry', async () => {
    const lanes = [
      ['42501', 'unauthorized'],
      ['40001', 'stale'],
      ['P0002', 'stale'],
      ['22023', 'invalid'],
      ['55000', 'unsupported'],
      ['PGRST202', 'unsupported'],
      ['XX000', 'unconfirmed'],
    ] as const
    for (const [code, reason] of lanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.archive(templateId), code).resolves.toEqual({ ok: false, reason })
      expect(fetch, code).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, code).toBe('/rest/v1/rpc/checklist_template_archive')
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.archive(templateId)).resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('versioned templates delete draft client', () => {
  it('deletes with exact template, version and captured revision and parses both outcomes', async () => {
    for (const templateRemoved of [false, true]) {
      const { client, fetch } = setup({
        template_id: templateId.toUpperCase(),
        version_id: versionId.toUpperCase(),
        template_removed: templateRemoved,
      })
      await expect(client.deleteDraft(templateId, versionId, draftRevision)).resolves.toEqual({
        ok: true, data: { templateId, versionId, templateRemoved },
      })
      expect(fetch).toHaveBeenCalledTimes(1)
      const [url, request] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname).toBe('/rest/v1/rpc/checklist_template_v2_delete_draft')
      expect(request?.method).toBe('POST')
      expect(new Headers(request?.headers).get('Accept')).not.toBe('application/vnd.pgrst.object+json')
      expect(JSON.parse(String(request?.body))).toEqual({
        p_template_id: templateId,
        p_version_id: versionId,
        p_expected_draft_revision: draftRevision,
      })
    }
  })

  it('rejects malformed delete inputs before any write', async () => {
    const cases: Array<[string, unknown, unknown, unknown]> = [
      ['invalid template', 'nope', versionId, draftRevision],
      ['invalid version', templateId, 'nope', draftRevision],
      ['invalid revision', templateId, versionId, 'nope'],
      ['empty template', '', versionId, draftRevision],
      ['empty version', templateId, '', draftRevision],
      ['null revision', templateId, versionId, null],
    ]
    for (const [name, t, v, r] of cases) {
      const { client, fetch } = setup({ template_id: templateId, version_id: versionId, template_removed: false })
      await expect(
        client.deleteDraft(t as string, v as string, r as string), name,
      ).resolves.toEqual({ ok: false, reason: 'invalid' })
      expect(fetch, name).not.toHaveBeenCalled()
    }
  })

  it('rejects malformed, foreign or non-boolean delete results without retrying', async () => {
    const base = { template_id: templateId, version_id: versionId, template_removed: false }
    const cases: Array<[string, unknown]> = [
      ['mismatched template', { ...base, template_id: otherTemplateId }],
      ['mismatched version', { ...base, version_id: otherVersionId }],
      ['missing template_removed', { template_id: templateId, version_id: versionId }],
      ['extra key', { ...base, archived_at: archivedAt }],
      ['string boolean', { ...base, template_removed: 'false' }],
      ['numeric boolean', { ...base, template_removed: 0 }],
      ['null boolean', { ...base, template_removed: null }],
      ['array result', [base]],
      ['string result', 'deleted'],
    ]
    for (const [name, body] of cases) {
      const { client, fetch } = setup(body)
      await expect(client.deleteDraft(templateId, versionId, draftRevision), name)
        .resolves.toEqual({ ok: false, reason: 'unconfirmed' })
      expect(fetch, name).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, name).toBe('/rest/v1/rpc/checklist_template_v2_delete_draft')
    }
  })

  it('maps delete failures truthfully, including referenced drafts and fresh-list codes', async () => {
    const lanes = [
      ['42501', 'unauthorized'],
      ['40001', 'stale'],
      ['P0002', 'stale'],
      ['23503', 'referenced'],
      ['22023', 'invalid'],
      ['55000', 'unsupported'],
      ['PGRST202', 'unsupported'],
      ['XX000', 'unconfirmed'],
    ] as const
    for (const [code, reason] of lanes) {
      const { client, fetch } = setup({ code, message: 'failed' }, 400)
      await expect(client.deleteDraft(templateId, versionId, draftRevision), code)
        .resolves.toEqual({ ok: false, reason })
      expect(fetch, code).toHaveBeenCalledTimes(1)
      const [url] = fetch.mock.calls[0]
      expect(new URL(String(url)).pathname, code).toBe('/rest/v1/rpc/checklist_template_v2_delete_draft')
    }
    const lost = setup(null, 200, true)
    await expect(lost.client.deleteDraft(templateId, versionId, draftRevision))
      .resolves.toEqual({ ok: false, reason: 'unconfirmed' })
    expect(lost.fetch).toHaveBeenCalledTimes(1)
  })

  it('coalesces identical in-flight lifecycle writes and blocks a different overlapping write', async () => {
    let finish: (response: Response) => void = () => {}
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise((resolve) => { finish = resolve }))
    const sdk = createClient('https://templates.example.test', 'fake-key', {
      global: { fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const client = createVersionedTemplatesClient(sdk)
    const first = client.deleteDraft(templateId, versionId, draftRevision)
    const same = client.deleteDraft(templateId, versionId, draftRevision)
    const archive = await client.archive(otherTemplateId)
    expect(archive).toEqual({ ok: false, reason: 'unconfirmed' })
    const differentDelete = await client.deleteDraft(templateId, otherVersionId, draftRevision)
    expect(differentDelete).toEqual({ ok: false, reason: 'unconfirmed' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    finish(new Response(JSON.stringify({
      template_id: templateId, version_id: versionId, template_removed: false,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await expect(first).resolves.toEqual({
      ok: true, data: { templateId, versionId, templateRemoved: false },
    })
    await expect(same).resolves.toEqual({
      ok: true, data: { templateId, versionId, templateRemoved: false },
    })
    expect(fetch).toHaveBeenCalledTimes(1)

    const archiveFetch = vi.fn<typeof globalThis.fetch>(() => new Promise((resolve) => { finish = resolve }))
    const archiveSdk = createClient('https://templates.example.test', 'fake-key', {
      global: { fetch: archiveFetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const archiveClient = createVersionedTemplatesClient(archiveSdk)
    const archiveFirst = archiveClient.archive(templateId)
    const archiveSame = archiveClient.archive(templateId)
    const deleteDuringArchive = await archiveClient.deleteDraft(templateId, versionId, draftRevision)
    expect(deleteDuringArchive).toEqual({ ok: false, reason: 'unconfirmed' })
    await vi.waitFor(() => expect(archiveFetch).toHaveBeenCalledTimes(1))
    finish(new Response(JSON.stringify({ template_id: templateId, archived_at: archivedAt }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }))
    await expect(archiveFirst).resolves.toEqual({ ok: true, data: { templateId, archivedAt } })
    await expect(archiveSame).resolves.toEqual({ ok: true, data: { templateId, archivedAt } })
    expect(archiveFetch).toHaveBeenCalledTimes(1)
  })
})
