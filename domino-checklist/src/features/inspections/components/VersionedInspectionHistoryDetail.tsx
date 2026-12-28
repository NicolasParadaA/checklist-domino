import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { Link, useLocation } from 'react-router'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type {
  VersionedInspectionHistoryAttempt,
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryDetailClient,
} from '../api/versionedInspectionHistoryClient'
import { useVersionedInspectionHistoryDetail } from '../hooks/useVersionedInspectionHistoryDetail'
import { formatSantiagoDateTime } from '../model/historyCalendar'
import { INSPECTION_HISTORY_PATH } from '../model/inspectionHistoryNavigation'
import { VersionedInspectionResult } from './VersionedInspectionResult'

const HIDDEN_MESSAGE = 'No se pudo mostrar la inspección.'
const UNAVAILABLE_MESSAGE = 'No se pudo cargar la inspección.'
const ADMIN_READ_ONLY_LABEL = 'Solo lectura · Admin'

function LegacyPositionalAnswers({ attempt }: { attempt: VersionedInspectionHistoryAttemptV1 }) {
  return (
    <ol className="m-0 grid list-none gap-4 p-0">
      {attempt.items.map((item, index) => {
        const answer = attempt.answers[index]
        const conforme = answer.result === 'conforme'
        const resultLabel = conforme ? 'Conforme' : 'No conforme'
        return (
          <li
            key={index}
            className="min-w-0 rounded-xl border border-solid border-slate-200 bg-white p-4 shadow-sm"
          >
            <span className="sr-only">{`${item}: ${resultLabel}`}</span>
            <div aria-hidden="true" className="grid gap-3">
              <p className="m-0 text-base font-semibold text-slate-900 wrap-anywhere">{item}</p>
              <p
                className={`m-0 flex min-h-11 min-w-0 items-center gap-3 rounded-lg border border-solid px-3 py-2 text-sm font-medium ${
                  conforme
                    ? 'border-green-700 bg-green-50 text-green-950'
                    : 'border-red-700 bg-red-50 text-red-950'
                }`}
              >
                <span className="grid size-4 shrink-0 place-items-center rounded-full border-2 border-current">
                  <span className="size-2 rounded-full bg-current" />
                </span>
                <span className="min-w-0 wrap-anywhere">{resultLabel}</span>
              </p>
            </div>
            {answer.observation && (
              <div className="mt-3 grid gap-1">
                <p className="m-0 text-xs font-semibold text-slate-500">Observación registrada</p>
                <p className="m-0 rounded-lg border border-solid border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 wrap-anywhere">
                  {answer.observation}
                </p>
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function AttemptSummary({ attempt }: { attempt: VersionedInspectionHistoryAttempt }) {
  const submittedAt = formatSantiagoDateTime(attempt.submittedAt)
  return (
    <header className="grid gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="m-0 text-xl font-bold text-slate-950 wrap-anywhere">{attempt.title}</h2>
        <span className="inline-flex shrink-0 items-center rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-600">
          {ADMIN_READ_ONLY_LABEL}
        </span>
      </div>
      <p className="m-0 text-sm text-slate-600">
        {`${AREA_LABELS[attempt.area]} · v${attempt.version} · Intento ${attempt.attemptNo}`}
      </p>
      <p className="m-0 text-xs text-slate-500 sm:text-sm">
        {`Autor: ${attempt.workerId} · Enviada: ${submittedAt} (Santiago)`}
      </p>
    </header>
  )
}

function SentBanner({ submittedAt }: { submittedAt: string }) {
  return (
    <p className="m-0 flex items-start gap-3 rounded-xl border border-solid border-green-300 bg-green-50 p-4 font-medium text-green-950">
      <span aria-hidden="true" className="pi pi-check-circle mt-0.5 text-green-700" />
      <span>
        Enviada el <time dateTime={submittedAt}>{formatSantiagoDateTime(submittedAt)}</time>
      </span>
    </p>
  )
}

export type VersionedInspectionHistoryDetailProps = {
  readonly client: VersionedInspectionHistoryDetailClient
  readonly attemptId: string
}

/**
 * Read-only administrative detail for one exact attempt from the dual-lane
 * history client, using the worker checklist hierarchy. Schema 1 keeps the
 * positional answer presentation; schema 2 renders the stored snapshot and
 * audit values through VersionedInspectionResult.
 */
export function VersionedInspectionHistoryDetail({
  client,
  attemptId,
}: VersionedInspectionHistoryDetailProps) {
  const location = useLocation()
  const { result, retry } = useVersionedInspectionHistoryDetail(client, attemptId)
  const attempt = result?.ok ? result.data : null
  const unavailable = result?.ok === false
    && (result.reason === 'unavailable' || result.reason === 'unsupported')

  return (
    <article className="mx-auto grid w-full min-w-0 max-w-3xl gap-4 wrap-anywhere p-4 text-slate-900">
      <p className="m-0">
        <Link to={{ pathname: INSPECTION_HISTORY_PATH, search: location.search }}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-700 no-underline hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2">
          <span aria-hidden="true" className="pi pi-arrow-left" /> Volver al historial
        </Link>
      </p>
      {!result && <p role="status" className="m-0">Cargando inspección…</p>}
      {result?.ok === false && (unavailable ? (
        <div className="grid gap-2">
          <Message severity="error" text={UNAVAILABLE_MESSAGE} />
          <Button type="button" label="Reintentar" className="justify-self-start" onClick={retry} />
        </div>
      ) : (
        <Message severity="error" text={HIDDEN_MESSAGE} />
      ))}
      {attempt && (
        <>
          <AttemptSummary attempt={attempt} />
          <SentBanner submittedAt={attempt.submittedAt} />
          {attempt.answerSchema === 1 ? (
            <LegacyPositionalAnswers attempt={attempt} />
          ) : (
            <VersionedInspectionResult
              answers={attempt.answers}
              auditResult={attempt.auditResult}
            />
          )}
        </>
      )}
    </article>
  )
}
