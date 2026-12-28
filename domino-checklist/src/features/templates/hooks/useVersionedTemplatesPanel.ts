import { useEffect, useRef, useState } from 'react'
import type {
  VersionedTemplateMetadata,
  VersionedTemplateVersion,
  VersionedTemplatesClient,
  VersionedTemplatesFailureReason,
  VersionedTemplatesResult,
} from '../api/versionedTemplatesClient'
import {
  isDraftV2Metadata,
  isPublishedV2Metadata,
  metadataFromVersion,
  sameVersionIdentity,
  upsertTemplateMetadata,
} from '../model/versionedTemplatesAdmin'

export type VersionedTemplatesPanelLoad = 'loading' | 'ready' | 'error'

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

export type VersionedTemplatesPanelEditing =
  | { readonly kind: 'new'; readonly token: number }
  | { readonly kind: 'draft'; readonly token: number; readonly version: VersionedTemplateVersion }

type ReconcileAttempt = {
  readonly kind: 'stale' | 'ambiguous'
  readonly version: VersionedTemplateVersion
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

function failureReason(
  reason: VersionedTemplatesFailureReason,
): 'unauthorized' | 'invalid' | 'unsupported' {
  if (reason === 'unauthorized') return 'unauthorized'
  if (reason === 'unsupported') return 'unsupported'
  return 'invalid'
}

export function useVersionedTemplatesPanel(client: VersionedTemplatesClient) {
  const [versions, setVersions] = useState<readonly VersionedTemplateMetadata[]>([])
  const [load, setLoad] = useState<VersionedTemplatesPanelLoad>('loading')
  const [loadReason, setLoadReason] = useState<VersionedTemplatesFailureReason | null>(null)
  const [editing, setEditing] = useState<VersionedTemplatesPanelEditing | null>(null)
  const [activeVersion, setActiveVersion] = useState<VersionedTemplateVersion | null>(null)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [openFailure, setOpenFailure] = useState<VersionedTemplatesPanelOpenFailure | null>(null)
  const [publishStatus, setPublishStatus] = useState<VersionedTemplatesPanelPublishStatus>('idle')
  const [publishNotice, setPublishNotice] = useState<VersionedTemplatesPublishNotice | null>(null)
  const [requiresRefresh, setRequiresRefresh] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)

  const session = useRef(0)
  const publishLock = useRef(false)
  const openLock = useRef(false)
  const refreshLock = useRef(false)
  const pendingReconcile = useRef<ReconcileAttempt | null>(null)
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
      setRequiresRefresh(false)
      setRefreshing(false)
      setRefreshFailed(false)
      publishLock.current = false
      openLock.current = false
      refreshLock.current = false
      pendingReconcile.current = null
      let result: VersionedTemplatesResult<readonly VersionedTemplateMetadata[]>
      try {
        result = await client.list()
      } catch {
        result = { ok: false, reason: 'unconfirmed' }
      }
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
  }, [client])

  async function requestList(): Promise<VersionedTemplatesResult<readonly VersionedTemplateMetadata[]>> {
    try {
      return await client.list()
    } catch {
      return { ok: false, reason: 'unconfirmed' }
    }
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

  function openNew() {
    if (openLock.current || publishLock.current || refreshLock.current || load !== 'ready' || requiresRefresh) {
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
    if (openLock.current || publishLock.current || refreshLock.current || load !== 'ready' || requiresRefresh) {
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
    if (publishLock.current || refreshLock.current || requiresRefresh) return
    setEditing(null)
    setActiveVersion(null)
    setOpenFailure(null)
    setPublishNotice(null)
  }

  async function refresh() {
    if (refreshLock.current || publishLock.current || openLock.current) return
    refreshLock.current = true
    const token = session.current
    const attempt = pendingReconcile.current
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
        } else {
          setRefreshFailed(true)
        }
        return
      }
      setVersions(listed.data)
      setLoad('ready')
      setLoadReason(null)
      if (attempt !== null) {
        applyAttempt(attempt, listed.data)
        return
      }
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
    if (publishLock.current || requiresRefresh || refreshing || publishStatus !== 'idle') return
    if (version.publishedAt !== null || version.draftRevision === null) return
    publishLock.current = true
    const token = session.current
    pendingReconcile.current = null
    setPublishNotice(null)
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
          setVersions((current) => upsertTemplateMetadata(current, metadataFromVersion(published)))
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

  function onVersionUpdated(version: VersionedTemplateVersion) {
    setActiveVersion(version)
    setVersions((current) => upsertTemplateMetadata(current, metadataFromVersion(version)))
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
    requiresRefresh,
    refreshing,
    refreshFailed,
    openNew,
    openDraft,
    closeEditor,
    refresh,
    publish,
    onVersionUpdated,
  }
}
