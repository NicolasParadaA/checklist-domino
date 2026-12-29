import { useEffect, useRef, useState } from 'react'
import type {
  VersionedTemplateArchiveResult,
  VersionedTemplateDeleteDraftResult,
  VersionedTemplateLifecycleMetadata,
  VersionedTemplateMetadata,
  VersionedTemplateVersion,
  VersionedTemplatesClient,
  VersionedTemplatesFailureReason,
  VersionedTemplatesResult,
} from '../api/versionedTemplatesClient'
import {
  archiveTargetForTemplate,
  deleteTargetForMetadata,
  draftResolutionState,
  isDraftV2Metadata,
  isPublishedV2Metadata,
  lifecycleMetadataFromVersion,
  sameVersionIdentity,
  templateArchiveState,
  upsertTemplateMetadata,
  type VersionedTemplateLifecycleTarget,
} from '../model/versionedTemplatesAdmin'

export type VersionedTemplatesPanelLoad = 'loading' | 'ready' | 'error'
export type VersionedTemplatesPanelListMode = 'legacy-list' | 'lifecycle'

export type VersionedTemplatesPanelOpenFailure =
  | 'unauthorized'
  | 'unsupported'
  | 'read-failed'
  | 'stale'

export type VersionedTemplatesPanelPublishStatus = 'idle' | 'publishing' | 'reconciling'

export type VersionedTemplatesPublishNotice =
  | { readonly kind: 'published'; readonly version: number }
  | {
      readonly kind: 'stale'
      readonly resolution: 'retryable' | 'changed' | 'already-published' | 'missing' | 'refresh-failed'
    }
  | {
      readonly kind: 'ambiguous'
      readonly resolution: 'retryable' | 'changed' | 'missing' | 'refresh-failed'
    }
  | { readonly kind: 'failure'; readonly reason: 'unauthorized' | 'invalid' | 'unsupported' }

export type VersionedTemplatesPanelLifecycleStatus = 'idle' | 'archiving' | 'deleting' | 'reconciling'

export type VersionedTemplatesPanelLifecycleNotice =
  | { readonly kind: 'archived'; readonly title: string }
  | {
      readonly kind: 'deleted'
      readonly title: string
      readonly version: number
      readonly templateRemoved: boolean
    }
  | { readonly kind: 'referenced'; readonly title: string; readonly version: number }
  | {
      readonly kind: 'failure'
      readonly action: 'archive' | 'delete'
      readonly reason: 'unauthorized' | 'invalid' | 'unsupported'
    }
  | {
      readonly kind: 'stale'
      readonly action: 'archive' | 'delete'
      readonly resolution: 'changed' | 'missing' | 'already-archived' | 'refresh-failed'
    }
  | {
      readonly kind: 'ambiguous'
      readonly action: 'archive' | 'delete'
      readonly resolution: 'retryable' | 'changed' | 'missing' | 'already-archived' | 'refresh-failed'
    }

export type VersionedTemplatesPanelEditing =
  | { readonly kind: 'new'; readonly token: number }
  | { readonly kind: 'draft'; readonly token: number; readonly version: VersionedTemplateVersion }

export type UseVersionedTemplatesPanelOptions = {
  readonly listMode?: VersionedTemplatesPanelListMode
  readonly allowDraftDeleteWhileEditing?: boolean
}

type ReconcileAttempt = {
  readonly kind: 'stale' | 'ambiguous'
  readonly version: VersionedTemplateVersion
}

type PendingLifecycleAttempt = {
  readonly kind: 'stale' | 'ambiguous'
  readonly target: VersionedTemplateLifecycleTarget
}

type ResolvedAttempt = {
  readonly notice: VersionedTemplatesPublishNotice
  readonly closeEditor: boolean
}

function resolveAttempt(
  attempt: ReconcileAttempt,
  list: readonly VersionedTemplateMetadata[],
): ResolvedAttempt {
  const row = list.find((entry) => entry.id === attempt.version.id)
  const same = row !== undefined && sameVersionIdentity(row, attempt.version)
  if (attempt.kind === 'ambiguous') {
    if (row && same && isPublishedV2Metadata(row)) {
      return { notice: { kind: 'published', version: row.version }, closeEditor: true }
    }
    if (row && same && isDraftV2Metadata(row) && row.draftRevision === attempt.version.draftRevision) {
      return { notice: { kind: 'ambiguous', resolution: 'retryable' }, closeEditor: false }
    }
    const resolution: 'changed' | 'missing' = row === undefined ? 'missing' : 'changed'
    return { notice: { kind: 'ambiguous', resolution }, closeEditor: true }
  }
  if (row && same && isPublishedV2Metadata(row)) {
    return { notice: { kind: 'stale', resolution: 'already-published' }, closeEditor: true }
  }
  if (row && same && isDraftV2Metadata(row) && row.draftRevision === attempt.version.draftRevision) {
    return { notice: { kind: 'stale', resolution: 'retryable' }, closeEditor: false }
  }
  const resolution: 'changed' | 'missing' = row === undefined ? 'missing' : 'changed'
  return { notice: { kind: 'stale', resolution }, closeEditor: true }
}

function resolveLifecycleAttempt(
  attempt: PendingLifecycleAttempt,
  list: readonly VersionedTemplateLifecycleMetadata[],
): VersionedTemplatesPanelLifecycleNotice {
  if (attempt.target.kind === 'archive') {
    const state = templateArchiveState(list, attempt.target.templateId)
    if (attempt.kind === 'stale') {
      if (state === 'missing') return { kind: 'stale', action: 'archive', resolution: 'missing' }
      if (state === 'archived') return { kind: 'stale', action: 'archive', resolution: 'already-archived' }
      return { kind: 'stale', action: 'archive', resolution: 'changed' }
    }
    if (state === 'archived') return { kind: 'ambiguous', action: 'archive', resolution: 'already-archived' }
    if (state === 'missing') return { kind: 'ambiguous', action: 'archive', resolution: 'missing' }
    if (state === 'active') return { kind: 'ambiguous', action: 'archive', resolution: 'retryable' }
    return { kind: 'ambiguous', action: 'archive', resolution: 'changed' }
  }
  const state = draftResolutionState(
    list,
    attempt.target.templateId,
    attempt.target.versionId,
    attempt.target.draftRevision,
  )
  if (attempt.kind === 'stale') {
    return {
      kind: 'stale',
      action: 'delete',
      resolution: state === 'missing' ? 'missing' : 'changed',
    }
  }
  if (state === 'missing') return { kind: 'ambiguous', action: 'delete', resolution: 'missing' }
  if (state === 'same-draft') return { kind: 'ambiguous', action: 'delete', resolution: 'retryable' }
  return { kind: 'ambiguous', action: 'delete', resolution: 'changed' }
}

function failureReason(
  reason: VersionedTemplatesFailureReason,
): 'unauthorized' | 'invalid' | 'unsupported' {
  if (reason === 'unauthorized') return 'unauthorized'
  if (reason === 'unsupported') return 'unsupported'
  return 'invalid'
}

function lifecycleFailureReason(
  reason: VersionedTemplatesFailureReason,
): 'unauthorized' | 'invalid' | 'unsupported' {
  if (reason === 'unauthorized') return 'unauthorized'
  if (reason === 'unsupported') return 'unsupported'
  return 'invalid'
}

async function listTemplates(
  client: VersionedTemplatesClient,
  listMode: VersionedTemplatesPanelListMode,
): Promise<VersionedTemplatesResult<readonly VersionedTemplateLifecycleMetadata[]>> {
  try {
    if (listMode === 'lifecycle') return await client.listLifecycle()
    const result = await client.list()
    if (!result.ok) return result
    return { ok: true, data: result.data.map((entry) => ({ ...entry, archivedAt: null })) }
  } catch {
    return { ok: false, reason: 'unconfirmed' }
  }
}

export function useVersionedTemplatesPanel(
  client: VersionedTemplatesClient,
  options: UseVersionedTemplatesPanelOptions = {},
) {
  const listMode = options.listMode ?? 'legacy-list'
  const allowDraftDeleteWhileEditing = options.allowDraftDeleteWhileEditing ?? false
  const [versions, setVersions] = useState<readonly VersionedTemplateLifecycleMetadata[]>([])
  const [load, setLoad] = useState<VersionedTemplatesPanelLoad>('loading')
  const [loadReason, setLoadReason] = useState<VersionedTemplatesFailureReason | null>(null)
  const [editing, setEditing] = useState<VersionedTemplatesPanelEditing | null>(null)
  const [activeVersion, setActiveVersion] = useState<VersionedTemplateVersion | null>(null)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [openFailure, setOpenFailure] = useState<VersionedTemplatesPanelOpenFailure | null>(null)
  const [publishStatus, setPublishStatus] = useState<VersionedTemplatesPanelPublishStatus>('idle')
  const [publishNotice, setPublishNotice] = useState<VersionedTemplatesPublishNotice | null>(null)
  const [lifecycleStatus, setLifecycleStatus] = useState<VersionedTemplatesPanelLifecycleStatus>('idle')
  const [lifecycleNotice, setLifecycleNotice] = useState<VersionedTemplatesPanelLifecycleNotice | null>(null)
  const [confirmation, setConfirmation] = useState<VersionedTemplateLifecycleTarget | null>(null)
  const [requiresRefresh, setRequiresRefresh] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)

  const session = useRef(0)
  const publishLock = useRef(false)
  const openLock = useRef(false)
  const refreshLock = useRef(false)
  const lifecycleLock = useRef(false)
  const pendingReconcile = useRef<ReconcileAttempt | null>(null)
  const pendingLifecycle = useRef<PendingLifecycleAttempt | null>(null)
  const editorToken = useRef(0)

  useEffect(() => {
    const token = ++session.current
    let active = true
    void (async () => {
      await Promise.resolve()
      if (!active || session.current !== token) return
      setVersions([])
      setLoad('loading')
      setLoadReason(null)
      setEditing(null)
      setActiveVersion(null)
      setOpeningId(null)
      setOpenFailure(null)
      setPublishStatus('idle')
      setPublishNotice(null)
      setLifecycleStatus('idle')
      setLifecycleNotice(null)
      setConfirmation(null)
      setRequiresRefresh(false)
      setRefreshing(false)
      setRefreshFailed(false)
      publishLock.current = false
      openLock.current = false
      refreshLock.current = false
      lifecycleLock.current = false
      pendingReconcile.current = null
      pendingLifecycle.current = null
      const result = await listTemplates(client, listMode)
      if (!active || session.current !== token) return
      if (result.ok) {
        setVersions(result.data)
        setLoad('ready')
        return
      }
      setLoad('error')
      setLoadReason(result.reason)
    })()
    return () => {
      active = false
      if (session.current === token) session.current += 1
    }
  }, [client, listMode])

  async function requestList(): Promise<VersionedTemplatesResult<readonly VersionedTemplateLifecycleMetadata[]>> {
    return listTemplates(client, listMode)
  }

  function applyAttempt(attempt: ReconcileAttempt, list: readonly VersionedTemplateMetadata[]) {
    const resolved = resolveAttempt(attempt, list)
    setPublishNotice(resolved.notice)
    if (resolved.closeEditor) {
      setEditing(null)
      setActiveVersion(null)
      setOpenFailure(null)
    }
    setRequiresRefresh(false)
    setRefreshFailed(false)
    pendingReconcile.current = null
  }

  function applyLifecycleAttempt(
    attempt: PendingLifecycleAttempt,
    list: readonly VersionedTemplateLifecycleMetadata[],
  ) {
    setVersions(list)
    setLifecycleNotice(resolveLifecycleAttempt(attempt, list))
    setRequiresRefresh(false)
    setRefreshFailed(false)
    pendingLifecycle.current = null
  }

  function openNew() {
    if (openLock.current || publishLock.current || refreshLock.current || lifecycleLock.current
      || confirmation !== null || load !== 'ready' || requiresRefresh) {
      return
    }
    editorToken.current += 1
    setEditing({ kind: 'new', token: editorToken.current })
    setActiveVersion(null)
    setOpenFailure(null)
    setPublishNotice(null)
    setRefreshFailed(false)
  }

  async function openDraft(entry: VersionedTemplateMetadata) {
    if (openLock.current || publishLock.current || refreshLock.current || lifecycleLock.current
      || confirmation !== null || load !== 'ready' || requiresRefresh) {
      return
    }
    if (!isDraftV2Metadata(entry)) return
    openLock.current = true
    const token = session.current
    setOpeningId(entry.id)
    setOpenFailure(null)
    setPublishNotice(null)
    setRefreshFailed(false)
    try {
      let result: VersionedTemplatesResult<VersionedTemplateVersion | null>
      try {
        result = await client.read(entry.id)
      } catch {
        result = { ok: false, reason: 'unconfirmed' }
      }
      if (session.current !== token) return
      if (!result.ok) {
        if (result.reason === 'unauthorized') setOpenFailure('unauthorized')
        else if (result.reason === 'unsupported') setOpenFailure('unsupported')
        else setOpenFailure('read-failed')
        return
      }
      const version = result.data
      if (version === null
        || version.id !== entry.id
        || version.templateId !== entry.templateId
        || version.version !== entry.version
        || version.title !== entry.title
        || version.area !== entry.area
        || version.publishedAt !== null
        || version.draftRevision === null
        || version.draftRevision !== entry.draftRevision) {
        setOpenFailure('stale')
        setRequiresRefresh(true)
        return
      }
      editorToken.current += 1
      setEditing({ kind: 'draft', token: editorToken.current, version })
      setActiveVersion(version)
    } finally {
      if (session.current === token) {
        setOpeningId(null)
        openLock.current = false
      }
    }
  }

  function closeEditor() {
    if (publishLock.current || refreshLock.current || lifecycleLock.current || requiresRefresh) return
    setEditing(null)
    setActiveVersion(null)
    setOpenFailure(null)
    setPublishNotice(null)
  }

  async function refresh() {
    if (refreshLock.current || publishLock.current || openLock.current || lifecycleLock.current
      || confirmation !== null) return
    refreshLock.current = true
    const token = session.current
    const attempt = pendingReconcile.current
    const lifecycleAttempt = pendingLifecycle.current
    const active = activeVersion
    const editingKind = editing?.kind ?? null
    setRefreshing(true)
    setRefreshFailed(false)
    try {
      const listed = await requestList()
      if (session.current !== token) return
      if (!listed.ok) {
        if (attempt !== null) {
          setRequiresRefresh(true)
          setPublishNotice(attempt.kind === 'stale'
            ? { kind: 'stale', resolution: 'refresh-failed' }
            : { kind: 'ambiguous', resolution: 'refresh-failed' })
        } else if (lifecycleAttempt !== null) {
          setRequiresRefresh(true)
          setLifecycleNotice({
            kind: lifecycleAttempt.kind === 'stale' ? 'stale' : 'ambiguous',
            action: lifecycleAttempt.target.kind,
            resolution: 'refresh-failed',
          })
        } else {
          setRefreshFailed(true)
        }
        return
      }
      setLoad('ready')
      setLoadReason(null)
      if (attempt !== null) {
        setVersions(listed.data)
        applyAttempt(attempt, listed.data)
        return
      }
      if (lifecycleAttempt !== null) {
        applyLifecycleAttempt(lifecycleAttempt, listed.data)
        return
      }
      setVersions(listed.data)
      setRequiresRefresh(false)
      setOpenFailure(null)
      if (active !== null && editingKind === 'draft' && active.publishedAt === null) {
        const row = listed.data.find((entry) => entry.id === active.id)
        if (row && sameVersionIdentity(row, active) && isPublishedV2Metadata(row)) {
          setEditing(null)
          setActiveVersion(null)
          setPublishNotice({ kind: 'stale', resolution: 'already-published' })
        } else if (!row || !sameVersionIdentity(row, active) || !isDraftV2Metadata(row)) {
          setEditing(null)
          setActiveVersion(null)
          setPublishNotice({ kind: 'stale', resolution: row === undefined ? 'missing' : 'changed' })
        } else if (row.draftRevision !== active.draftRevision) {
          setEditing(null)
          setActiveVersion(null)
          setPublishNotice({ kind: 'stale', resolution: 'changed' })
        }
      }
    } finally {
      if (session.current === token) {
        setRefreshing(false)
        refreshLock.current = false
      }
    }
  }

  async function publish(version: VersionedTemplateVersion) {
    if (publishLock.current || lifecycleLock.current || confirmation !== null || requiresRefresh
      || refreshing || publishStatus !== 'idle') return
    if (version.publishedAt !== null || version.draftRevision === null) return
    publishLock.current = true
    const token = session.current
    pendingReconcile.current = null
    setPublishNotice(null)
    setLifecycleNotice(null)
    setPublishStatus('publishing')
    try {
      let result: VersionedTemplatesResult<VersionedTemplateVersion>
      try {
        result = await client.publish(version.templateId, version.id, version.draftRevision)
      } catch {
        result = { ok: false, reason: 'unconfirmed' }
      }
      if (session.current !== token) return
      if (result.ok) {
        const published = result.data
        const exact = published.id === version.id
          && published.templateId === version.templateId
          && published.version === version.version
          && published.title === version.title
          && published.area === version.area
          && published.publishedAt !== null
          && published.draftRevision === null
        if (exact) {
          setVersions((current) => {
            const existing = current.find((row) => row.id === published.id)
            return upsertTemplateMetadata(
              current,
              lifecycleMetadataFromVersion(published, existing?.archivedAt ?? null),
            )
          })
          setEditing(null)
          setActiveVersion(null)
          setOpenFailure(null)
          setPublishNotice({ kind: 'published', version: published.version })
          setRequiresRefresh(false)
          setRefreshFailed(false)
          pendingReconcile.current = null
          return
        }
        result = { ok: false, reason: 'unconfirmed' }
      }
      if (result.reason === 'stale' || result.reason === 'missing') {
        const attempt: ReconcileAttempt = { kind: 'stale', version }
        setPublishStatus('reconciling')
        const listed = await requestList()
        if (session.current !== token) return
        if (listed.ok) {
          setVersions(listed.data)
          setLoad('ready')
          setLoadReason(null)
          applyAttempt(attempt, listed.data)
        } else {
          pendingReconcile.current = attempt
          setRequiresRefresh(true)
          setPublishNotice({ kind: 'stale', resolution: 'refresh-failed' })
        }
        return
      }
      if (result.reason === 'unconfirmed') {
        const attempt: ReconcileAttempt = { kind: 'ambiguous', version }
        setPublishStatus('reconciling')
        const listed = await requestList()
        if (session.current !== token) return
        if (listed.ok) {
          setVersions(listed.data)
          setLoad('ready')
          setLoadReason(null)
          applyAttempt(attempt, listed.data)
        } else {
          pendingReconcile.current = attempt
          setRequiresRefresh(true)
          setPublishNotice({ kind: 'ambiguous', resolution: 'refresh-failed' })
        }
        return
      }
      setPublishNotice({ kind: 'failure', reason: failureReason(result.reason) })
    } finally {
      if (session.current === token) {
        setPublishStatus('idle')
        publishLock.current = false
      }
    }
  }

  function requestArchive(templateId: string) {
    if (openLock.current || publishLock.current || refreshLock.current || lifecycleLock.current) return
    if (confirmation !== null || load !== 'ready' || requiresRefresh || refreshing
      || publishStatus !== 'idle' || editing !== null) return
    const target = archiveTargetForTemplate(versions, templateId)
    if (!target) return
    setLifecycleNotice(null)
    setRefreshFailed(false)
    setConfirmation(target)
  }

  function requestDelete(versionId: string) {
    if (openLock.current || publishLock.current || refreshLock.current || lifecycleLock.current) return
    const editingBlocks = editing !== null && !(
      allowDraftDeleteWhileEditing
      && editing.kind === 'draft'
      && editing.version.id === versionId
    )
    if (confirmation !== null || load !== 'ready' || requiresRefresh || refreshing
      || publishStatus !== 'idle' || editingBlocks) return
    const entry = versions.find((row) => row.id === versionId)
    if (!entry) return
    const target = deleteTargetForMetadata(entry)
    if (!target) return
    setLifecycleNotice(null)
    setPublishNotice(null)
    setRefreshFailed(false)
    setConfirmation(target)
  }

  function cancelConfirmation() {
    if (lifecycleLock.current || lifecycleStatus !== 'idle') return
    setConfirmation(null)
  }

  async function confirmLifecycle() {
    const target = confirmation
    if (target === null || lifecycleLock.current || openLock.current || publishLock.current
      || refreshLock.current) return
    const editingBlocks = editing !== null && !(
      target.kind === 'delete'
      && allowDraftDeleteWhileEditing
      && editing.kind === 'draft'
      && editing.version.id === target.versionId
    )
    if (requiresRefresh || refreshing || publishStatus !== 'idle' || load !== 'ready'
      || editingBlocks) return
    lifecycleLock.current = true
    const token = session.current
    setLifecycleStatus(target.kind === 'archive' ? 'archiving' : 'deleting')
    setLifecycleNotice(null)
    setRefreshFailed(false)
    async function reconcile(
      failureKind: 'stale' | 'ambiguous',
      lifecycleTarget: VersionedTemplateLifecycleTarget,
    ) {
      const attempt: PendingLifecycleAttempt = { kind: failureKind, target: lifecycleTarget }
      setLifecycleStatus('reconciling')
      const listed = await requestList()
      if (session.current !== token) return
      if (listed.ok) {
        setLoad('ready')
        setLoadReason(null)
        setConfirmation(null)
        applyLifecycleAttempt(attempt, listed.data)
        return
      }
      pendingLifecycle.current = attempt
      setRequiresRefresh(true)
      setRefreshFailed(false)
      setConfirmation(null)
      setLifecycleNotice({
        kind: failureKind === 'stale' ? 'stale' : 'ambiguous',
        action: lifecycleTarget.kind,
        resolution: 'refresh-failed',
      })
    }
    try {
      if (target.kind === 'archive') {
        let result: VersionedTemplatesResult<VersionedTemplateArchiveResult>
        try {
          result = await client.archive(target.templateId)
        } catch {
          result = { ok: false, reason: 'unconfirmed' }
        }
        if (session.current !== token) return
        if (result.ok) {
          const archived = result.data
          setVersions((current) => current.map((row) => row.templateId === archived.templateId
            ? { ...row, archivedAt: archived.archivedAt }
            : row))
          setLifecycleNotice({ kind: 'archived', title: target.title })
          setConfirmation(null)
          setRequiresRefresh(false)
          setRefreshFailed(false)
          pendingLifecycle.current = null
          return
        }
        if (result.reason === 'stale' || result.reason === 'missing'
          || result.reason === 'unconfirmed') {
          await reconcile(result.reason === 'unconfirmed' ? 'ambiguous' : 'stale', target)
          return
        }
        setConfirmation(null)
        setLifecycleNotice({
          kind: 'failure',
          action: 'archive',
          reason: lifecycleFailureReason(result.reason),
        })
        return
      }
      let result: VersionedTemplatesResult<VersionedTemplateDeleteDraftResult>
      try {
        result = await client.deleteDraft(target.templateId, target.versionId, target.draftRevision)
      } catch {
        result = { ok: false, reason: 'unconfirmed' }
      }
      if (session.current !== token) return
      if (result.ok) {
        const removed = result.data
        setVersions((current) => current.filter((row) => row.id !== removed.versionId
          && (!removed.templateRemoved || row.templateId !== removed.templateId)))
        setLifecycleNotice({
          kind: 'deleted',
          title: target.title,
          version: target.version,
          templateRemoved: removed.templateRemoved,
        })
        setConfirmation(null)
        setRequiresRefresh(false)
        setRefreshFailed(false)
        pendingLifecycle.current = null
        return
      }
      if (result.reason === 'stale' || result.reason === 'missing'
        || result.reason === 'unconfirmed') {
        await reconcile(result.reason === 'unconfirmed' ? 'ambiguous' : 'stale', target)
        return
      }
      setConfirmation(null)
      if (result.reason === 'referenced') {
        setLifecycleNotice({ kind: 'referenced', title: target.title, version: target.version })
        return
      }
      setLifecycleNotice({
        kind: 'failure',
        action: 'delete',
        reason: lifecycleFailureReason(result.reason),
      })
    } finally {
      if (session.current === token) {
        setLifecycleStatus('idle')
        lifecycleLock.current = false
      }
    }
  }

  function onVersionUpdated(version: VersionedTemplateVersion) {
    setActiveVersion(version)
    setVersions((current) => {
      const existing = current.find((row) => row.id === version.id)
      return upsertTemplateMetadata(
        current,
        lifecycleMetadataFromVersion(version, existing?.archivedAt ?? null),
      )
    })
    setPublishNotice(null)
    setRefreshFailed(false)
  }

  return {
    versions,
    load,
    loadReason,
    editing,
    editorKey: editing === null ? null : `${editing.kind}-${editing.token}`,
    openingId,
    openFailure,
    publishStatus,
    publishNotice,
    lifecycleStatus,
    lifecycleNotice,
    confirmation,
    requiresRefresh,
    refreshing,
    refreshFailed,
    openNew,
    openDraft,
    closeEditor,
    refresh,
    publish,
    requestArchive,
    requestDelete,
    cancelConfirmation,
    confirmLifecycle,
    onVersionUpdated,
  }
}
