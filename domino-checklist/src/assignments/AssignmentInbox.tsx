import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import { AREA_LABELS, type AssignmentsClient, type WorkerAssignment } from './assignmentsClient'

/** The inbox only reads; row level security decides which rows exist for this worker. */
export type AssignmentInboxClient = Pick<AssignmentsClient, 'listMine'>

type DeadlineStatus = 'overdue' | 'due-soon' | 'pending'

const DEADLINE_LABELS: Record<DeadlineStatus, string> = {
  overdue: 'Vencida', 'due-soon': 'Vence pronto', pending: 'Pendiente',
}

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
  now = () => new Date(),
}: {
  client: AssignmentInboxClient
  now?: () => Date
}) {
  const latestRequest = useRef(0)
  const [assignments, setAssignments] = useState<readonly WorkerAssignment[]>([])
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')

  function apply(request: number, result: Awaited<ReturnType<AssignmentInboxClient['listMine']>>) {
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
    void client.listMine().then((result) => apply(request, result))
    return () => {
      latestRequest.current += 1
    }
  }, [client])

  async function refresh() {
    const request = ++latestRequest.current
    setLoad('loading')
    apply(request, await client.listMine())
  }

  const today = now()

  return (
    <Stack component="section" aria-labelledby="inbox-heading" spacing={2}>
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
  )
}
