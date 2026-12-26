import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { OpenedInspection } from '../api/inspectionsClient'
import { useInspectionSubmission } from '../hooks/useInspectionSubmission'
import type {
  InspectionFeedbackKey,
  InspectionSubmission,
} from '../model/inspectionSubmission'
import { InspectionForm } from './InspectionForm'

export type { InspectionSubmission }

const NOT_SENT = 'Aún no se ha enviado.'
const SENT_WITHOUT_TIME = 'Enviada.'
const SENDING = 'Enviando inspección…'
const CHECKING = 'Comprobando si el envío quedó registrado…'
const FEEDBACK_MESSAGES: Record<InspectionFeedbackKey, string> = {
  'not-sent': NOT_SENT,
  unconfirmed: 'No sabemos si el envío quedó registrado. Comprueba el envío antes de continuar: no se reenviará solo.',
  invalid: 'El servidor rechazó el envío. Corrige las respuestas y vuelve a intentar.',
  stale: 'Esta asignación ya no está disponible. Vuelve a la bandeja para actualizarla.',
  unauthorized: 'No tienes permiso para enviar esta inspección. Verifica tu cuenta o pide ayuda a tu administrador.',
}
const STATUS_MESSAGES = { sending: SENDING, checking: CHECKING } as const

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

/**
 * One assignment's detail: its frozen items, the first attempt's answers and the
 * confirmation of that send. Without `submission` it stays read-only.
 */
export function InspectionDetail({
  inspection,
  submission,
  verification,
  recovering = false,
  onConfirmed,
}: {
  inspection: OpenedInspection
  /** Optional: without it the detail never sends. */
  submission?: InspectionSubmission
  /** Allows recovery after the adapter loses write capability. */
  verification?: Pick<InspectionSubmission, 'readAttempt'>
  /** A previous detail started a send whose outcome still needs verification. */
  recovering?: boolean
  /** Called once, when a send is really confirmed, so a caller may refresh. */
  onConfirmed?: (confirmed: OpenedInspection) => void
}) {
  const { shown, feedback, status, locked, showSubmissionForm, send, checkAgain } = useInspectionSubmission({
    inspection,
    submission,
    verification,
    recovering,
    onConfirmed,
  })
  const { id, items } = inspection

  return (
    <section aria-labelledby="inspection-detail-heading" className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 p-4">
      <h2 id="inspection-detail-heading" className="m-0 text-xl font-bold text-slate-950 wrap-anywhere">{inspection.title}</h2>
      <p className="text-sm text-slate-600">
        {`${AREA_LABELS[inspection.area]} · v${inspection.version} · Vence el ${inspection.dueOn}`}
      </p>
      {status === null ? null : <p role="status" className="text-sm font-medium text-blue-900">{STATUS_MESSAGES[status]}</p>}
      {shown.kind === 'confirmed' ? (
        <p role="alert" className="rounded-lg border border-green-300 bg-green-50 p-4 font-medium text-green-950">
          {shown.submittedAt === null
            ? SENT_WITHOUT_TIME
            : <>Enviada el <time dateTime={shown.submittedAt}>{formatSubmittedAt(shown.submittedAt)}</time></>}
        </p>
      ) : feedback === null ? null : (
        <p role="alert" className={`rounded-lg border p-4 font-medium ${
          feedback.severity === 'info' ? 'border-blue-300 bg-blue-50 text-blue-950' :
            feedback.severity === 'warning' ? 'border-amber-300 bg-amber-50 text-amber-950' :
              'border-red-300 bg-red-50 text-red-950'
        }`}>{FEEDBACK_MESSAGES[feedback.messageKey]}</p>
      )}
      {showSubmissionForm ? (
        <InspectionForm key={id} items={items} onSubmit={send} disabled={locked} />
      ) : (
        <ol className="flex min-w-0 flex-col gap-2 pl-6">
          {items.map((item, index) => (
            <li key={`item:${index}`} className="text-base text-slate-900 wrap-anywhere">{item}</li>
          ))}
        </ol>
      )}
      {shown.kind === 'uncertain' ? (
        <button
          type="button"
          onClick={checkAgain}
          className="min-h-12 self-start rounded-lg border border-blue-800 px-5 py-3 font-semibold text-blue-900 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2"
        >Comprobar envío</button>
      ) : null}
    </section>
  )
}
