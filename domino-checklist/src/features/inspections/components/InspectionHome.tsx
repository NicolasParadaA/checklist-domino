import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import type { InspectionHistoryClient } from '../api/inspectionHistoryClient'
import { useInspectionHistory } from '../hooks/useInspectionHistory'
import { InspectionOverview } from './InspectionOverview'
import { HistorySummary } from './InspectionSummary'

export function InspectionHome({ client }: { client: InspectionHistoryClient }) {
  const { result, retry } = useInspectionHistory(client)

  return (
    <div className="grid min-w-0 gap-4 text-slate-900">
      {!result && <p role="status" className="m-0">Cargando resumen…</p>}
      {result?.ok && (
        <>
          <HistorySummary attempts={result.data} />
          <InspectionOverview attempts={result.data} showAllLink />
        </>
      )}
      {result?.ok === false && (result.reason === 'unauthorized'
        ? <Message severity="error" text="No tienes permiso para consultar este historial." />
        : <div className="grid gap-2">
            <Message severity="error" text="No se pudo cargar el historial." />
            <Button type="button" label="Reintentar" className="justify-self-start" onClick={retry} />
          </div>)}
    </div>
  )
}
