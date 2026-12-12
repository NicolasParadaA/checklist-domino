import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { useEffect, useRef, useState } from 'react'
import { AREA_LABELS } from '../assignments/assignmentsClient'
import { InspectionForm } from './InspectionForm'
import type {
  InspectionAnswer,
  InspectionsResult,
  OpenedInspection,
  SubmitInspectionInput,
  SubmittedInspection,
} from './inspectionsClient'

const NOT_SENT = 'Aún no se ha enviado.'
const SENT_WITHOUT_TIME = 'Enviada.'
const SENDING = 'Enviando inspección…'
const CHECKING = 'Comprobando si el envío quedó registrado…'
const UNCONFIRMED = 'No sabemos si el envío quedó registrado. Comprueba el envío antes de continuar: no se reenviará solo.'
const INVALID = 'El servidor rechazó el envío. Corrige las respuestas y vuelve a intentar.'
const STALE = 'Esta asignación ya no está disponible. Vuelve a la bandeja para actualizarla.'
const UNAUTHORIZED = 'No tienes permiso para enviar esta inspección. Verifica tu cuenta o pide ayuda a tu administrador.'

/**
 * The adapter seams the detail uses: `submit` is the adapter's own one-POST
 * contract, `readAttempt` is a read of the same assignment.
 */
export type InspectionSubmission = {
  readonly submit: (input: SubmitInspectionInput) => Promise<InspectionsResult<SubmittedInspection>>
  readonly readAttempt: (assignmentId: string) => Promise<InspectionsResult<OpenedInspection>>
}

type Attempt = { readonly attemptId: string; readonly submittedAt: string | null }

type Phase =
  | { readonly kind: 'editing' }
  | { readonly kind: 'sending' }
  | { readonly kind: 'checking' }
  | ({ readonly kind: 'confirmed' } & Attempt)
  | { readonly kind: 'uncertain' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'stale' }
  | { readonly kind: 'unauthorized' }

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

/** An already sent assignment opens confirmed; anything else starts editable. */
function initialPhase(inspection: OpenedInspection): Phase {
  if (inspection.attemptId === null || inspection.submittedAt === null) return { kind: 'editing' }
  return { kind: 'confirmed', attemptId: inspection.attemptId, submittedAt: inspection.submittedAt }
}

/** The single feedback slot, so two messages never describe the same state. */
function feedbackOf(phase: Phase): { readonly severity: 'info' | 'warning' | 'error'; readonly message: string } | null {
  switch (phase.kind) {
    case 'editing':
      return { severity: 'info', message: NOT_SENT }
    case 'uncertain':
      return { severity: 'warning', message: UNCONFIRMED }
    case 'invalid':
      return { severity: 'error', message: INVALID }
    case 'stale':
      return { severity: 'error', message: STALE }
    case 'unauthorized':
      return { severity: 'error', message: UNAUTHORIZED }
    default:
      // Sending, checking and a confirmed send speak through their own slot.
      return null
  }
}

/** Only this assignment's own stored attempt may confirm, and only with its real time. */
function storedAttempt(opened: OpenedInspection, assignmentId: string, expectedAttemptId?: string): Attempt | null {
  if (opened.id !== assignmentId) return null
  if (opened.attemptId === null || opened.submittedAt === null) return null
  if (expectedAttemptId !== undefined && opened.attemptId !== expectedAttemptId) return null
  return { attemptId: opened.attemptId, submittedAt: opened.submittedAt }
}

/**
 * One assignment's detail: its frozen items, the first attempt's answers and the
 * confirmation of that send. Without `submission` it stays read-only.
 */
export function InspectionDetail({
  inspection,
  submission,
  onConfirmed,
}: {
  inspection: OpenedInspection
  /** Optional: without it the detail never sends. */
  submission?: InspectionSubmission
  /** Called once, when a send is really confirmed, so a caller may refresh. */
  onConfirmed?: (confirmed: OpenedInspection) => void
}) {
  const { id, items } = inspection
  const [phase, setPhase] = useState<Phase>(() => initialPhase(inspection))
  const [shownId, setShownId] = useState(id)
  /** Bumped whenever this detail is replaced or unmounted: older results are stale. */
  const session = useRef(0)
  /** The send currently in flight; the guard is synchronous, so one click is one POST. */
  const pending = useRef<number | null>(null)
  const notified = useRef(phase.kind === 'confirmed')

  // A different assignment is another detail: no state of the old one survives.
  if (shownId !== id) {
    setShownId(id)
    setPhase(initialPhase(inspection))
  }

  useEffect(() => () => {
    // Unmounting or switching assignment abandons every pending write and read.
    session.current += 1
    pending.current = null
    notified.current = false
  }, [id])

  function confirm(attempt: Attempt) {
    setPhase({ kind: 'confirmed', ...attempt })
    if (notified.current) return
    notified.current = true
    onConfirmed?.({ ...inspection, ...attempt })
  }

  async function readBack(client: InspectionSubmission, token: number, fallback: Phase, expectedAttemptId?: string) {
    const assignmentId = id
    // Only a read of the same assignment may settle a doubt about the send.
    setPhase((current) => (current.kind === 'confirmed' ? current : { kind: 'checking' }))
    const read = await client.readAttempt(assignmentId)
    if (session.current !== token) return
    pending.current = null
    const stored = read.ok ? storedAttempt(read.data, assignmentId, expectedAttemptId) : null
    if (stored) {
      confirm(stored)
      return
    }
    // Nothing stored: a confirmed send is never downgraded and no time invented.
    setPhase(fallback)
  }

  async function send(answers: readonly InspectionAnswer[]) {
    const client = submission
    if (!client || pending.current !== null) return
    const assignmentId = id
    const token = ++session.current
    pending.current = token
    setPhase({ kind: 'sending' })

    const sent = await client.submit({ assignmentId, answers })
    if (session.current !== token) return

    if (sent.ok) {
      // A valid attempt id confirms the send; the stored time only comes from a read.
      const sentId = sent.data.id
      confirm({ attemptId: sentId, submittedAt: null })
      // The callback may have closed or replaced this detail already: then nothing more
      // is read for a view that no longer exists.
      if (session.current !== token) return
      await readBack(client, token, { kind: 'confirmed', attemptId: sentId, submittedAt: null }, sentId)
      return
    }

    if (sent.reason === 'already-submitted' || sent.reason === 'unconfirmed') {
      // The write may already be stored and a lost response is not a failure:
      // one read settles it, never a blind second POST.
      await readBack(client, token, { kind: 'uncertain' })
      return
    }

    // A definite rejection is never retried by itself.
    pending.current = null
    if (sent.reason === 'invalid') setPhase({ kind: 'invalid' })
    else if (sent.reason === 'stale') setPhase({ kind: 'stale' })
    else setPhase({ kind: 'unauthorized' })
  }

  async function checkAgain() {
    const client = submission
    if (!client || pending.current !== null) return
    const token = ++session.current
    pending.current = token
    await readBack(client, token, { kind: 'uncertain' })
  }

  // Without a submission the detail is a pure view of its props: a fresh read of the
  // same assignment replaces the status instead of keeping the first one.
  const shown = submission === undefined ? initialPhase(inspection) : phase
  const feedback = feedbackOf(shown)
  const status = shown.kind === 'sending' ? SENDING : shown.kind === 'checking' ? CHECKING : null
  // A confirmed attempt is never editable again; an answered draft survives a rejection.
  const locked = submission === undefined || (shown.kind !== 'editing' && shown.kind !== 'invalid')

  return (
    <section className="inspection-detail" aria-labelledby="inspection-detail-heading">
      <h2 id="inspection-detail-heading">{inspection.title}</h2>
      <p className="inspection-detail__meta">
        {`${AREA_LABELS[inspection.area]} · v${inspection.version} · Vence el ${inspection.dueOn}`}
      </p>
      {status === null ? null : <p role="status">{status}</p>}
      {shown.kind === 'confirmed' ? (
        <Message
          severity="success"
          aria-live="assertive"
          text={shown.submittedAt === null
            ? SENT_WITHOUT_TIME
            : <>Enviada el <time dateTime={shown.submittedAt}>{formatSubmittedAt(shown.submittedAt)}</time></>}
        />
      ) : feedback === null ? null : (
        <Message
          severity={feedback.severity === 'warning' ? 'warn' : feedback.severity}
          aria-live="assertive"
          text={feedback.message}
        />
      )}
      {submission !== undefined && shown.kind !== 'confirmed' ? (
        <InspectionForm key={id} items={items} onSubmit={send} disabled={locked} />
      ) : (
        <ol className="inspection-detail__items">
          {items.map((item, index) => (
            <li key={`item:${index}`}>{item}</li>
          ))}
        </ol>
      )}
      {shown.kind === 'uncertain' ? (
        <Button type="button" outlined label="Comprobar envío" onClick={checkAgain} />
      ) : null}
    </section>
  )
}
