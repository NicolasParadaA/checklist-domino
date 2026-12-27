import { Link } from 'react-router'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { InspectionHistoryAttempt } from '../api/inspectionHistoryClient'
import { formatSantiagoDateTime } from '../model/historyCalendar'
import { inspectionAttemptPath } from '../model/inspectionHistoryNavigation'

export function InspectionHistoryAttemptCard({ attempt, search = '' }: {
  attempt: InspectionHistoryAttempt
  search?: string
}) {
  return (
    <article className="rounded-2xl border border-solid border-slate-200 bg-white shadow-sm">
      <Link to={{ pathname: inspectionAttemptPath(attempt.attemptId), search }}
        className="grid min-w-0 gap-2 rounded-2xl p-4 text-slate-900 no-underline wrap-anywhere hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 sm:p-6">
        <h3 className="m-0 text-lg font-semibold">
          {attempt.title} · {AREA_LABELS[attempt.area]} · intento {attempt.attemptNo}
        </h3>
        <p className="m-0 text-sm text-slate-700">Versión de la plantilla: v{attempt.version}</p>
        <p className="m-0 text-sm text-slate-700">Autor: {attempt.workerId}</p>
        <p className="m-0 text-sm text-slate-700">
          Enviada: {formatSantiagoDateTime(attempt.submittedAt)} (Santiago)
        </p>
      </Link>
    </article>
  )
}
