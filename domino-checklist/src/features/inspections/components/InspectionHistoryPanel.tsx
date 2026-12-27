import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { useCallback, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import type { InspectionHistoryClient, InspectionHistoryFilter } from '../api/inspectionHistoryClient'
import { useInspectionHistory } from '../hooks/useInspectionHistory'
import {
  EMPTY_INSPECTION_HISTORY_DRAFT, parseInspectionHistorySearch, sameInspectionHistoryDraft,
  serializeInspectionHistoryDraft, type InspectionHistoryDraft, type InspectionHistoryFilterError,
  type InspectionHistoryUrlState,
} from '../model/inspectionHistoryFilters'
import {
  inspectionAttemptPath, legacyInspectionAttemptId,
} from '../model/inspectionHistoryNavigation'
import { InspectionHistoryAttemptCard } from './InspectionHistoryAttemptCard'
import { InspectionHistoryFilters } from './InspectionHistoryFilters'
import { InspectionOverview } from './InspectionOverview'
import { HistorySummary } from './InspectionSummary'

type ListState = {
  readonly search: string
  readonly parsed: InspectionHistoryUrlState
  readonly draft: InspectionHistoryDraft
  readonly validation: string
}

const FILTER_MESSAGES = {
  query: 'Los filtros del enlace no son válidos. Corrígelos o límpialos para consultar el historial.',
  area: 'Selecciona un área válida.',
  worker: 'Selecciona un trabajador válido.',
  'empty-date': 'Ingresa fechas válidas.',
} as const

function filterMessage(error: InspectionHistoryFilterError): string {
  return error.reason === 'date-bounds' ? error.message : FILTER_MESSAGES[error.reason]
}

function initialListState(search: string): ListState {
  const parsed = parseInspectionHistorySearch(search)
  return {
    search,
    parsed,
    draft: parsed.ok ? parsed.draft : EMPTY_INSPECTION_HISTORY_DRAFT,
    validation: '',
  }
}

function syncListState(previous: ListState, search: string): ListState {
  const parsed = parseInspectionHistorySearch(search)
  let nextParsed = parsed
  if (parsed.ok && previous.parsed.ok
    && sameInspectionHistoryDraft(previous.parsed.draft, parsed.draft)) {
    // The URL is the source of truth, but an equal applied filter keeps identity
    // so rerender, ordering or unknown-param changes do not repeat the list read.
    nextParsed = { ...parsed, filter: previous.parsed.filter }
  }
  return {
    search,
    parsed: nextParsed,
    draft: parsed.ok ? parsed.draft : EMPTY_INSPECTION_HISTORY_DRAFT,
    validation: '',
  }
}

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
  const location = useLocation()
  const navigate = useNavigate()
  const [state, setState] = useState(() => initialListState(search))
  let current = state
  if (state.search !== search) {
    current = syncListState(state, search)
    setState(current)
  }
  const clearWorkerId = useCallback(() => {
    setState((previous) => previous.draft.workerId === ''
      ? previous
      : { ...previous, draft: { ...previous.draft, workerId: '' } })
  }, [])

  function update(key: keyof InspectionHistoryDraft, value: string) {
    setState((previous) => ({
      ...previous,
      draft: { ...previous.draft, [key]: value },
      validation: '',
    }))
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const serialized = serializeInspectionHistoryDraft(current.draft)
    if (!serialized.ok) {
      setState((previous) => ({ ...previous, validation: filterMessage(serialized) }))
      return
    }
    setState((previous) => previous.validation === ''
      ? previous
      : { ...previous, validation: '' })
    if (serialized.search !== search) {
      navigate({ pathname: location.pathname, search: serialized.search, hash: location.hash })
    }
  }

  function reset() {
    setState((previous) => ({
      ...previous,
      draft: EMPTY_INSPECTION_HISTORY_DRAFT,
      validation: '',
    }))
    if (search !== '') {
      navigate({ pathname: location.pathname, search: '', hash: location.hash })
    }
  }

  if (!current.parsed.ok) {
    return (
      <section aria-labelledby="inspection-history-heading" className="grid gap-4 text-slate-900">
        <h2 id="inspection-history-heading" className="sr-only">Historial de inspecciones</h2>
        <div className="grid gap-2">
          <Message severity="error" text={filterMessage(current.parsed)} />
          <Button type="button" label="Limpiar filtros" className="justify-self-start" onClick={reset} />
        </div>
        <p className="m-0 text-sm text-slate-600">Próximamente: indicadores por sucursal, hallazgos y acciones, metas y comparaciones por período.</p>
      </section>
    )
  }

  return (
    <InspectionHistoryResults
      client={client}
      search={search}
      filter={current.parsed.filter}
      draft={current.draft}
      validation={current.validation}
      onUpdate={update}
      onApply={apply}
      onReset={reset}
      onClearWorkerId={clearWorkerId}
    />
  )
}

function InspectionHistoryResults({
  client, search, filter, draft, validation, onUpdate, onApply, onReset, onClearWorkerId,
}: {
  client: InspectionHistoryClient
  search: string
  filter: InspectionHistoryFilter
  draft: InspectionHistoryDraft
  validation: string
  onUpdate: (key: keyof InspectionHistoryDraft, value: string) => void
  onApply: (event: FormEvent<HTMLFormElement>) => void
  onReset: () => void
  onClearWorkerId: () => void
}) {
  const { result, workerIds, retry } = useInspectionHistory(client, filter, onClearWorkerId)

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
        onUpdate={onUpdate}
        onApply={onApply}
        onReset={onReset}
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
