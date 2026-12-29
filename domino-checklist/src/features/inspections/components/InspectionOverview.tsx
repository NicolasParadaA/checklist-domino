import { useId } from 'react'
import type { InspectionHistoryAttempt } from '../api/inspectionHistoryClient'
import { historyActivity } from '../model/historyActivity'
import { RecentInspections } from './RecentInspections'

export function InspectionOverview({ attempts, showAllLink = false, search = '' }: {
  attempts: readonly InspectionHistoryAttempt[]
  showAllLink?: boolean
  search?: string
}) {
  const id = useId()
  const activity = historyActivity(attempts)
  const peak = Math.max(1, ...activity.map((day) => day.compliant + day.nonCompliant))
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
              {activity.map(({ key, compliant, nonCompliant }, index) => {
                const x = 10 + index * 48
                const passed = compliant / peak * 112
                const failed = nonCompliant / peak * 112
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
              {activity.map(({ key, label, compliant, nonCompliant }) => (
                <li key={key}>{label}: {compliant} conforme, {nonCompliant} no conforme</li>
              ))}
            </ul>
          </>
        ) : <p className="m-0 mt-4 text-sm text-slate-600">No hay respuestas para graficar.</p>}
      </figure>
      <RecentInspections attempts={attempts} showAllLink={showAllLink} search={search} />
    </div>
  )
}
