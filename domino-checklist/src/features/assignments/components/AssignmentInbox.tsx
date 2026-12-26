import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { useEffect, useRef, useState } from 'react'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { WorkerAssignment } from '../../../shared/kernel/workerAssignment'
import { InspectionDetail, type InspectionSubmission, type InspectionsClient, type OpenedInspection } from '../../inspections'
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

type DeadlineStatus = 'overdue' | 'due-soon' | 'pending'

const DEADLINE_LABELS: Record<DeadlineStatus, string> = {
  overdue: 'Vencida', 'due-soon': 'Vence pronto', pending: 'Pendiente',
}

const OPEN_ERROR = 'No pudimos abrir este checklist. Inténtalo de nuevo.'

/**
 * Proleptic-Gregorian day number of a calendar date. Pure integer arithmetic:
 * a stored calendar date never becomes an instant, so no time zone or DST rule
 * can move it to a different day.
 */
function dayNumber(year: number, month: number, day: number): number {
  const adjustedYear = year - (month <= 2 ? 1 : 0)
  const era = Math.floor(adjustedYear / 400)
  const yearOfEra = adjustedYear - era * 400
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}

/**
 * Compares the stored `YYYY-MM-DD` deadline with today in the device's local
 * calendar: yesterday or earlier is overdue, today and tomorrow are due soon.
 */
function deadlineStatus(dueOn: string, now: Date): DeadlineStatus {
  const beforeCommonEra = dueOn.endsWith(' BC')
  const calendarDate = beforeCommonEra ? dueOn.slice(0, -3) : dueOn
  const [displayYear, month, day] = calendarDate.split('-').map(Number)
  const year = beforeCommonEra ? 1 - displayYear : displayYear
  const remaining = dayNumber(year, month, day) -
    dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate())
  if (remaining < 0) return 'overdue'
  if (remaining <= 1) return 'due-soon'
  return 'pending'
}

export function AssignmentInbox({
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

  return (
    <>
      <section
        aria-labelledby="inbox-heading"
        aria-hidden={selected === null ? undefined : true}
        className={selected === null ? 'flex flex-col gap-4' : 'hidden'}
      >
        <h2 id="inbox-heading" className="m-0 text-2xl font-semibold">Mi bandeja</h2>
        {load === 'loading' && <p role="status">Cargando asignaciones…</p>}
        {load === 'error' && <Message severity="error" text="No pudimos cargar tus asignaciones. Inténtalo de nuevo." />}
        {load === 'ready' && assignments.length === 0 && <p>No tienes asignaciones pendientes.</p>}
        {load === 'ready' && assignments.length > 0 && (
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
            {assignments.map((assignment) => {
              const status = deadlineStatus(assignment.dueOn, today)
              return (
                <li key={assignment.id} className="min-w-0">
                  <article aria-labelledby={`assignment-${assignment.id}-title`}
                    className="flex h-full flex-col gap-3 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-slate-900 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 id={`assignment-${assignment.id}-title`} className="m-0 min-w-0 text-lg font-semibold wrap-anywhere">{assignment.title}</h3>
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${status === 'overdue' ? 'bg-red-100 text-red-800' : status === 'due-soon' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'}`}>
                        {DEADLINE_LABELS[status]}
                      </span>
                    </div>
                    <p className="m-0 text-sm text-slate-600">
                      {`${AREA_LABELS[assignment.area]} · v${assignment.version} · Vence el ${assignment.dueOn}`}
                    </p>
                    {inspections ? (
                      <div className="mt-auto flex flex-col gap-2 pt-1 sm:flex-row">
                        <Button type="button" label="Abrir" icon="pi pi-arrow-right" iconPos="right"
                          aria-label={`Abrir ${assignment.title}`} onClick={() => void openInspection(assignment.id)} />
                      </div>
                    ) : null}
                  </article>
                </li>
              )
            })}
          </ul>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" label="Actualizar bandeja" outlined onClick={() => void refresh()} />
        </div>
        <p className="m-0 text-sm text-slate-600">
          Tus asignaciones aparecen aquí solas; la bandeja no depende de notificaciones.
        </p>
      </section>
      {selected !== null ? (
        <div className="flex flex-col gap-4">
          {openState === 'loading' ? <p role="status">Abriendo checklist…</p> : null}
          {openState === 'error' ? <Message severity="error" text={OPEN_ERROR} /> : null}
          {openState === 'ready' && activeOpened ? (
            <InspectionDetail
              inspection={activeOpened.data}
              submission={submission}
              verification={!submit && activeOpened.recovering
                ? { readAttempt: activeOpened.client.open.bind(activeOpened.client) }
                : undefined}
              recovering={activeOpened.recovering}
              onConfirmed={(confirmed) => {
                if (activeOpened.request === latestOpen.current && confirmed.id === activeOpened.data.id) {
                  void refreshConfirmedPending(activeOpened.client, confirmed.id)
                }
              }}
            />
          ) : null}
          <Button type="button" label="Volver a la bandeja" outlined onClick={back} />
        </div>
      ) : null}
    </>
  )
}
