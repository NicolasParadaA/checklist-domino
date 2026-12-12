import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { Tag } from 'primereact/tag'
import { useEffect, useRef, useState } from 'react'
import { InspectionDetail } from '../inspections/InspectionDetail'
import type { InspectionsClient, OpenedInspection } from '../inspections/inspectionsClient'
import { AREA_LABELS, type AssignmentsClient, type WorkerAssignment } from './assignmentsClient'

/** The inbox only reads; row level security decides which rows exist for this worker. */
export type AssignmentInboxClient = Pick<AssignmentsClient, 'listMine'>

/** The signed-in worker's own feed: pending inspections and the document behind one row. */
export type InboxInspectionsClient = Pick<InspectionsClient, 'listPending' | 'open'>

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
  const [assignments, setAssignments] = useState<readonly WorkerAssignment[]>([])
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [selected, setSelected] = useState<string | null>(null)
  const [opened, setOpened] = useState<OpenedInspection | null>(null)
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
    setOpened(result.data)
    setOpenState('ready')
  }

  function back() {
    // Any answer still in flight belongs to the document that was left behind.
    latestOpen.current += 1
    setSelected(null)
    setOpened(null)
    setOpenState('idle')
  }

  const today = now()

  return (
    <>
      <section
        className="worker-inbox"
        aria-labelledby="inbox-heading"
        aria-hidden={selected === null ? undefined : true}
        hidden={selected !== null}
      >
        <h2 id="inbox-heading">Mi bandeja</h2>
        {load === 'loading' && <p role="status">Cargando asignaciones…</p>}
        {load === 'error' && (
          <Message severity="error" text="No pudimos cargar tus asignaciones. Inténtalo de nuevo." />
        )}
        {load === 'ready' && assignments.length === 0 && (
          <p>No tienes asignaciones pendientes.</p>
        )}
        {load === 'ready' && assignments.length > 0 && (
          <ul className="worker-inbox__rows">
            {assignments.map((assignment) => {
              const status = deadlineStatus(assignment.dueOn, today)
              return (
                <li key={assignment.id}>
                  <div className="worker-inbox__row-title">
                    <h3>{assignment.title}</h3>
                    <Tag
                      rounded
                      value={DEADLINE_LABELS[status]}
                      severity={status === 'overdue' ? 'danger' : status === 'due-soon' ? 'warning' : 'secondary'}
                    />
                  </div>
                  <p className="worker-inbox__meta">
                    {`${AREA_LABELS[assignment.area]} · v${assignment.version} · Vence el ${assignment.dueOn}`}
                  </p>
                  {inspections ? (
                    <Button
                      type="button"
                      outlined
                      label="Abrir"
                      className="worker-inbox__open"
                      aria-label={`Abrir ${assignment.title}`}
                      onClick={() => void openInspection(assignment.id)}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
        <Button type="button" outlined label="Actualizar bandeja" onClick={() => void refresh()} />
        <p className="worker-inbox__note">
          Tus asignaciones aparecen aquí solas; la bandeja no depende de notificaciones.
        </p>
      </section>
      {selected !== null ? (
        <div className="worker-inbox__detail">
          {openState === 'loading' ? <p role="status">Abriendo checklist…</p> : null}
          {openState === 'error' ? <Message severity="error" text={OPEN_ERROR} /> : null}
          {openState === 'ready' && opened ? <InspectionDetail inspection={opened} /> : null}
          <Button type="button" outlined label="Volver a la bandeja" onClick={back} />
        </div>
      ) : null}
    </>
  )
}
