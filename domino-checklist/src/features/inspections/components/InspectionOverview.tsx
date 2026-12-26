import { useId } from 'react'
import { Link } from 'react-router'
import { formatSantiagoDateTime } from '../model/historyCalendar'
import type { InspectionHistoryAttempt } from '../api/inspectionHistoryClient'
import { inspectionAttemptAnchor } from '../model/inspectionHistoryNavigation'

const chartDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit',
})
const labelDay = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', day: 'numeric', month: 'long',
})

function getActivity(attempts: readonly InspectionHistoryAttempt[]) {
  const counts = new Map<string, { label: string; compliant: number; nonCompliant: number }>()
  for (const attempt of attempts) {
    if (!attempt.answers.length) continue
    const date = new Date(attempt.submittedAt)
    const key = chartDay.format(date)
    const day = counts.get(key) ?? { label: labelDay.format(date), compliant: 0, nonCompliant: 0 }
    for (const answer of attempt.answers) {
      if (answer.result === 'conforme') day.compliant++
      else day.nonCompliant++
    }
    counts.set(key, day)
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-7)
}

export function InspectionOverview({ attempts, showAllLink = false }: {
  attempts: readonly InspectionHistoryAttempt[]
  showAllLink?: boolean
}) {
  const id = useId()
  const activity = getActivity(attempts)
  const peak = Math.max(1, ...activity.map(([, day]) => day.compliant + day.nonCompliant))
  const latest = attempts.slice(0, 4)
  const panel = 'm-0 min-w-0 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6'

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-2">
      <figure aria-labelledby={`${id}-activity`} className={panel}>
        <figcaption id={`${id}-activity`} className="text-lg font-semibold">Actividad de inspecciones</figcaption>
        <p className="m-0 mt-2 text-sm text-slate-600">Respuestas en los últimos 7 días con registros de esta consulta · Santiago</p>
        {activity.length ? (
          <>
            <svg viewBox="0 0 336 152" aria-hidden="true" className="mt-4 block w-full" fill="none">
              {[16, 44, 72, 100, 128].map((y) => (
                <line key={y} x1="0" y1={y} x2="336" y2={y} className="stroke-slate-200" />
              ))}
              {activity.map(([key, day], index) => {
                const x = 10 + index * 48
                const passed = day.compliant / peak * 112
                const failed = day.nonCompliant / peak * 112
                return (
                  <g key={key}>
                    <rect x={x} y={128 - passed} width="28" height={passed} className="fill-sky-300" />
                    <rect x={x} y={128 - passed - failed} width="28" height={failed} className="fill-rose-300" />
                    <text x={x + 14} y="144" textAnchor="middle" className="fill-slate-600 text-xs">
                      {`${key.slice(8, 10)}/${key.slice(5, 7)}`}
                    </text>
                  </g>
                )
              })}
            </svg>
            <p aria-hidden="true" className="m-0 mt-2 flex flex-wrap justify-center gap-4 text-xs text-slate-700">
              <span className="inline-flex items-center gap-2"><span className="h-2 w-5 bg-sky-300" /> Conformes</span>
              <span className="inline-flex items-center gap-2"><span className="h-2 w-5 bg-rose-300" /> No conformes</span>
            </p>
            <ul className="sr-only">
              {activity.map(([key, { label, compliant, nonCompliant }]) => (
                <li key={key}>{label}: {compliant} conforme, {nonCompliant} no conforme</li>
              ))}
            </ul>
          </>
        ) : <p className="m-0 mt-4 text-sm text-slate-600">No hay respuestas para graficar.</p>}
      </figure>
      <section aria-labelledby={`${id}-recent`} className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${id}-recent`} className="m-0 text-lg font-semibold">Últimas inspecciones</h3>
          {showAllLink ? (
            <Link to="/inspecciones" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-700 no-underline hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2">
              Ver todas <span aria-hidden="true" className="pi pi-arrow-right" />
            </Link>
          ) : null}
        </div>
        <p className="m-0 mt-2 text-sm text-slate-600">Resultados de esta consulta</p>
        {latest.length ? (
          <ul className="m-0 mt-3 list-none divide-y divide-solid divide-slate-100 p-0">
            {latest.map((entry) => (
              <li key={entry.attemptId}>
                <Link to={{ pathname: '/inspecciones', hash: `#${inspectionAttemptAnchor(entry.attemptId)}` }}
                  className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg px-2 py-3 text-slate-900 no-underline hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700">
                  <span className="pi pi-file rounded-xl bg-slate-100 p-2 text-slate-600" aria-hidden="true" />
                  <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                    <strong className="text-sm">{entry.title} · intento {entry.attemptNo}</strong>
                    <time dateTime={entry.submittedAt} className="text-xs text-slate-600">{formatSantiagoDateTime(entry.submittedAt)}</time>
                  </span>
                  <span className="pi pi-arrow-right text-blue-700" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 mt-4 text-sm text-slate-600">No hay inspecciones recientes para mostrar.</p>}
      </section>
    </div>
  )
}
