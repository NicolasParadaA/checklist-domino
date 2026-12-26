import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { InspectionHistoryAttempt } from '../api/inspectionHistoryClient'
import { formatSantiagoDateTime } from '../model/historyCalendar'
import { inspectionAttemptAnchor } from '../model/inspectionHistoryNavigation'

export function InspectionHistoryAttemptCard({ attempt }: { attempt: InspectionHistoryAttempt }) {
  return (
    <article id={inspectionAttemptAnchor(attempt.attemptId)} tabIndex={-1}
      className="grid min-w-0 gap-2 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm wrap-anywhere sm:p-6">
      <h3 className="m-0 text-lg font-semibold">
        {attempt.title} · {AREA_LABELS[attempt.area]} · intento {attempt.attemptNo}
      </h3>
      <p className="m-0 text-sm text-slate-700">Versión de la plantilla: v{attempt.version}</p>
      <p className="m-0 text-sm text-slate-700">Autor: {attempt.workerId}</p>
      <p className="m-0 text-sm text-slate-700">Enviada: {formatSantiagoDateTime(attempt.submittedAt)} (Santiago)</p>
      {attempt.answers.map((answer, index) => (
        <div key={index} className="rounded-lg bg-slate-50 p-2 text-sm">
          <p className={answer.result === 'conforme' ? 'm-0 font-medium text-green-800' : 'm-0 font-medium text-red-800'}>
            {attempt.items[index]}: {answer.result === 'conforme' ? 'Conforme' : 'No conforme'}
          </p>
          {answer.observation && <p className="m-0 mt-1">Observación: {answer.observation}</p>}
        </div>
      ))}
    </article>
  )
}
