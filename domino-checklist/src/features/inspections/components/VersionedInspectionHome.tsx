import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import type { VersionedInspectionHistoryClient } from '../api/versionedInspectionHistoryClient'
import { useVersionedInspectionHistory } from '../hooks/useVersionedInspectionHistory'
import {
  historyLaneComposition,
  legacyHistoryAttempts,
} from '../model/versionedInspectionHistory'
import { ConfigurableHistorySummary } from './ConfigurableHistorySummary'
import { InspectionOverview } from './InspectionOverview'
import { HistorySummary, MIXED_LEGACY_SCOPE_NOTE } from './InspectionSummary'
import { VersionedInspectionOverview } from './VersionedInspectionOverview'

export function VersionedInspectionHome({ client }: { client: VersionedInspectionHistoryClient }) {
  const { result, retry } = useVersionedInspectionHistory(client)
  const attempts = result?.ok ? result.data : []
  const composition = historyLaneComposition(attempts)
  const legacyAttempts = legacyHistoryAttempts(attempts)

  return (
    <div className="grid min-w-0 gap-4 text-slate-900">
      {!result && <p role="status" className="m-0">Cargando resumen…</p>}
      {result?.ok && (!composition.hasConfigurable ? (
        <>
          <HistorySummary attempts={legacyAttempts} />
          <InspectionOverview attempts={legacyAttempts} showAllLink />
        </>
      ) : (
        <>
          {composition.hasLegacy && (
            <HistorySummary attempts={legacyAttempts} note={MIXED_LEGACY_SCOPE_NOTE} />
          )}
          <ConfigurableHistorySummary attempts={attempts} />
          <VersionedInspectionOverview attempts={attempts} showAllLink />
        </>
      ))}
      {result?.ok === false && (result.reason === 'unauthorized'
        ? <Message severity="error" text="No tienes permiso para consultar este historial." />
        : <div className="grid gap-2">
            <Message severity="error" text="No se pudo cargar el historial." />
            <Button type="button" label="Reintentar" className="justify-self-start" onClick={retry} />
          </div>)}
    </div>
  )
}
