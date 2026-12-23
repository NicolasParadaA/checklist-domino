import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import { InspectionDetail, type InspectionSubmission } from '../inspections/InspectionDetail'
import type { InspectionsClient, OpenedInspection } from '../inspections/inspectionsClient'
import { AREA_LABELS, type AssignmentsClient, type WorkerAssignment } from './assignmentsClient'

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
      <Stack
        component="section"
        aria-labelledby="inbox-heading"
        aria-hidden={selected === null ? undefined : true}
        spacing={2}
        sx={selected === null ? undefined : { display: 'none' }}
      >
        <Typography id="inbox-heading" component="h2" variant="h5">Mi bandeja</Typography>
        {load === 'loading' && <Typography role="status">Cargando asignaciones…</Typography>}
        {load === 'error' && (
          <Alert severity="error">No pudimos cargar tus asignaciones. Inténtalo de nuevo.</Alert>
        )}
        {load === 'ready' && assignments.length === 0 && (
          <Typography>No tienes asignaciones pendientes.</Typography>
        )}
        {load === 'ready' && assignments.length > 0 && (
          <Stack component="ul" spacing={1.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {assignments.map((assignment) => {
              const status = deadlineStatus(assignment.dueOn, today)
              return (
                <Box component="li" key={assignment.id}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography component="h3" variant="subtitle1">{assignment.title}</Typography>
                    <Chip
                      size="small"
                      label={DEADLINE_LABELS[status]}
                      color={status === 'overdue' ? 'error' : status === 'due-soon' ? 'warning' : 'default'}
                    />
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    {`${AREA_LABELS[assignment.area]} · v${assignment.version} · Vence el ${assignment.dueOn}`}
                  </Typography>
                  {inspections ? (
                    <Button
                      variant="outlined"
                      sx={{ mt: 1 }}
                      aria-label={`Abrir ${assignment.title}`}
                      onClick={() => void openInspection(assignment.id)}
                    >
                      Abrir
                    </Button>
                  ) : null}
                </Box>
              )
            })}
          </Stack>
        )}
        <Button variant="outlined" onClick={() => void refresh()}>Actualizar bandeja</Button>
        <Typography variant="body2" color="text.secondary">
          Tus asignaciones aparecen aquí solas; la bandeja no depende de notificaciones.
        </Typography>
      </Stack>
      {selected !== null ? (
        <Stack spacing={2}>
          {openState === 'loading' ? <Typography role="status">Abriendo checklist…</Typography> : null}
          {openState === 'error' ? <Alert severity="error">{OPEN_ERROR}</Alert> : null}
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
          <Button variant="outlined" onClick={back}>Volver a la bandeja</Button>
        </Stack>
      ) : null}
    </>
  )
}
