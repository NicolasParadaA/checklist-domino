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

function LegacyPositionalAnswers({ attempt }: { attempt: VersionedInspectionHistoryAttemptV1 }) {
  return (
    <ol className="m-0 grid list-none gap-2 p-0">
      {attempt.items.map((item, index) => {
        const answer = attempt.answers[index]
        return (
          <li key={index} className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className={answer.result === 'conforme'
              ? 'm-0 font-medium text-green-800'
              : 'm-0 font-medium text-red-800'}>
              {item}: {answer.result === 'conforme' ? 'Conforme' : 'No conforme'}
            </p>
            {answer.observation && (
              <p className="m-0 mt-1">Observación: {answer.observation}</p>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function AttemptMetadata({ attempt }: { attempt: VersionedInspectionHistoryAttempt }) {
  return (
    <>
      <h2 className="m-0 text-xl font-bold text-slate-950 wrap-anywhere">{attempt.title}</h2>
      <p className="m-0 text-sm text-slate-700">Área: {AREA_LABELS[attempt.area]}</p>
      <p className="m-0 text-sm text-slate-700">Intento: {attempt.attemptNo}</p>
      <p className="m-0 text-sm text-slate-700">Versión de la plantilla: v{attempt.version}</p>
      <p className="m-0 text-sm text-slate-700">Autor: {attempt.workerId}</p>
      <p className="m-0 text-sm text-slate-700">
        Enviada: {formatSantiagoDateTime(attempt.submittedAt)} (Santiago)
      </p>
    </>
  )
}

export type VersionedInspectionHistoryDetailProps = {
  readonly client: VersionedInspectionHistoryDetailClient
  readonly attemptId: string
}

/**
 * Read-only administrative detail for one exact attempt from the dual-lane
 * history client. Schema 1 keeps the positional answer presentation; schema 2
 * renders the stored snapshot and audit values through VersionedInspectionResult.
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
    <article className="grid min-w-0 gap-4 wrap-anywhere rounded-2xl border border-solid border-slate-200 bg-white p-4 text-slate-900 shadow-sm sm:p-6">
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
          <AttemptMetadata attempt={attempt} />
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
