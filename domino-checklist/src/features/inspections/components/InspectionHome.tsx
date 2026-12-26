import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { useEffect, useState } from 'react'
import { InspectionOverview } from './InspectionOverview'
import { HistorySummary } from './InspectionSummary'
import type { InspectionHistoryClient, InspectionHistoryResult } from '../api/inspectionHistoryClient'

const UNAVAILABLE = {
  ok: false, reason: 'unavailable', message: 'No se pudo cargar el historial.',
} as const

type Read = {
  client: InspectionHistoryClient
  result: InspectionHistoryResult
}

export function InspectionHome({ client }: { client: InspectionHistoryClient }) {
  const [attempt, setAttempt] = useState(0)
  const [read, setRead] = useState<Read | null>(null)
  const result = read?.client === client ? read.result : undefined

  useEffect(() => {
    let active = true
    async function load() {
      let response: InspectionHistoryResult
      try {
        response = await client.list({})
      } catch {
        response = UNAVAILABLE
      }
      if (active) setRead({ client, result: response })
    }
    void load()
    return () => { active = false }
  }, [client, attempt])

  function retry() {
    setRead(null)
    setAttempt((value) => value + 1)
  }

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
