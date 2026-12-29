import { useId } from 'react'
import type { VersionedInspectionHistoryAttempt } from '../api/versionedInspectionHistoryClient'
import { versionedHistoryActivity } from '../model/versionedInspectionHistory'
import { RecentInspections } from './RecentInspections'

const SERIES = [
  { key: 'legacy', label: 'Legacy', bar: 'fill-sky-300', swatch: 'bg-sky-300' },
  { key: 'passed', label: 'Aprobadas', bar: 'fill-green-300', swatch: 'bg-green-300' },
  { key: 'failed', label: 'No aprobadas', bar: 'fill-rose-300', swatch: 'bg-rose-300' },
  { key: 'withoutVerdict', label: 'Sin veredicto', bar: 'fill-slate-300', swatch: 'bg-slate-300' },
] as const

export function VersionedInspectionOverview({ attempts, showAllLink = false, search = '' }: {
  attempts: readonly VersionedInspectionHistoryAttempt[]
  showAllLink?: boolean
  search?: string
}) {
  const id = useId()
  const activity = versionedHistoryActivity(attempts)
  const totals = activity.reduce(
    (sum, day) => ({
      legacy: sum.legacy + day.legacy,
      passed: sum.passed + day.passed,
      failed: sum.failed + day.failed,
      withoutVerdict: sum.withoutVerdict + day.withoutVerdict,
    }),
    { legacy: 0, passed: 0, failed: 0, withoutVerdict: 0 },
  )
  const peak = Math.max(1, ...activity.map(
    (day) => day.legacy + day.passed + day.failed + day.withoutVerdict,
  ))
  const panel = 'm-0 min-w-0 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6'

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-2">
      <figure aria-labelledby={`${id}-activity`} className={panel}>
        <figcaption id={`${id}-activity`} className="text-lg font-semibold">Actividad de inspecciones</figcaption>
        <p className="m-0 mt-2 text-sm text-slate-600">Inspecciones enviadas en los últimos 7 días con registros de esta consulta · Santiago</p>
        {activity.length ? (
          <>
            <svg viewBox="0 0 336 152" aria-hidden="true" className="mt-4 block w-full" fill="none">
              {[16, 44, 72, 100, 128].map((y) => (
                <line key={y} x1="0" y1={y} x2="336" y2={y} className="stroke-slate-200" />
              ))}
              {activity.map((day, index) => {
                const x = 10 + index * 48
                let bottom = 128
                return (
                  <g key={day.key}>
                    {SERIES.map((series) => {
                      const height = day[series.key] / peak * 112
                      bottom -= height
                      return (
                        <rect key={series.key} x={x} y={bottom} width="28" height={height} className={series.bar} />
                      )
                    })}
                    <text x={x + 14} y="144" textAnchor="middle" className="fill-slate-600 text-xs">
                      {`${day.key.slice(8, 10)}/${day.key.slice(5, 7)}`}
                    </text>
                  </g>
                )
              })}
            </svg>
            <p aria-hidden="true" className="m-0 mt-2 flex flex-wrap justify-center gap-4 text-xs text-slate-700">
              {SERIES.filter((series) => totals[series.key] > 0).map((series) => (
                <span key={series.key} className="inline-flex items-center gap-2">
                  <span className={`h-2 w-5 ${series.swatch}`} /> {series.label}
                </span>
              ))}
            </p>
            <ul className="sr-only">
              {activity.map(({ key, label, legacy, passed, failed, withoutVerdict }) => (
                <li key={key}>
                  {`${label}: ${legacy} legacy, ${passed} aprobadas, ${failed} no aprobadas, ${withoutVerdict} sin veredicto`}
                </li>
              ))}
            </ul>
          </>
        ) : <p className="m-0 mt-4 text-sm text-slate-600">No hay inspecciones para graficar.</p>}
      </figure>
      <RecentInspections attempts={attempts} showAllLink={showAllLink} search={search} />
    </div>
  )
}
