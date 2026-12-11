import { Alert, Stack, Typography } from '@mui/material'
import { AREA_LABELS } from '../assignments/assignmentsClient'
import type { OpenedInspection } from './inspectionsClient'

const SENT_WITHOUT_ATTEMPT = 'Aún no se ha enviado.'

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/**
 * A submitted attempt stores an absolute instant, so only its display follows
 * the device calendar. The assignment's own `dueOn` date is never converted.
 */
function formatSubmittedAt(submittedAt: string): string {
  const sent = new Date(submittedAt)
  if (Number.isNaN(sent.getTime())) return submittedAt
  const day = `${pad(sent.getDate())}/${pad(sent.getMonth() + 1)}/${sent.getFullYear()}`
  return `${day} ${pad(sent.getHours())}:${pad(sent.getMinutes())}`
}

/** Read-only view of the exact version the worker was assigned. Answers come later. */
export function InspectionDetail({ inspection }: { inspection: OpenedInspection }) {
  const { attemptId, submittedAt, items } = inspection

  return (
    <Stack component="section" aria-labelledby="inspection-detail-heading" spacing={2}>
      <Typography id="inspection-detail-heading" component="h2" variant="h5">{inspection.title}</Typography>
      <Typography variant="body2" color="text.secondary">
        {`${AREA_LABELS[inspection.area]} · v${inspection.version} · Vence el ${inspection.dueOn}`}
      </Typography>
      {attemptId !== null && submittedAt !== null ? (
        <Alert severity="success">
          Enviada el <time dateTime={submittedAt}>{formatSubmittedAt(submittedAt)}</time>
        </Alert>
      ) : (
        <Alert severity="info">{SENT_WITHOUT_ATTEMPT}</Alert>
      )}
      <Stack component="ol" spacing={1} sx={{ m: 0, pl: 3 }}>
        {items.map((item, index) => (
          <Typography key={`item:${index}`} component="li" variant="body1">{item}</Typography>
        ))}
      </Stack>
    </Stack>
  )
}
