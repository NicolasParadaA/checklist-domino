import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseConfig } from '../../shared/config/supabaseConfig'
import { createAppServices } from './appServices'

const config: SupabaseConfig = {
  url: 'https://demo-project.supabase.co',
  publishableKey: 'sb_publishable_demo',
}

const assignmentId = '99999999-9999-4999-8999-999999999999'
const templateVersionId = 'c1111111-1111-4111-8111-111111111111'
const workerId = '44444444-4444-4444-8444-444444444444'
const createdAssignmentId = '88888888-8888-4888-8888-888888888888'
const creationKey = '77777777-7777-4777-8777-777777777777'
const attemptId = 'd2222222-2222-4222-8222-222222222222'
const draftRevision = 'f4444444-4444-4444-8444-444444444444'
const archivedAt = '2026-12-10T12:00:00.000Z'

const openedRow = {
  id: assignmentId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  due_on: '2026-12-12',
  template_version_id: templateVersionId,
  items: ['Extintor'],
  attempt_id: null,
  submitted_at: null,
}

type Backend = ReturnType<typeof createBackend>

function createBackend() {
  const state = {
    calls: {
      signIn: [] as Array<{ email: string; password: string }>,
      signOut: 0,
      rpc: [] as Array<{ name: string; args: Record<string, unknown> | undefined }>,
      from: [] as string[],
    },
  }

  const client = {
    auth: {
      async signInWithPassword(credentials: { email: string; password: string }) {
        state.calls.signIn.push(credentials)
        return { data: {}, error: null }
      },
      async signOut() {
        state.calls.signOut += 1
        return { data: null, error: null }
      },
      onAuthStateChange() {
        return {
          data: {
            subscription: {
              unsubscribe() {},
            },
          },
        }
      },
    },
    from(table: string) {
      state.calls.from.push(table)
      throw new Error('No feature query is expected during composition')
    },
    rpc(name: string, args: Record<string, unknown> | undefined) {
      state.calls.rpc.push({ name, args })
      if (name === 'checklist_inspection_open') {
        return Promise.resolve({ data: openedRow, error: null })
      }
      if (name === 'checklist_inspection_submit' || name === 'checklist_assignment_v2_create') {
        return Promise.resolve({ data: name === 'checklist_inspection_submit' ? attemptId : createdAssignmentId, error: null })
      }
      if (name === 'checklist_template_v2_list'
        || name === 'checklist_template_v2_lifecycle_list'
        || name === 'checklist_assignment_v2_published'
        || name === 'checklist_assignment_workers') {
        return Promise.resolve({ data: [], error: null })
      }
      if (name === 'checklist_template_archive') {
        return Promise.resolve({
          data: { template_id: args?.p_template_id, archived_at: archivedAt },
          error: null,
        })
      }
      if (name === 'checklist_template_v2_delete_draft') {
        return Promise.resolve({
          data: {
            template_id: args?.p_template_id,
            version_id: args?.p_version_id,
            template_removed: false,
          },
          error: null,
        })
      }
      return {
        order() {
          return this
        },
        async range() {
          return { data: [], error: null, count: 0 }
        },
      }
    },
  }

  return { state, client }
}

function createServicesUnderTest(backend: Backend) {
  const factory = vi.fn(() => backend.client as unknown as SupabaseClient)
  const services = createAppServices(config, factory)
  return { services, factory }
}

describe('createAppServices', () => {
  it('composes auth, the schema-1 inspection transport and both versioned lanes on one shared client without probing', () => {
    const backend = createBackend()
    const { services, factory } = createServicesUnderTest(backend)

    expect(factory).toHaveBeenCalledExactlyOnceWith(config.url, config.publishableKey)
    expect(services.auth).toBeDefined()
    expect(services.inspections).toBeDefined()
    expect(services.inspections).not.toHaveProperty('listPending')
    expect(services.versionedInspections.worker).toBeDefined()
    expect(services.versionedInspections.history).toBeDefined()
    expect(services.versionedAdministration.templates).toBeDefined()
    expect(services.versionedAdministration.assignments).toBeDefined()
    expect(services).not.toHaveProperty('templates')
    expect(services).not.toHaveProperty('assignments')
    expect(services).not.toHaveProperty('inspectionHistory')
    expect(backend.state.calls).toEqual({ signIn: [], signOut: 0, rpc: [], from: [] })
  })

  it('uses only the schema-1 inspection and versioned RPCs through the shared client', async () => {
    const backend = createBackend()
    const { services, factory } = createServicesUnderTest(backend)

    await expect(services.auth.signIn('admin@example.test', 'secret')).resolves.toEqual({ ok: true })
    await expect(services.inspections.open(assignmentId)).resolves.toMatchObject({
      ok: true,
      data: { id: assignmentId, items: ['Extintor'] },
    })
    await expect(services.inspections.submit({
      assignmentId,
      answers: [{ result: 'conforme', observation: null }],
    })).resolves.toEqual({ ok: true, data: { id: attemptId } })
    await expect(services.versionedInspections.worker.listPending())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedInspections.history.list())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration.templates.list())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration.templates.listLifecycle())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration.templates.archive(templateVersionId))
      .resolves.toEqual({ ok: true, data: { templateId: templateVersionId, archivedAt } })
    await expect(services.versionedAdministration.templates.deleteDraft(
      templateVersionId,
      attemptId,
      draftRevision,
    )).resolves.toEqual({
      ok: true,
      data: { templateId: templateVersionId, versionId: attemptId, templateRemoved: false },
    })
    await expect(services.versionedAdministration.assignments.listPublished())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration.assignments.listWorkers())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration.assignments.create({
      versionId: templateVersionId,
      workerId,
      dueOn: '2026-12-12',
      creationKey,
    })).resolves.toEqual({ ok: true, data: { id: createdAssignmentId } })

    expect(factory).toHaveBeenCalledTimes(1)
    expect(backend.state.calls.signIn).toEqual([
      { email: 'admin@example.test', password: 'secret' },
    ])
    expect(backend.state.calls.signOut).toBe(0)
    expect(backend.state.calls.from).toEqual([])
    expect(backend.state.calls.rpc).toEqual([
      {
        name: 'checklist_inspection_open',
        args: { p_assignment_id: assignmentId },
      },
      {
        name: 'checklist_inspection_submit',
        args: {
          p_assignment_id: assignmentId,
          p_answers: [{ result: 'conforme', observation: null }],
        },
      },
      { name: 'checklist_inspection_v2_pending', args: undefined },
      {
        name: 'checklist_inspection_history_v2',
        args: { p_area: null, p_from: null, p_to: null, p_worker_id: null },
      },
      { name: 'checklist_template_v2_list', args: undefined },
      { name: 'checklist_template_v2_lifecycle_list', args: undefined },
      { name: 'checklist_template_archive', args: { p_template_id: templateVersionId } },
      {
        name: 'checklist_template_v2_delete_draft',
        args: {
          p_template_id: templateVersionId,
          p_version_id: attemptId,
          p_expected_draft_revision: draftRevision,
        },
      },
      { name: 'checklist_assignment_v2_published', args: undefined },
      { name: 'checklist_assignment_workers', args: undefined },
      {
        name: 'checklist_assignment_v2_create',
        args: {
          p_version_id: templateVersionId,
          p_worker_id: workerId,
          p_due_on: '2026-12-12',
          p_creation_key: creationKey,
        },
      },
    ])
  })
})
