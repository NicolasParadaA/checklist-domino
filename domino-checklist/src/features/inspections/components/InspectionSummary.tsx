import type { InspectionHistoryAttempt } from '../api/inspectionHistoryClient'
import { historyMetrics } from '../model/historyMetrics'

const percent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 1 })

export const LEGACY_HISTORY_NOTE =
  'Calculado sobre los resultados mostrados, no sobre el total de asignaciones.'
export const MIXED_LEGACY_SCOPE_NOTE =
  'Solo inspecciones legacy (esquema 1): las métricas de conformidad y la actividad de resumen se calculan con las inspecciones legacy mostradas; las inspecciones configurables (esquema 2) no se incluyen.'

export type SummaryMetric = {
  readonly label: string
  readonly value: string | number
  readonly icon: string
  readonly surface: string
  readonly accent: string
  readonly compact?: boolean
}

export function SummaryMetricGrid({ ariaLabel, metrics, note }: {
  ariaLabel: string
  metrics: readonly SummaryMetric[]
  note: string
}) {
  return (
    <section aria-label={ariaLabel} className="space-y-3">
      <dl className="m-0 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, icon, surface, accent, compact }) => (
          <div key={label} className={`flex min-w-0 flex-col gap-3 rounded-xl p-4 ${surface}`}>
            <dt className="flex items-start gap-3 text-sm font-semibold text-slate-900">
              <span aria-hidden="true" className={`pi ${icon} text-xl ${accent}`} />{label}
            </dt>
            <dd className={`m-0 font-bold text-slate-950 tabular-nums ${compact ? 'text-base' : 'text-3xl'}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 text-sm text-slate-600">{note}</p>
    </section>
  )
}

export function HistorySummary({ attempts, note = LEGACY_HISTORY_NOTE }: {
  attempts: readonly InspectionHistoryAttempt[]
  note?: string
}) {
  const metrics = historyMetrics(attempts)
  return (
    <SummaryMetricGrid
      ariaLabel="Resumen del historial"
      note={note}
      metrics={[
        { label: 'Conformidad de respuestas', compact: metrics.complianceRate === null, value: metrics.complianceRate === null ? 'Sin respuestas evaluadas' : percent.format(metrics.complianceRate), icon: 'pi-check-circle', surface: 'bg-green-50', accent: 'text-green-800' },
        { label: 'Intentos', value: metrics.attempts, icon: 'pi-clipboard', surface: 'bg-blue-50', accent: 'text-blue-800' },
        { label: 'Respuestas no conformes', value: metrics.nonCompliant, icon: 'pi-exclamation-triangle', surface: 'bg-amber-50', accent: 'text-amber-800' },
        { label: 'Respuestas conformes', value: metrics.compliant, icon: 'pi-check-square', surface: 'bg-violet-50', accent: 'text-violet-800' },
      ]}
    />
  )
}
