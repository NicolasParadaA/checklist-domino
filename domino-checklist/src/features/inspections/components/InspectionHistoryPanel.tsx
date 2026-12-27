import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { useCallback, useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { TEMPLATE_AREAS } from '../../../shared/kernel/workAreas'
import type { InspectionHistoryClient, InspectionHistoryFilter } from '../api/inspectionHistoryClient'
import { useInspectionHistory } from '../hooks/useInspectionHistory'
import { historyDateBounds } from '../model/historyCalendar'
import {
  inspectionAttemptPath, legacyInspectionAttemptId,
} from '../model/inspectionHistoryNavigation'
import { InspectionHistoryAttemptCard } from './InspectionHistoryAttemptCard'
import {
  InspectionHistoryFilters, type InspectionHistoryDraft,
} from './InspectionHistoryFilters'
import { InspectionOverview } from './InspectionOverview'
import { HistorySummary } from './InspectionSummary'

const EMPTY: InspectionHistoryDraft = { area: '', workerId: '', from: '', to: '' }

export function InspectionHistoryPanel({ client }: { client: InspectionHistoryClient }) {
  const location = useLocation()
  const legacyAttemptId = legacyInspectionAttemptId(location.hash)
  if (legacyAttemptId) {
    return (
      <Navigate
        to={{ pathname: inspectionAttemptPath(legacyAttemptId), search: location.search }}
        replace
      />
    )
  }
  return <InspectionHistoryList client={client} search={location.search} />
}

function InspectionHistoryList({ client, search }: {
  client: InspectionHistoryClient
  search: string
}) {
  const [draft, setDraft] = useState<InspectionHistoryDraft>(EMPTY)
  const [filter, setFilter] = useState<InspectionHistoryFilter>({})
  const [validation, setValidation] = useState('')
  const clearWorkerId = useCallback(() => {
    setDraft((current) => ({ ...current, workerId: '' }))
  }, [])
  const { result, workerIds, retry } = useInspectionHistory(client, filter, clearWorkerId)

  function update(key: keyof InspectionHistoryDraft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }))
    setValidation('')
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const dates = historyDateBounds(draft.from, draft.to)
    if (!dates.ok) {
      setValidation(dates.message)
      return
    }
    const area = TEMPLATE_AREAS.find((candidate) => candidate === draft.area)
    setValidation('')
    setFilter({
      ...(area ? { area } : {}),
      ...(draft.workerId ? { workerId: draft.workerId } : {}),
      ...(dates.from ? { from: dates.from } : {}),
      ...(dates.to ? { to: dates.to } : {}),
    })
  }

  function reset() {
    setDraft(EMPTY)
    setValidation('')
    setFilter({})
  }

  return (
    <section aria-labelledby="inspection-history-heading" className="grid gap-4 text-slate-900">
      <h2 id="inspection-history-heading" className="sr-only">Historial de inspecciones</h2>
      {result?.ok && (
        <>
          <HistorySummary attempts={result.data} />
          <InspectionOverview attempts={result.data} search={search} />
        </>
      )}
      <InspectionHistoryFilters
        draft={draft}
        validation={validation}
        workerIds={workerIds}
        disabled={!result}
        onUpdate={update}
        onApply={apply}
        onReset={reset}
      />
      {!result && <p role="status">Cargando historial…</p>}
      {result?.ok === false && (result.reason === 'unauthorized'
        ? <Message severity="error" text="No tienes permiso para consultar este historial." />
        : <div className="grid gap-2">
            <Message severity="error" text="No se pudo cargar el historial." />
            <Button type="button" label="Reintentar" className="justify-self-start" onClick={retry} />
          </div>)}
      {result?.ok && result.data.length === 0 && (
        <p role="status">No hay inspecciones para los filtros seleccionados.</p>
      )}
      {result?.ok && result.data.map((attempt) => (
        <InspectionHistoryAttemptCard key={attempt.attemptId} attempt={attempt} search={search} />
      ))}
      <p className="m-0 text-sm text-slate-600">Próximamente: indicadores por sucursal, hallazgos y acciones, metas y comparaciones por período.</p>
    </section>
  )
}
