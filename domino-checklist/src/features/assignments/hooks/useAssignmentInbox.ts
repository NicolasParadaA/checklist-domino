import { useEffect, useRef, useState } from 'react'
import type { WorkerAssignment } from '../../../shared/kernel/workerAssignment'
import type { InspectionSubmission, InspectionsClient, OpenedInspection } from '../../inspections'
import type { AssignmentsClient } from '../api/assignmentsClient'

/** The inbox only reads; row level security decides which rows exist for this worker. */
export type AssignmentInboxClient = Pick<AssignmentsClient, 'listMine'>

/** The worker can still open an inspection with a read-only adapter. */
export type InboxInspectionsClient =
  Pick<InspectionsClient, 'listPending' | 'open'> &
  Partial<Pick<InspectionsClient, 'submit'>>

type OpenedContext = {
  readonly data: OpenedInspection
  readonly client: InboxInspectionsClient
  readonly request: number
  readonly recovering: boolean
}

type InboxRead =
  | { readonly ok: true; readonly data: readonly WorkerAssignment[] }
  | { readonly ok: false }

export function useAssignmentInbox({
  client,
  inspections,
  now = () => new Date(),
}: {
  client: AssignmentInboxClient
  /** Present for the signed-in worker: its pending RPC is then the only feed. */
  inspections?: InboxInspectionsClient
  now?: () => Date
}) {
  const latestRequest = useRef(0)
  const latestOpen = useRef(0)
  // AuthApp keys this inbox by worker, so the lock survives replacing that worker's adapter.
  const possibleSends = useRef(new Map<string, 'unreconciled' | 'refresh-started'>())
  const [assignments, setAssignments] = useState<readonly WorkerAssignment[]>([])
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [selected, setSelected] = useState<string | null>(null)
  const [opened, setOpened] = useState<OpenedContext | null>(null)
  const [openState, setOpenState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  function apply(request: number, result: InboxRead) {
    // Discard a response that arrived after unmount or after a newer request.
    if (request !== latestRequest.current) return
    if (!result.ok) {
      setLoad('error')
      return
    }
    setAssignments(result.data)
    setLoad('ready')
  }

  useEffect(() => {
    const request = ++latestRequest.current
    // The worker's own pending feed replaces the broader assignment read; a
    // failure is reported and never replaced by that broader read.
    const read: Promise<InboxRead> = inspections ? inspections.listPending() : client.listMine()
    void read.then((result) => apply(request, result))
    return () => {
      latestRequest.current += 1
      latestOpen.current += 1
    }
  }, [client, inspections])

  async function refresh() {
    const request = ++latestRequest.current
    setLoad('loading')
    apply(request, await (inspections ? inspections.listPending() : client.listMine()))
  }

  async function refreshConfirmedPending(source: InboxInspectionsClient, assignmentId: string) {
    if (possibleSends.current.get(assignmentId) !== 'unreconciled') return
    possibleSends.current.set(assignmentId, 'refresh-started')
    const request = ++latestRequest.current
    setLoad('loading')
    let result: InboxRead
    try {
      result = await source.listPending()
    } catch {
      result = { ok: false }
    }
    apply(request, result)
  }

  async function openInspection(assignmentId: string) {
    if (!inspections) return
    // One click, one read: opening a row never reloads the feed.
    const request = ++latestOpen.current
    setSelected(assignmentId)
    setOpened(null)
    setOpenState('loading')
    const result = await inspections.open(assignmentId)
    if (request !== latestOpen.current) return
    if (!result.ok) {
      setOpenState('error')
      return
    }
    const { id, attemptId, submittedAt } = result.data
    setOpened({
      data: result.data,
      client: inspections,
      request,
      recovering: possibleSends.current.has(id),
    })
    setOpenState('ready')
    if (id === assignmentId && attemptId !== null && submittedAt !== null) {
      void refreshConfirmedPending(inspections, id)
    }
  }

  function back() {
    // Any answer still in flight belongs to the document that was left behind.
    latestOpen.current += 1
    setSelected(null)
    setOpened(null)
    setOpenState('idle')
  }

  const today = now()
  const activeOpened = opened?.client === inspections ? opened : null
  const submit = activeOpened?.client.submit
  const submission: InspectionSubmission | undefined = activeOpened && submit
    ? {
        async submit(input) {
          const source = activeOpened.client
          const { assignmentId } = input
          if (possibleSends.current.has(assignmentId)) return { ok: false, reason: 'unconfirmed' }
          possibleSends.current.set(assignmentId, 'unreconciled')
          const result = await submit.call(source, input)
          if (possibleSends.current.get(assignmentId) === 'unreconciled' && !result.ok && (
            result.reason === 'invalid' || result.reason === 'stale' || result.reason === 'unauthorized'
          )) {
            possibleSends.current.delete(assignmentId)
            setOpened((current) => current?.data.id === assignmentId && current.recovering
              ? { ...current, recovering: false }
              : current)
          }
          return result
        },
        readAttempt: activeOpened.client.open.bind(activeOpened.client),
      }
    : undefined

  const verification = activeOpened && !submit && activeOpened.recovering
    ? { readAttempt: activeOpened.client.open.bind(activeOpened.client) }
    : undefined

  function handleConfirmed(confirmed: OpenedInspection) {
    if (activeOpened && activeOpened.request === latestOpen.current && confirmed.id === activeOpened.data.id) {
      void refreshConfirmedPending(activeOpened.client, confirmed.id)
    }
  }

  return {
    assignments,
    load,
    selected,
    openState,
    activeOpened,
    submission,
    verification,
    today,
    refresh,
    openInspection,
    back,
    onConfirmed: handleConfirmed,
  }
}
