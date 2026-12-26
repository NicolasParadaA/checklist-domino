import type { InspectionHistoryAttempt } from '../api/inspectionHistoryClient'
import { historyMetrics } from '../model/historyMetrics'

const percent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 1 })

export function HistorySummary({ attempts }: { attempts: readonly InspectionHistoryAttempt[] }) {
  const metrics = historyMetrics(attempts)
  const rates = [
    { label: 'Conformidad de respuestas', compact: metrics.complianceRate === null, value: metrics.complianceRate === null ? 'Sin respuestas evaluadas' : percent.format(metrics.complianceRate), icon: 'pi-check-circle', surface: 'bg-green-50', accent: 'text-green-800' },
    { label: 'Intentos', value: metrics.attempts, icon: 'pi-clipboard', surface: 'bg-blue-50', accent: 'text-blue-800' },
    { label: 'Respuestas no conformes', value: metrics.nonCompliant, icon: 'pi-exclamation-triangle', surface: 'bg-amber-50', accent: 'text-amber-800' },
    { label: 'Respuestas conformes', value: metrics.compliant, icon: 'pi-check-square', surface: 'bg-violet-50', accent: 'text-violet-800' },
  ]
  return (
    <section aria-label="Resumen del historial" className="space-y-3">
      <dl className="m-0 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {rates.map(({ label, value, icon, surface, accent, compact }) => (
          <div key={label} className={`flex min-w-0 flex-col gap-3 rounded-xl p-4 ${surface}`}>
            <dt className="flex items-start gap-3 text-sm font-semibold text-slate-900">
              <span aria-hidden="true" className={`pi ${icon} text-xl ${accent}`} />{label}
            </dt>
            <dd className={`m-0 font-bold text-slate-950 tabular-nums ${compact ? 'text-base' : 'text-3xl'}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 text-sm text-slate-600">Calculado sobre los resultados mostrados, no sobre el total de asignaciones.</p>
    </section>
  )
}
