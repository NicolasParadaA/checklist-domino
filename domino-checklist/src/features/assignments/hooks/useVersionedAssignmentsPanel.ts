import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { nonblank } from '../../../shared/kernel/nonblank'
import type {
  VersionedAssignmentWorker,
  VersionedAssignmentsClient,
  VersionedAssignmentsFailureReason,
  VersionedAssignmentsResult,
  VersionedPublishedAssignment,
} from '../api/versionedAssignmentsClient'
import {
  classifyPublishedVersions,
  reconcileVersionSelection,
  validateVersionedAssignmentChoice,
  visiblePublishedVersions,
  type VersionedAssignmentFieldErrors,
} from '../model/versionedAssignmentRules'

export type VersionedAssignmentsNotice =
  | {
      readonly kind: 'confirmed'
      readonly assignmentId: string
      readonly version: VersionedPublishedAssignment
      readonly worker: VersionedAssignmentWorker
      readonly dueOn: string
    }
  | {
      readonly kind: 'failure'
      readonly reason: 'unauthorized' | 'missing' | 'invalid' | 'unsupported'
    }
  | { readonly kind: 'uncertain' }

export type VersionedAssignmentsRecovery = 'none' | 'needs-refresh' | 'uncertain'

type Source = {
  readonly client: VersionedAssignmentsClient
}

type PanelState = {
  readonly source: Source
  readonly load: 'loading' | 'ready' | 'error'
  readonly loadFailure: VersionedAssignmentsFailureReason | null
  readonly versions: readonly VersionedPublishedAssignment[]
  readonly workers: readonly VersionedAssignmentWorker[]
  readonly showOlder: boolean
  readonly versionId: string
  readonly workerId: string
  readonly dueOn: string
  readonly creationKey: string
  readonly validation: VersionedAssignmentFieldErrors
  readonly submitting: boolean
  readonly notice: VersionedAssignmentsNotice | null
  readonly recovery: VersionedAssignmentsRecovery
}

const NO_FIELD_ERRORS: VersionedAssignmentFieldErrors = {
  version: false,
  worker: false,
  date: false,
}

function newCreationKey(): string {
  return crypto.randomUUID()
}

function initialState(source: Source): PanelState {
  return {
    source,
    load: 'loading',
    loadFailure: null,
    versions: [],
    workers: [],
    showOlder: false,
    versionId: '',
    workerId: '',
    dueOn: '',
    creationKey: newCreationKey(),
    validation: NO_FIELD_ERRORS,
    submitting: false,
    notice: null,
    recovery: 'none',
  }
}

async function readSafely<T>(
  read: () => Promise<VersionedAssignmentsResult<T>>,
): Promise<VersionedAssignmentsResult<T>> {
  try {
    return await read()
  } catch {
    return { ok: false, reason: 'unavailable' }
  }
}

export function useVersionedAssignmentsPanel(client: VersionedAssignmentsClient) {
  const candidate: Source = { client }
  const [activeSource, setActiveSource] = useState<Source>(candidate)
  if (activeSource.client !== client) setActiveSource(candidate)

  const sourceRef = useRef(activeSource)
  const session = useRef(0)
  const loadToken = useRef(0)
  const submitLock = useRef(false)
  const [state, setState] = useState<PanelState>(() => initialState(activeSource))
  const current: PanelState = state.source === activeSource
    ? state
    : initialState(activeSource)

  useLayoutEffect(() => {
    if (sourceRef.current === activeSource) return
    sourceRef.current = activeSource
    session.current += 1
    loadToken.current += 1
    submitLock.current = false
    setState(initialState(activeSource))
  }, [activeSource])

  useLayoutEffect(() => () => {
    // A disposed panel ignores late list and write settlements.
    session.current += 1
    loadToken.current += 1
    submitLock.current = false
  }, [])

  const loadOptions = useCallback((source: Source) => {
    const token = ++loadToken.current
    const sessionAt = session.current
    return Promise.all([
      readSafely(() => source.client.listPublished()),
      readSafely(() => source.client.listWorkers()),
    ]).then(([published, available]) => {
      if (token !== loadToken.current || sessionAt !== session.current
        || sourceRef.current !== source) return
      if (!published.ok || !available.ok) {
        const reason = !published.ok
          ? published.reason
          : !available.ok ? available.reason : 'unavailable'
        setState((previous) => previous.source !== source
          ? previous
          : {
              ...previous,
              load: 'error',
              loadFailure: reason,
              versions: [],
              workers: [],
            })
        return
      }
      const versions = published.data
      const workers = available.data
      // Precompute outside the updater so the updater stays pure; the key is
      // adopted only when reconciliation clears a hidden selection.
      const nextCreationKey = newCreationKey()
      setState((previous) => {
        if (previous.source !== source) return previous
        const reconciled = reconcileVersionSelection(
          versions,
          previous.showOlder,
          previous.versionId,
        )
        return {
          ...previous,
          load: 'ready',
          loadFailure: null,
          versions,
          workers,
          versionId: reconciled.versionId,
          creationKey: reconciled.rotateCreationKey
            ? nextCreationKey
            : previous.creationKey,
          workerId: workers.some((entry) => entry.id === previous.workerId)
            ? previous.workerId
            : '',
        }
      })
    })
  }, [])

  useEffect(() => {
    const source = activeSource
    void loadOptions(source)
    return () => {
      loadToken.current += 1
    }
  }, [activeSource, loadOptions])

  async function refresh() {
    if (submitLock.current) return
    const source = activeSource
    if (sourceRef.current !== source) return
    // A reload clears any stale success or failure notice; it never writes.
    setState((previous) => previous.source !== source
      ? previous
      : {
          ...previous,
          load: 'loading',
          loadFailure: null,
          validation: NO_FIELD_ERRORS,
          notice: null,
          recovery: 'none',
        })
    await loadOptions(source)
  }

  function changeVersion(value: string) {
    const nextCreationKey = newCreationKey()
    setState((previous) => {
      if (previous.source !== activeSource || previous.load !== 'ready'
        || previous.submitting) return previous
      const visible = visiblePublishedVersions(previous.versions, previous.showOlder)
      if (value !== '' && !visible.some((entry) => entry.id === value)) return previous
      return {
        ...previous,
        versionId: value,
        creationKey: nextCreationKey,
        validation: { ...previous.validation, version: false },
        notice: previous.recovery === 'none' ? null : previous.notice,
      }
    })
  }

  function changeShowOlder(value: boolean) {
    const snapshot = state.source === activeSource ? state : initialState(activeSource)
    // Decide and allocate the replacement key before scheduling the updater.
    const nextCreationKey = !value && reconcileVersionSelection(
      snapshot.versions,
      false,
      snapshot.versionId,
    ).rotateCreationKey
      ? newCreationKey()
      : null
    setState((previous) => {
      if (previous.source !== activeSource || previous.load !== 'ready'
        || previous.submitting || previous.showOlder === value) return previous
      if (value) return { ...previous, showOlder: true }
      const reconciled = reconcileVersionSelection(previous.versions, false, previous.versionId)
      if (!reconciled.rotateCreationKey) return { ...previous, showOlder: false }
      return {
        ...previous,
        showOlder: false,
        versionId: reconciled.versionId,
        creationKey: nextCreationKey ?? previous.creationKey,
        validation: { ...previous.validation, version: false },
        notice: previous.recovery === 'none' ? null : previous.notice,
      }
    })
  }

  function changeWorker(value: string) {
    const nextCreationKey = newCreationKey()
    setState((previous) => {
      if (previous.source !== activeSource || previous.load !== 'ready'
        || previous.submitting) return previous
      return {
        ...previous,
        workerId: value,
        creationKey: nextCreationKey,
        validation: { ...previous.validation, worker: false },
        notice: previous.recovery === 'none' ? null : previous.notice,
      }
    })
  }

  function changeDueOn(value: string) {
    const nextCreationKey = newCreationKey()
    setState((previous) => {
      if (previous.source !== activeSource || previous.load !== 'ready'
        || previous.submitting) return previous
      return {
        ...previous,
        dueOn: value,
        creationKey: nextCreationKey,
        validation: { ...previous.validation, date: false },
        notice: previous.recovery === 'none' ? null : previous.notice,
      }
    })
  }

  async function submit() {
    const source = activeSource
    if (sourceRef.current !== source || submitLock.current) return
    const snapshot = state.source === source ? state : initialState(source)
    if (snapshot.load !== 'ready' || snapshot.submitting || snapshot.recovery !== 'none') {
      return
    }
    const visibleVersions = visiblePublishedVersions(snapshot.versions, snapshot.showOlder)
    const validation = validateVersionedAssignmentChoice({
      versionId: snapshot.versionId,
      workerId: snapshot.workerId,
      dueOn: snapshot.dueOn,
      versionIds: visibleVersions.map((entry) => entry.id),
      workerIds: snapshot.workers.map((entry) => entry.id),
    })
    if (validation.version || validation.worker || validation.date) {
      setState((previous) => previous.source !== source
        ? previous
        : { ...previous, validation, notice: null })
      return
    }
    const version = visibleVersions.find((entry) => entry.id === snapshot.versionId)
    const worker = snapshot.workers.find((entry) => entry.id === snapshot.workerId)
    if (!version || !worker) return

    // Acquire the synchronous lock before any state update or awaited write.
    submitLock.current = true
    const sessionAt = session.current
    const dueOn = snapshot.dueOn
    const creationKey = snapshot.creationKey
    setState((previous) => previous.source !== source
      ? previous
      : {
          ...previous,
          submitting: true,
          validation: NO_FIELD_ERRORS,
          notice: null,
        })
    let result: VersionedAssignmentsResult<{ readonly id: string }>
    try {
      result = await source.client.create({
        versionId: version.id,
        workerId: worker.id,
        dueOn,
        creationKey,
      })
    } catch {
      result = { ok: false, reason: 'unavailable' }
    }
    if (sessionAt !== session.current || sourceRef.current !== source) return
    submitLock.current = false

    if (result.ok && result.data && typeof result.data.id === 'string'
      && nonblank(result.data.id)) {
      const nextCreationKey = newCreationKey()
      setState((previous) => previous.source !== source
        ? previous
        : {
            ...previous,
            submitting: false,
            recovery: 'none',
            versionId: '',
            workerId: '',
            dueOn: '',
            creationKey: nextCreationKey,
            validation: NO_FIELD_ERRORS,
            notice: {
              kind: 'confirmed',
              assignmentId: result.data.id,
              version,
              worker,
              dueOn,
            },
          })
      return
    }
    if (result.ok || result.reason === 'unavailable') {
      setState((previous) => previous.source !== source
        ? previous
        : {
            ...previous,
            submitting: false,
            recovery: 'uncertain',
            notice: { kind: 'uncertain' },
          })
      return
    }
    if (result.reason === 'missing') {
      const nextCreationKey = newCreationKey()
      setState((previous) => previous.source !== source
        ? previous
        : {
            ...previous,
            submitting: false,
            recovery: 'needs-refresh',
            creationKey: nextCreationKey,
            notice: { kind: 'failure', reason: 'missing' },
          })
      return
    }
    const reason = result.reason
    const nextCreationKey = newCreationKey()
    setState((previous) => previous.source !== source
      ? previous
      : {
          ...previous,
          submitting: false,
          recovery: 'none',
          creationKey: nextCreationKey,
          notice: { kind: 'failure', reason },
        })
  }

  const classification = classifyPublishedVersions(current.versions)
  return {
    versions: visiblePublishedVersions(current.versions, current.showOlder),
    latestByTemplate: classification.latestByTemplate,
    workers: current.workers,
    showOlder: current.showOlder,
    load: current.load,
    loadFailure: current.loadFailure,
    versionId: current.versionId,
    workerId: current.workerId,
    dueOn: current.dueOn,
    validation: current.validation,
    submitting: current.submitting,
    recovery: current.recovery,
    notice: current.notice,
    changeVersion,
    changeShowOlder,
    changeWorker,
    changeDueOn,
    refresh,
    submit,
  }
}
