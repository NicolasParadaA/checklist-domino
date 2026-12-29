import { useId } from 'react'
import { Link } from 'react-router'
import type { VersionedAuditResult } from '../api/versionedInspectionSnapshot'
import { formatSantiagoDateTime } from '../model/historyCalendar'
import { inspectionAttemptPath } from '../model/inspectionHistoryNavigation'
import { storedAuditSummary } from '../model/versionedInspectionHistory'

export type RecentInspectionItem = {
  readonly attemptId: string
  readonly title: string
  readonly attemptNo: number
  readonly submittedAt: string
  readonly answerSchema?: 1 | 2
  readonly auditResult?: VersionedAuditResult | null
}

type VerdictPresentation = {
  readonly label: string
  readonly color: string
  readonly icon: string | null
}

function recentVerdict(entry: RecentInspectionItem): VerdictPresentation | null {
  if (entry.answerSchema !== 2) return null
  const audit = storedAuditSummary(entry.auditResult ?? null)
  if (audit.kind === 'disabled' || audit.verdict === null) {
    return { label: 'Sin veredicto', color: 'text-slate-600', icon: null }
  }
  return audit.verdict === 'passed'
    ? { label: 'Aprobado', color: 'text-green-700', icon: 'pi-check-circle' }
    : { label: 'No aprobado', color: 'text-red-700', icon: 'pi-times-circle' }
}

export function RecentInspections({ attempts, showAllLink = false, search = '' }: {
  attempts: readonly RecentInspectionItem[]
  showAllLink?: boolean
  search?: string
}) {
  const id = useId()
  const latest = attempts.slice(0, 4)
  const panel = 'm-0 min-w-0 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6'

  return (
    <div className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-recent`} className="m-0 text-lg font-semibold">Últimas inspecciones</h3>
        {showAllLink ? (
          <Link to="/inspecciones" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-700 no-underline hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2">
            Ver todas <span aria-hidden="true" className="pi pi-arrow-right" />
          </Link>
        ) : null}
      </div>
      <section aria-labelledby={`${id}-recent`}>
        <p className="m-0 mt-2 text-sm text-slate-600">Resultados de esta consulta</p>
        {latest.length ? (
          <ul className="m-0 mt-3 list-none divide-y divide-slate-100 p-0">
            {latest.map((entry) => {
              const verdict = recentVerdict(entry)
              return (
                <li key={entry.attemptId}>
                  <Link to={{ pathname: inspectionAttemptPath(entry.attemptId), search }}
                    className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg px-2 py-3 text-slate-900 no-underline hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700">
                    <span className="pi pi-file rounded-xl bg-slate-100 p-2 text-slate-600" aria-hidden="true" />
                    <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                      <strong className="text-sm">{entry.title} · intento {entry.attemptNo}</strong>
                      <time dateTime={entry.submittedAt} className="text-xs text-slate-600">{formatSantiagoDateTime(entry.submittedAt)}</time>
                      {verdict ? (
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${verdict.color}`}>
                          {verdict.icon ? <span aria-hidden="true" className={`pi ${verdict.icon}`} /> : null}
                          {verdict.label}
                        </span>
                      ) : null}
                    </span>
                    <span className="pi pi-arrow-right text-blue-700" aria-hidden="true" />
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : <p className="m-0 mt-4 text-sm text-slate-600">No hay inspecciones recientes para mostrar.</p>}
      </section>
    </div>
  )
}
