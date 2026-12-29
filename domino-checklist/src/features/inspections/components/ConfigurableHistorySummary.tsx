import type { VersionedInspectionHistoryAttempt } from '../api/versionedInspectionHistoryClient'
import { configurableHistoryMetrics } from '../model/versionedInspectionHistory'
import { SummaryMetricGrid } from './InspectionSummary'

const CONFIGURABLE_SCOPE_NOTE =
  'Las inspecciones legacy (esquema 1) no se incluyen; los veredictos provienen de la auditoría guardada.'

export function ConfigurableHistorySummary({
  attempts,
}: {
  attempts: readonly VersionedInspectionHistoryAttempt[]
}) {
  const metrics = configurableHistoryMetrics(attempts)
  return (
    <SummaryMetricGrid
      ariaLabel="Resumen de inspecciones configurables"
      note={CONFIGURABLE_SCOPE_NOTE}
      metrics={[
        { label: 'Inspecciones configurables', value: metrics.attempts, icon: 'pi-clipboard', surface: 'bg-blue-50', accent: 'text-blue-800' },
        { label: 'Aprobadas', value: metrics.passed, icon: 'pi-check-circle', surface: 'bg-green-50', accent: 'text-green-800' },
        { label: 'No aprobadas', value: metrics.failed, icon: 'pi-times-circle', surface: 'bg-red-50', accent: 'text-red-800' },
        { label: 'Sin veredicto', value: metrics.withoutVerdict, icon: 'pi-question-circle', surface: 'bg-slate-50', accent: 'text-slate-700' },
      ]}
    />
  )
}
