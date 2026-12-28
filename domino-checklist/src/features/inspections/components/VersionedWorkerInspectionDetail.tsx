import { useId, useState } from 'react'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { VersionedOpenedInspectionV2 } from '../api/versionedInspectionsClient'
import {
  useVersionedInspectionSubmission,
  type VersionedInspectionSubmissionClient,
  type VersionedInspectionSubmissionPhase,
} from '../hooks/useVersionedInspectionSubmission'
import { VersionedInspectionForm } from './VersionedInspectionForm'
import { VersionedInspectionResult } from './VersionedInspectionResult'

const NOT_SENT = 'Aún no se ha enviado.'
const SENDING = 'Enviando inspección…'
const CHECKING = 'Comprobando si el envío quedó registrado…'
const SENT_WITHOUT_TIME = 'Enviada.'
const UNCONFIRMED = 'No sabemos si el envío quedó registrado. Comprueba el envío antes de continuar: no se reenviará solo.'
const INVALID = 'El servidor rechazó el envío. Corrige las respuestas y vuelve a intentar.'
const STALE = 'Esta asignación ya no está disponible. Vuelve a la bandeja para actualizarla.'
const UNAUTHORIZED = 'No tienes permiso para enviar esta inspección. Verifica tu cuenta o pide ayuda a tu administrador.'
const WRONG_LANE = 'Esta inspección no pertenece al formato configurable y no puede enviarse desde esta vista.'
const UNSUPPORTED = 'No pudimos mostrar esta inspección porque sus datos guardados no son compatibles.'

const LOCKED_MESSAGES = {
  stale: STALE,
  unauthorized: UNAUTHORIZED,
  'wrong-lane': WRONG_LANE,
  unsupported: UNSUPPORTED,
} as const

const TONE_CLASSES = {
  info: 'border-blue-300 bg-blue-50 text-blue-950',
  warning: 'border-amber-300 bg-amber-50 text-amber-950',
  error: 'border-red-300 bg-red-50 text-red-950',
} as const

type Feedback = {
  readonly tone: keyof typeof TONE_CLASSES
  readonly message: string
}

function feedbackOf(phase: VersionedInspectionSubmissionPhase): Feedback | null {
  switch (phase.kind) {
    case 'editing':
      return { tone: 'info', message: NOT_SENT }
    case 'uncertain':
      return { tone: 'warning', message: UNCONFIRMED }
    case 'rejected':
      if (phase.reason === 'invalid') return { tone: 'error', message: INVALID }
      return { tone: 'error', message: LOCKED_MESSAGES[phase.reason] }
    default:
      return null
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatSubmittedAt(submittedAt: string): string {
  const sent = new Date(submittedAt)
  if (Number.isNaN(sent.getTime())) return submittedAt
  const day = `${pad(sent.getDate())}/${pad(sent.getMonth() + 1)}/${sent.getFullYear()}`
  return `${day} ${pad(sent.getHours())}:${pad(sent.getMinutes())}`
}

function formIdentity(scopeKey: string, assignment: VersionedOpenedInspectionV2, clientRevision: number): string {
  return JSON.stringify([
    clientRevision,
    scopeKey,
    assignment.answerSchema,
    assignment.id,
    assignment.version,
    assignment.templateVersionId,
    assignment.attemptId ?? '',
    assignment.submittedAt ?? '',
  ])
}

export type VersionedWorkerInspectionDetailProps = {
  /** Already opened schema 2 assignment; its pinned identity is never rewritten. */
  readonly assignment: VersionedOpenedInspectionV2
  /** Scoped v2 client exposing only `open` and `submit`. */
  readonly client: VersionedInspectionSubmissionClient
  /** Required key for the signed-in user, session and source view. */
  readonly scopeKey: string
}

/**
 * Isolated schema 2 worker detail. It composes the single-send controller, the
 * answer form and the immutable result without calling the client directly:
 * every write and every explicit read-only check goes through the hook.
 */
export function VersionedWorkerInspectionDetail({
  assignment,
  client,
  scopeKey,
}: VersionedWorkerInspectionDetailProps) {
  const headingId = useId()
  const feedbackId = `${headingId}-feedback`
  const [formClient, setFormClient] = useState({ client, revision: 0 })
  // A replacement client invalidates form-local drafts as well as the submission controller.
  if (formClient.client !== client) {
    setFormClient({ client, revision: formClient.revision + 1 })
  }
  const { phase, locked, editable, canRetryRead, send, retryRead } =
    useVersionedInspectionSubmission({ scopeKey, assignment, client })

  const confirmed = phase.kind === 'confirmed' ? phase.snapshot : null
  const status = phase.kind === 'sending' ? SENDING : phase.kind === 'checking' ? CHECKING : null
  const feedback = feedbackOf(phase)
  const showForm = editable
    || phase.kind === 'sending'
    || phase.kind === 'checking'
    || phase.kind === 'uncertain'

  return (
    <section aria-labelledby={headingId} className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 p-4">
      <h2 id={headingId} className="m-0 text-xl font-bold text-slate-950 wrap-anywhere">{assignment.title}</h2>
      <p className="m-0 text-sm text-slate-600">
        {`${AREA_LABELS[assignment.area]} · v${assignment.version} · Vence el ${assignment.dueOn}`}
      </p>
      {status === null ? null : <p role="status" className="m-0 text-sm font-medium text-blue-900">{status}</p>}
      {confirmed !== null ? (
        <p role="alert" className="m-0 rounded-lg border border-green-300 bg-green-50 p-4 font-medium text-green-950">
          {confirmed.submittedAt === null
            ? SENT_WITHOUT_TIME
            : <>Enviada el <time dateTime={confirmed.submittedAt}>{formatSubmittedAt(confirmed.submittedAt)}</time></>}
        </p>
      ) : feedback === null ? null : (
        <p id={feedbackId} role="alert" className={`m-0 rounded-lg border p-4 font-medium ${TONE_CLASSES[feedback.tone]}`}>
          {feedback.message}
        </p>
      )}
      {showForm ? (
        <VersionedInspectionForm
          key={formIdentity(scopeKey, assignment, formClient.revision)}
          questions={assignment.questions}
          onSubmit={(answers) => void send(answers)}
          disabled={locked}
        />
      ) : null}
      {confirmed !== null && confirmed.answers !== null ? (
        <VersionedInspectionResult answers={confirmed.answers} auditResult={confirmed.auditResult} />
      ) : null}
      {canRetryRead ? (
        <button
          type="button"
          onClick={() => void retryRead()}
          aria-describedby={feedbackId}
          className="min-h-12 self-start rounded-lg border border-blue-800 px-5 py-3 font-semibold text-blue-900 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2"
        >Comprobar envío</button>
      ) : null}
    </section>
  )
}
