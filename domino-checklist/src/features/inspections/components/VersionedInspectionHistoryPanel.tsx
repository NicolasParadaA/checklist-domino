import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { useCallback, useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { InspectionHistoryFilter } from '../api/inspectionHistoryClient'
import type {
  VersionedInspectionHistoryAttempt,
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
  VersionedInspectionHistoryClient,
} from '../api/versionedInspectionHistoryClient'
import { useVersionedInspectionHistory } from '../hooks/useVersionedInspectionHistory'
import { formatSantiagoDateTime } from '../model/historyCalendar'
import { historyActivity } from '../model/historyActivity'
import { historyMetrics } from '../model/historyMetrics'
import {
  EMPTY_INSPECTION_HISTORY_DRAFT, parseInspectionHistorySearch, sameInspectionHistoryDraft,
  serializeInspectionHistoryDraft, type InspectionHistoryDraft, type InspectionHistoryFilterError,
  type InspectionHistoryUrlState,
} from '../model/inspectionHistoryFilters'
import {
  inspectionAttemptPath, legacyInspectionAttemptId,
} from '../model/inspectionHistoryNavigation'
import {
  historyLaneComposition, isLegacyHistoryAttempt, legacyHistoryAttempts, storedAuditSummary,
} from '../model/versionedInspectionHistory'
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

const percent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 1 })
const storedPercent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 2 })
const points = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 })

const VERDICT_PRESENTATION = {
  passed: { label: 'Aprobado', color: 'text-green-700', icon: 'pi-check-circle' },
  failed: { label: 'No aprobado', color: 'text-red-700', icon: 'pi-times-circle' },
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

export function VersionedInspectionHistoryPanel({
  client,
}: {
  client: VersionedInspectionHistoryClient
}) {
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
  return <VersionedHistoryList client={client} search={location.search} />
}

function VersionedHistoryList({ client, search }: {
  client: VersionedInspectionHistoryClient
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
    <VersionedHistoryResults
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

function VersionedHistoryResults({
  client, search, filter, draft, validation, onUpdate, onApply, onReset, onClearWorkerId,
}: {
  client: VersionedInspectionHistoryClient
  search: string
  filter: InspectionHistoryFilter
  draft: InspectionHistoryDraft
  validation: string
  onUpdate: (key: keyof InspectionHistoryDraft, value: string) => void
  onApply: (event: FormEvent<HTMLFormElement>) => void
  onReset: () => void
  onClearWorkerId: () => void
}) {
  const { result, workerIds, retry } = useVersionedInspectionHistory(client, filter, onClearWorkerId)
  const attempts = result?.ok ? result.data : []
  const legacyAttempts = legacyHistoryAttempts(attempts)
  const composition = historyLaneComposition(attempts)
  const showLegacyDashboard = composition.mixed || !composition.hasConfigurable

  return (
    <section aria-labelledby="inspection-history-heading" className="grid gap-4 text-slate-900">
      <h2 id="inspection-history-heading" className="sr-only">Historial de inspecciones</h2>
      {result?.ok && showLegacyDashboard && (
        <>
          {composition.mixed
            ? <MixedLegacySummary attempts={legacyAttempts} />
            : <HistorySummary attempts={legacyAttempts} />}
          {composition.mixed
            ? (
                <MixedHistoryOverview
                  attempts={attempts}
                  legacyAttempts={legacyAttempts}
                  search={search}
                />
              )
            : <InspectionOverview attempts={legacyAttempts} search={search} />}
        </>
      )}
      {result?.ok && !showLegacyDashboard && (
        <p className="m-0 text-sm text-slate-600">
          Las inspecciones configurables se muestran en la lista; no tienen indicadores de conformidad legacy.
        </p>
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
        isLegacyHistoryAttempt(attempt)
          ? <InspectionHistoryAttemptCard key={attempt.attemptId} attempt={attempt} search={search} />
          : <VersionedHistoryAttemptCard key={attempt.attemptId} attempt={attempt} search={search} />
      ))}
      <p className="m-0 text-sm text-slate-600">Próximamente: indicadores por sucursal, hallazgos y acciones, metas y comparaciones por período.</p>
    </section>
  )
}

function MixedLegacySummary({ attempts }: {
  attempts: readonly VersionedInspectionHistoryAttemptV1[]
}) {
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
      <p className="m-0 text-sm text-slate-600">
        Solo inspecciones legacy (esquema 1): las métricas de conformidad y la actividad de resumen
        se calculan con las inspecciones legacy mostradas; las inspecciones configurables
        (esquema 2) no se incluyen.
      </p>
    </section>
  )
}

function MixedHistoryOverview({ attempts, legacyAttempts, search = '' }: {
  attempts: readonly VersionedInspectionHistoryAttempt[]
  legacyAttempts: readonly VersionedInspectionHistoryAttemptV1[]
  search?: string
}) {
  const id = useId()
  const activity = historyActivity(legacyAttempts)
  const peak = Math.max(1, ...activity.map((day) => day.compliant + day.nonCompliant))
  const latest = attempts.slice(0, 4)
  const panel = 'm-0 min-w-0 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6'

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-2">
      <figure aria-labelledby={`${id}-activity`} className={panel}>
        <figcaption id={`${id}-activity`} className="text-lg font-semibold">Actividad de inspecciones</figcaption>
        <p className="m-0 mt-2 text-sm text-slate-600">Respuestas legacy en los últimos 7 días con registros de esta consulta · Santiago</p>
        {activity.length ? (
          <>
            <svg viewBox="0 0 336 152" aria-hidden="true" className="mt-4 block w-full" fill="none">
              {[16, 44, 72, 100, 128].map((y) => (
                <line key={y} x1="0" y1={y} x2="336" y2={y} className="stroke-slate-200" />
              ))}
              {activity.map(({ key, compliant, nonCompliant }, index) => {
                const x = 10 + index * 48
                const passed = compliant / peak * 112
                const failed = nonCompliant / peak * 112
                return (
                  <g key={key}>
                    <rect x={x} y={128 - passed} width="28" height={passed} className="fill-sky-300" />
                    <rect x={x} y={128 - passed - failed} width="28" height={failed} className="fill-rose-300" />
                    <text x={x + 14} y="144" textAnchor="middle" className="fill-slate-600 text-xs">
                      {`${key.slice(8, 10)}/${key.slice(5, 7)}`}
                    </text>
                  </g>
                )
              })}
            </svg>
            <p aria-hidden="true" className="m-0 mt-2 flex flex-wrap justify-center gap-4 text-xs text-slate-700">
              <span className="inline-flex items-center gap-2"><span className="h-2 w-5 bg-sky-300" /> Conformes</span>
              <span className="inline-flex items-center gap-2"><span className="h-2 w-5 bg-rose-300" /> No conformes</span>
            </p>
            <ul className="sr-only">
              {activity.map(({ key, label, compliant, nonCompliant }) => (
                <li key={key}>{label}: {compliant} conforme, {nonCompliant} no conforme</li>
              ))}
            </ul>
          </>
        ) : <p className="m-0 mt-4 text-sm text-slate-600">No hay respuestas legacy para graficar.</p>}
      </figure>
      <section aria-labelledby={`${id}-recent`} className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${id}-recent`} className="m-0 text-lg font-semibold">Últimas inspecciones</h3>
        </div>
        <p className="m-0 mt-2 text-sm text-slate-600">Resultados de esta consulta</p>
        {latest.length ? (
          <ul className="m-0 mt-3 list-none divide-y divide-slate-100 p-0">
            {latest.map((entry) => (
              <li key={entry.attemptId}>
                <Link to={{ pathname: inspectionAttemptPath(entry.attemptId), search }}
                  className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg px-2 py-3 text-slate-900 no-underline hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700">
                  <span className="pi pi-file rounded-xl bg-slate-100 p-2 text-slate-600" aria-hidden="true" />
                  <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                    <strong className="text-sm">{entry.title} · intento {entry.attemptNo}</strong>
                    <time dateTime={entry.submittedAt} className="text-xs text-slate-600">{formatSantiagoDateTime(entry.submittedAt)}</time>
                  </span>
                  <span className="pi pi-arrow-right text-blue-700" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 mt-4 text-sm text-slate-600">No hay inspecciones recientes para mostrar.</p>}
      </section>
    </div>
  )
}

function StoredAudit({ audit }: {
  audit: VersionedInspectionHistoryAttemptV2['auditResult']
}) {
  const summary = storedAuditSummary(audit)
  if (summary.kind === 'disabled') {
    return (
      <section aria-label="Auditoría"
        className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-700">
        <p className="m-0">Auditoría desactivada.</p>
      </section>
    )
  }
  const verdict = summary.verdict === null ? null : VERDICT_PRESENTATION[summary.verdict]
  return (
    <section aria-label="Auditoría"
      className="rounded-lg border border-solid border-sky-200 bg-sky-50 p-3 text-sm">
      <dl className="m-0 grid gap-2 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-slate-600">Puntaje</dt>
          <dd className="m-0 mt-1 font-semibold tabular-nums text-slate-950 wrap-anywhere">
            {points.format(summary.earnedPoints)} / {points.format(summary.maxPoints)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-slate-600">Porcentaje obtenido</dt>
          <dd className="m-0 mt-1 font-semibold tabular-nums text-slate-950 wrap-anywhere">
            {summary.percentage === null
              ? 'Sin porcentaje'
              : storedPercent.format(summary.percentage / 100)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-slate-600">Resultado</dt>
          <dd className={`m-0 mt-1 flex items-center gap-1.5 font-semibold wrap-anywhere ${verdict?.color ?? 'text-slate-950'}`}>
            {verdict && <span aria-hidden="true" className={`pi ${verdict.icon} shrink-0`} />}
            <span>{verdict?.label ?? 'Sin veredicto'}</span>
          </dd>
        </div>
      </dl>
    </section>
  )
}

function VersionedHistoryAttemptCard({ attempt, search = '' }: {
  attempt: VersionedInspectionHistoryAttemptV2
  search?: string
}) {
  return (
    <article className="rounded-2xl border border-solid border-slate-200 bg-white shadow-sm">
      <Link to={{ pathname: inspectionAttemptPath(attempt.attemptId), search }}
        className="grid min-w-0 gap-2 rounded-2xl p-4 text-slate-900 no-underline wrap-anywhere hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 sm:p-6">
        <h3 className="m-0 text-lg font-semibold">
          {attempt.title} · {AREA_LABELS[attempt.area]} · intento {attempt.attemptNo}
        </h3>
        <p className="m-0 text-sm font-medium text-sky-800">Inspección configurable (esquema 2)</p>
        <p className="m-0 text-sm text-slate-700">Versión de la plantilla: v{attempt.version}</p>
        <p className="m-0 text-sm text-slate-700">Autor: {attempt.workerId}</p>
        <p className="m-0 text-sm text-slate-700">
          Enviada: {formatSantiagoDateTime(attempt.submittedAt)} (Santiago)
        </p>
        <StoredAudit audit={attempt.auditResult} />
      </Link>
    </article>
  )
}
