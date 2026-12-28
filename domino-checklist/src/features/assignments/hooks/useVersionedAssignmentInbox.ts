import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  InspectionSubmission,
  InspectionsClient,
  OpenedInspection,
  VersionedInspectionsClient,
  VersionedInspectionsFailureReason,
  VersionedInspectionsResult,
  VersionedOpenedInspection,
  VersionedOpenedInspectionV2,
  VersionedPendingAssignment,
} from '../../inspections'

/** The explicit dual-lane worker adapter: the only pending/open feed and the v2 write lane. */
export type VersionedAssignmentInboxClient = Pick<
  VersionedInspectionsClient,
  'listPending' | 'open' | 'submit'
>

/** Legacy v1 detail transport, used only for supported schema 1 submit and read-back. */
export type LegacyInboxInspectionsClient =
  Pick<InspectionsClient, 'open'> & Partial<Pick<InspectionsClient, 'submit'>>

type VersionedDetailClient = Pick<VersionedInspectionsClient, 'open' | 'submit'>

type Source = {
  readonly scopeKey: string
  readonly client: VersionedAssignmentInboxClient
}

type ListState = {
  readonly source: Source
  readonly load: 'loading' | 'ready' | 'error'
  readonly assignments: readonly VersionedPendingAssignment[]
}

type InboxRead =
  | { readonly ok: true; readonly data: readonly VersionedPendingAssignment[] }
  | { readonly ok: false }

type LegacySendMarker = {
  readonly scopeKey: string
  state: 'unreconciled' | 'refresh-started'
}

type VersionedSendState =
  | { readonly outcome: 'unresolved'; readonly acknowledgedAttemptId: string | null }
  | { readonly outcome: 'confirmed'; readonly attemptId: string }

type VersionedSendMarker = {
  readonly key: string
  readonly scopeKey: string
  readonly version: number
  readonly templateVersionId: string
  readonly title: string
  readonly area: VersionedOpenedInspectionV2['area']
  readonly dueOn: string
  state: VersionedSendState
  refreshStarted: boolean
}

type OpenedContext = {
  readonly source: Source
  readonly legacyClient: LegacyInboxInspectionsClient | undefined
  readonly data: VersionedOpenedInspection
  readonly request: number
  readonly recovering: boolean
  readonly detailClient: VersionedDetailClient | null
}

type RecoveryContext = {
  readonly marker: VersionedSendMarker
  readonly checking: boolean
}

type Selection = {
  readonly source: Source
  readonly row: VersionedPendingAssignment
  readonly openState: 'loading' | 'ready' | 'error'
  readonly opened: OpenedContext | null
  readonly recovery: RecoveryContext | null
}

function normalizedId(id: string): string {
  return id.toLowerCase()
}

function matchesPending(
  row: VersionedPendingAssignment,
  opened: VersionedOpenedInspection,
): boolean {
  return normalizedId(opened.id) === normalizedId(row.id)
    && opened.answerSchema === row.answerSchema
    && opened.version === row.version
    && opened.title === row.title
    && opened.area === row.area
    && opened.dueOn === row.dueOn
    && typeof opened.templateVersionId === 'string'
    && opened.templateVersionId.length > 0
}

/**
 * Shared release gate for both lanes' send guards. Definitive pre-write
 * rejections release a guard: `invalid`, `stale`, `unauthorized`,
 * `wrong-lane` and `unsupported`. Uncertain (`unconfirmed`),
 * `already-submitted` and any unlisted future reason retain the guard until a
 * read-back resolves it; never fall back.
 */
function releasesSendGuard(reason: VersionedInspectionsFailureReason): boolean {
  return reason === 'invalid'
    || reason === 'stale'
    || reason === 'unauthorized'
    || reason === 'wrong-lane'
    || reason === 'unsupported'
}

/**
 * Exact authoritative confirmation rule for a schema-2 send marker. A read
 * confirms only when it is schema 2, matches the pinned assignment id, version,
 * template version, title, area and due date, and stores an attempt id,
 * submitted time and non-empty answers. An unresolved marker (no acknowledged
 * submit attempt id) accepts that stored attempt as-is; an acknowledged marker
 * (submit returned an attempt id) additionally requires the exact same attempt
 * id, and a confirmed marker continues to require its confirmed attempt id.
 */
function authoritativeAttemptId(
  marker: VersionedSendMarker,
  opened: VersionedOpenedInspection,
): string | null {
  if (opened.answerSchema !== 2) return null
  if (normalizedId(opened.id) !== marker.key) return null
  if (opened.version !== marker.version) return null
  if (opened.templateVersionId !== marker.templateVersionId) return null
  if (opened.attemptId === null || opened.submittedAt === null) return null
  if (opened.answers === null || opened.answers.length === 0) return null
  if (opened.title !== marker.title
    || opened.area !== marker.area
    || opened.dueOn !== marker.dueOn) return null
  const attemptId = normalizedId(opened.attemptId)
  if (marker.state.outcome === 'confirmed') {
    return attemptId === marker.state.attemptId ? attemptId : null
  }
  if (marker.state.acknowledgedAttemptId !== null
    && attemptId !== marker.state.acknowledgedAttemptId) return null
  return attemptId
}

function markVersionedConfirmed(
  marker: VersionedSendMarker,
  opened: VersionedOpenedInspection,
): opened is VersionedOpenedInspectionV2 {
  const attemptId = authoritativeAttemptId(marker, opened)
  if (attemptId === null) return false
  marker.state = { outcome: 'confirmed', attemptId }
  return true
}

export function useVersionedAssignmentInbox({
  client,
  inspections,
  scopeKey,
  now = () => new Date(),
}: {
  readonly client: VersionedAssignmentInboxClient
  readonly inspections?: LegacyInboxInspectionsClient
  readonly scopeKey: string
  readonly now?: () => Date
}) {
  const candidate: Source = { scopeKey, client }
  const [activeSource, setActiveSource] = useState<Source>(candidate)
  if (activeSource.scopeKey !== scopeKey || activeSource.client !== client) {
    // A new source is a new immutable request identity; the discarded render never commits.
    setActiveSource(candidate)
  }

  const latestRequest = useRef(0)
  const latestOpen = useRef(0)
  const recoveryLock = useRef<number | null>(null)
  // Only legacy schema 1 sends use this lock and read-back map.
  const possibleSends = useRef(new Map<string, LegacySendMarker>())
  // Versioned guards live at inbox scope by normalized pinned assignment until scope change
  // or a definite non-submitted rejection of an unresolved write; a confirmed guard
  // keeps its exact attempt id and blocks any later resend.
  const versionedSends = useRef(new Map<string, VersionedSendMarker>())
  const activeSourceRef = useRef(activeSource)
  const [list, setList] = useState<ListState>(() => ({
    source: activeSource,
    load: 'loading',
    assignments: [],
  }))
  const [selection, setSelection] = useState<Selection | null>(null)

  useLayoutEffect(() => {
    const previous = activeSourceRef.current
    if (previous === activeSource) return
    activeSourceRef.current = activeSource
    if (previous.scopeKey !== activeSource.scopeKey) {
      possibleSends.current.clear()
      versionedSends.current.clear()
    }
    latestRequest.current += 1
    latestOpen.current += 1
    setSelection(null)
  }, [activeSource])

  const applyList = useCallback((request: number, source: Source, result: InboxRead) => {
    if (request !== latestRequest.current || activeSourceRef.current !== source) return
    setList((current) => result.ok
      ? { source, load: 'ready', assignments: result.data }
      : { source, load: 'error', assignments: current.source === source ? current.assignments : [] })
  }, [])

  const markPendingLoading = useCallback((source: Source) => {
    setList((current) => current.source === source
      ? { ...current, load: 'loading' }
      : { source, load: 'loading', assignments: [] })
  }, [])

  const loadPending = useCallback(async (source: Source) => {
    const request = ++latestRequest.current
    let result: InboxRead
    try {
      const response = await source.client.listPending()
      result = response.ok ? { ok: true, data: response.data } : { ok: false }
    } catch {
      result = { ok: false }
    }
    applyList(request, source, result)
  }, [applyList])

  useEffect(() => {
    const source = activeSource
    void loadPending(source)
    return () => {
      latestRequest.current += 1
      latestOpen.current += 1
    }
  }, [activeSource, loadPending])

  const visibleList: ListState = list.source === activeSource
    ? list
    : { source: activeSource, load: 'loading', assignments: [] }
  const currentSelection = selection && selection.source === activeSource ? selection : null
  const activeOpened = currentSelection?.opened
    && currentSelection.opened.source === activeSource
    && (currentSelection.opened.data.answerSchema !== 1
      || currentSelection.opened.legacyClient === inspections)
    ? currentSelection.opened
    : null
  const today = now()

  async function refresh() {
    const source = activeSource
    markPendingLoading(source)
    await loadPending(source)
  }

  async function refreshConfirmedPending(source: Source, assignmentId: string) {
    if (activeSourceRef.current !== source) return
    const key = normalizedId(assignmentId)
    const entry = possibleSends.current.get(key)
    if (!entry || entry.scopeKey !== source.scopeKey || entry.state !== 'unreconciled') return
    entry.state = 'refresh-started'
    markPendingLoading(source)
    await loadPending(source)
  }

  async function refreshConfirmedVersionedPending(source: Source, marker: VersionedSendMarker) {
    if (activeSourceRef.current !== source) return
    if (marker.scopeKey !== source.scopeKey) return
    if (marker.state.outcome !== 'confirmed' || marker.refreshStarted) return
    marker.refreshStarted = true
    markPendingLoading(source)
    await loadPending(source)
  }

  function createVersionedDetailClient(
    source: Source,
    pinned: VersionedOpenedInspectionV2,
  ): VersionedDetailClient {
    return {
      async open(assignmentId) {
        const result = await source.client.open(assignmentId)
        if (result.ok) confirmVersionedRead(source, result.data)
        return result
      },
      async submit(input) {
        const key = normalizedId(input.assignmentId)
        if (key !== normalizedId(pinned.id)) return { ok: false, reason: 'invalid' }
        if (versionedSends.current.has(key)) {
          // No second POST while the earlier marker is still unresolved.
          return { ok: false, reason: 'unconfirmed' }
        }
        const marker: VersionedSendMarker = {
          key,
          scopeKey: source.scopeKey,
          version: pinned.version,
          templateVersionId: pinned.templateVersionId,
          title: pinned.title,
          area: pinned.area,
          dueOn: pinned.dueOn,
          state: { outcome: 'unresolved', acknowledgedAttemptId: null },
          refreshStarted: false,
        }
        // Synchronous marker before the write: back/refresh/reopen can never forget it.
        versionedSends.current.set(key, marker)
        const result = await source.client.submit(input)
        if (result.ok) {
          if (versionedSends.current.get(key) === marker
            && marker.state.outcome === 'unresolved') {
            marker.state = {
              outcome: 'unresolved',
              acknowledgedAttemptId: normalizedId(result.data.id),
            }
          }
          return result
        }
        if (releasesSendGuard(result.reason)
          && marker.state.outcome === 'unresolved'
          && versionedSends.current.get(key) === marker) {
          versionedSends.current.delete(key)
        }
        return result
      },
    }
  }

  function settleConfirmedRecovery(
    source: Source,
    marker: VersionedSendMarker,
    opened: VersionedOpenedInspectionV2,
  ) {
    setSelection((current) => {
      if (!current || current.source !== source) return current
      if (!current.recovery || current.recovery.marker !== marker) return current
      return {
        ...current,
        recovery: null,
        opened: buildOpenedContext(source, opened, latestOpen.current),
      }
    })
  }

  function confirmVersionedRead(source: Source, opened: VersionedOpenedInspection) {
    if (activeSourceRef.current !== source) return
    const key = normalizedId(opened.id)
    const marker = versionedSends.current.get(key)
    if (!marker || marker.scopeKey !== source.scopeKey) return
    if (!markVersionedConfirmed(marker, opened)) return
    settleConfirmedRecovery(source, marker, opened)
    void refreshConfirmedVersionedPending(source, marker)
  }

  function buildOpenedContext(
    source: Source,
    opened: VersionedOpenedInspection,
    request: number,
  ): OpenedContext {
    const recovering = opened.answerSchema === 1
      && possibleSends.current.has(normalizedId(opened.id))
    return {
      source,
      legacyClient: opened.answerSchema === 1 ? inspections : undefined,
      data: opened,
      request,
      recovering,
      detailClient: opened.answerSchema === 2
        ? createVersionedDetailClient(source, opened)
        : null,
    }
  }

  async function openInspection(row: VersionedPendingAssignment) {
    const source = activeSource
    const key = normalizedId(row.id)
    const request = ++latestOpen.current
    setSelection({ source, row, openState: 'loading', opened: null, recovery: null })
    let result: VersionedInspectionsResult<VersionedOpenedInspection>
    try {
      result = await source.client.open(row.id)
    } catch {
      result = { ok: false, reason: 'unconfirmed' }
    }
    if (request !== latestOpen.current || activeSourceRef.current !== source) return
    const marker = versionedSends.current.get(key)
    const activeMarker = marker && marker.scopeKey === source.scopeKey ? marker : null
    if (!result.ok || !matchesPending(row, result.data)) {
      if (activeMarker) {
        setSelection({
          source,
          row,
          openState: 'ready',
          opened: null,
          recovery: { marker: activeMarker, checking: false },
        })
      } else {
        setSelection((current) => current && current.source === source && current.row.id === row.id
          ? { ...current, openState: 'error', opened: null, recovery: null }
          : current)
      }
      return
    }
    const opened = result.data
    if (activeMarker) {
      if (markVersionedConfirmed(activeMarker, opened)) {
        setSelection({
          source,
          row,
          openState: 'ready',
          opened: buildOpenedContext(source, opened, request),
          recovery: null,
        })
        void refreshConfirmedVersionedPending(source, activeMarker)
        return
      }
      setSelection({
        source,
        row,
        openState: 'ready',
        opened: null,
        recovery: { marker: activeMarker, checking: false },
      })
      return
    }
    setSelection({
      source,
      row,
      openState: 'ready',
      opened: buildOpenedContext(source, opened, request),
      recovery: null,
    })
    if (opened.answerSchema === 1 && opened.attemptId !== null && opened.submittedAt !== null) {
      void refreshConfirmedPending(source, opened.id)
    }
  }

  function back() {
    // Any open still in flight belongs to the document that was left behind.
    latestOpen.current += 1
    setSelection(null)
  }

  async function retryRecovery() {
    const current = currentSelection
    if (!current?.recovery || current.recovery.checking) return
    if (recoveryLock.current === latestOpen.current) return
    const source = activeSource
    if (current.source !== source) return
    const marker = current.recovery.marker
    if (versionedSends.current.get(marker.key) !== marker) {
      // The marker was released or confirmed elsewhere: re-open normally, GET only.
      void openInspection(current.row)
      return
    }
    const request = ++latestOpen.current
    recoveryLock.current = request
    setSelection((currentSelectionState) => currentSelectionState
      && currentSelectionState.source === source
      && currentSelectionState.recovery?.marker === marker
      ? {
          ...currentSelectionState,
          recovery: { ...currentSelectionState.recovery, checking: true },
        }
      : currentSelectionState)
    try {
      let result: VersionedInspectionsResult<VersionedOpenedInspection>
      try {
        result = await source.client.open(current.row.id)
      } catch {
        result = { ok: false, reason: 'unconfirmed' }
      }
      if (request !== latestOpen.current || activeSourceRef.current !== source) return
      if (versionedSends.current.get(marker.key) !== marker) {
        setSelection((currentSelectionState) => currentSelectionState
          && currentSelectionState.source === source
          && currentSelectionState.recovery?.marker === marker
          ? {
              ...currentSelectionState,
              recovery: { ...currentSelectionState.recovery, checking: false },
            }
          : currentSelectionState)
        return
      }
      if (result.ok && matchesPending(current.row, result.data)) {
        const opened = result.data
        if (markVersionedConfirmed(marker, opened)) {
          setSelection((currentSelectionState) => {
            if (!currentSelectionState || currentSelectionState.source !== source) return currentSelectionState
            if (currentSelectionState.recovery?.marker !== marker) return currentSelectionState
            return {
              ...currentSelectionState,
              recovery: null,
              opened: buildOpenedContext(source, opened, request),
            }
          })
          void refreshConfirmedVersionedPending(source, marker)
          return
        }
      }
      setSelection((currentSelectionState) => currentSelectionState
        && currentSelectionState.source === source
        && currentSelectionState.recovery?.marker === marker
        ? {
            ...currentSelectionState,
            recovery: { ...currentSelectionState.recovery, checking: false },
          }
        : currentSelectionState)
    } finally {
      if (recoveryLock.current === request) recoveryLock.current = null
    }
  }

  function handleConfirmed(confirmed: OpenedInspection) {
    if (!activeOpened || activeOpened.data.answerSchema !== 1) return
    if (activeOpened.request !== latestOpen.current) return
    if (normalizedId(confirmed.id) !== normalizedId(activeOpened.data.id)) return
    void refreshConfirmedPending(activeOpened.source, confirmed.id)
  }

  const legacyClient = inspections
  const legacySubmit = legacyClient?.submit
  const hasLegacySubmit = activeOpened !== null
    && activeOpened.data.answerSchema === 1
    && legacyClient !== undefined
    && legacySubmit !== undefined
  const submission: InspectionSubmission | undefined = hasLegacySubmit
    ? {
        async submit(input) {
          const source = activeSource
          const key = normalizedId(input.assignmentId)
          if (possibleSends.current.has(key)) return { ok: false, reason: 'unconfirmed' }
          const entry: LegacySendMarker = { scopeKey: source.scopeKey, state: 'unreconciled' }
          possibleSends.current.set(key, entry)
          const result = await legacySubmit.call(legacyClient, input)
          if (entry.scopeKey === source.scopeKey
            && possibleSends.current.get(key) === entry
            && entry.state === 'unreconciled'
            && !result.ok
            && releasesSendGuard(result.reason)) {
            possibleSends.current.delete(key)
            if (activeSourceRef.current === source) {
              setSelection((current) => {
                if (!current?.opened || current.opened.source !== source) return current
                if (current.opened.data.answerSchema !== 1) return current
                if (normalizedId(current.opened.data.id) !== key) return current
                if (!current.opened.recovering) return current
                return { ...current, opened: { ...current.opened, recovering: false } }
              })
            }
          }
          return result
        },
        readAttempt: legacyClient.open.bind(legacyClient),
      }
    : undefined

  const verification = activeOpened
    && activeOpened.data.answerSchema === 1
    && !hasLegacySubmit
    && activeOpened.recovering
    && activeOpened.legacyClient
    ? { readAttempt: activeOpened.legacyClient.open.bind(activeOpened.legacyClient) }
    : undefined

  return {
    assignments: visibleList.assignments,
    load: visibleList.load,
    selected: currentSelection?.row.id ?? null,
    openState: currentSelection?.openState ?? 'idle',
    activeOpened,
    recovery: currentSelection?.recovery ?? null,
    submission,
    verification,
    today,
    refresh,
    openInspection,
    retryRecovery,
    back,
    onConfirmed: handleConfirmed,
  }
}
