import type { InspectionHistoryAttempt } from '../api/inspectionHistoryClient'

const percent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 1 })

export function HistorySummary({ attempts }: { attempts: readonly InspectionHistoryAttempt[] }) {
  let compliant = 0
  let nonCompliant = 0
  for (const { answers } of attempts) {
    for (const answer of answers) {
      if (answer.result === 'conforme') compliant++
      if (answer.result === 'no_conforme') nonCompliant++
    }
  }
  const evaluated = compliant + nonCompliant
  const metrics = [
    { label: 'Conformidad de respuestas', value: evaluated ? percent.format(compliant / evaluated) : 'Sin respuestas evaluadas', icon: 'pi-check-circle', surface: 'bg-green-50', accent: 'text-green-800' },
    { label: 'Intentos', value: attempts.length, icon: 'pi-clipboard', surface: 'bg-blue-50', accent: 'text-blue-800' },
    { label: 'Respuestas no conformes', value: nonCompliant, icon: 'pi-exclamation-triangle', surface: 'bg-amber-50', accent: 'text-amber-800' },
    { label: 'Respuestas conformes', value: compliant, icon: 'pi-check-square', surface: 'bg-violet-50', accent: 'text-violet-800' },
  ]
  return (
    <section aria-label="Resumen del historial" className="space-y-3">
      <dl className="m-0 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, icon, surface, accent }) => (
          <div key={label} className={`flex min-w-0 flex-col gap-3 rounded-xl p-4 ${surface}`}>
            <dt className="flex items-start gap-3 text-sm font-semibold text-slate-900">
              <span aria-hidden="true" className={`pi ${icon} text-xl ${accent}`} />{label}
            </dt>
            <dd className={`m-0 font-bold text-slate-950 tabular-nums ${typeof value === 'string' && !evaluated ? 'text-base' : 'text-3xl'}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 text-sm text-slate-600">Calculado sobre los resultados mostrados, no sobre el total de asignaciones.</p>
    </section>
  )
}
