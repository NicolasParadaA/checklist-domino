import { useLayoutEffect, useRef, useState } from 'react'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import { InspectionForm } from './InspectionForm'
import type {
  InspectionAnswer,
  InspectionsResult,
  OpenedInspection,
  SubmitInspectionInput,
  SubmittedInspection,
} from '../api/inspectionsClient'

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
  const { id, items } = inspection
  const fromRead = initialPhase(inspection)
  const hasStoredAttempt = fromRead.kind === 'confirmed'
  const [phase, setPhase] = useState<Phase>(() => fromRead)
  const [shownId, setShownId] = useState(id)
  /** Bumped whenever a different snapshot takes over or the detail unmounts. */
  const session = useRef(0)
  /** The send currently in flight; the guard is synchronous, so one click is one POST. */
  const pending = useRef<number | null>(null)
  const notified = useRef(phase.kind === 'confirmed')

  // A different assignment is another detail: no state of the old one survives.
  if (shownId !== id) {
    setShownId(id)
    setPhase(fromRead)
  } else if (fromRead.kind === 'confirmed' && (
    phase.kind !== 'confirmed' || phase.attemptId !== fromRead.attemptId || phase.submittedAt !== fromRead.submittedAt
  )) {
    setPhase(fromRead)
  }

  useLayoutEffect(() => () => {
    // A new assignment, stored-attempt snapshot or unmount abandons pending UI work.
    session.current += 1
    pending.current = null
    notified.current = false
  }, [id, hasStoredAttempt])

  function confirm(attempt: Attempt) {
    setPhase({ kind: 'confirmed', ...attempt })
    if (notified.current) return
    notified.current = true
    onConfirmed?.({ ...inspection, ...attempt })
  }

  async function readBack(client: Pick<InspectionSubmission, 'readAttempt'>, token: number, fallback: Phase, expectedAttemptId?: string) {
    const assignmentId = id
    // Only a read of the same assignment may settle a doubt about the send.
    setPhase((current) => (current.kind === 'confirmed' ? current : { kind: 'checking' }))
    let read: InspectionsResult<OpenedInspection> | undefined
    try {
      read = await client.readAttempt(assignmentId)
    } catch {
      // A rejected read settles nothing, just like an unconfirmed read result.
    }
    if (session.current !== token) return
    pending.current = null
    const stored = read?.ok ? storedAttempt(read.data, assignmentId, expectedAttemptId) : null
    if (stored) {
      confirm(stored)
      return
    }
    // Nothing stored: a confirmed send is never downgraded and no time invented.
    setPhase(fallback)
  }

  async function send(answers: readonly InspectionAnswer[]) {
    const client = submission
    if (!client || recovering || hasStoredAttempt || pending.current !== null) return
    const assignmentId = id
    const token = ++session.current
    pending.current = token
    setPhase({ kind: 'sending' })

    let sent: InspectionsResult<SubmittedInspection>
    try {
      sent = await client.submit({ assignmentId, answers })
    } catch {
      if (session.current !== token) return
      // A rejected promise does not prove that the POST was not stored.
      await readBack(client, token, { kind: 'uncertain' })
      return
    }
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
    const client = submission ?? verification
    if (!client || hasStoredAttempt || pending.current !== null) return
    const token = ++session.current
    pending.current = token
    const fallback: Phase = phase.kind === 'editing' ? { kind: 'editing' } : { kind: 'uncertain' }
    await readBack(client, token, fallback)
  }

  // Plain read-only reflects props; a recovering detail can verify without a form.
  // A stored attempt always takes precedence over an unfinished check.
  const canCheck = submission !== undefined || (recovering && verification !== undefined)
  const activePhase: Phase = recovering && phase.kind === 'editing' ? { kind: 'uncertain' } : phase
  const shown = !canCheck || hasStoredAttempt ? fromRead : activePhase
  const feedback = feedbackOf(shown)
  const status = shown.kind === 'sending' ? SENDING : shown.kind === 'checking' ? CHECKING : null
  // A confirmed attempt is never editable again; an answered draft survives a rejection.
  const locked = submission === undefined || (shown.kind !== 'editing' && shown.kind !== 'invalid')

  return (
    <section aria-labelledby="inspection-detail-heading" className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 p-4">
      <h2 id="inspection-detail-heading" className="m-0 text-xl font-bold text-slate-950 wrap-anywhere">{inspection.title}</h2>
      <p className="text-sm text-slate-600">
        {`${AREA_LABELS[inspection.area]} · v${inspection.version} · Vence el ${inspection.dueOn}`}
      </p>
      {status === null ? null : <p role="status" className="text-sm font-medium text-blue-900">{status}</p>}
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
        }`}>{feedback.message}</p>
      )}
      {submission !== undefined && shown.kind !== 'confirmed' ? (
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
