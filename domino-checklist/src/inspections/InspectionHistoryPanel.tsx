import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { AREA_LABELS } from '../assignments/assignmentsClient'
import { TEMPLATE_AREAS } from '../templates/templatesClient'
import { formatSantiagoDateTime, historyDateBounds } from './historyCalendar'
import { InspectionOverview } from './InspectionOverview'
import { inspectionAttemptAnchor } from './inspectionHistoryNavigation'
import type {
  InspectionHistoryAttempt, InspectionHistoryClient, InspectionHistoryFilter, InspectionHistoryResult,
} from './inspectionHistoryClient'

const EMPTY = { area: '', workerId: '', from: '', to: '' }
const UNAVAILABLE = {
  ok: false, reason: 'unavailable', message: 'No se pudo cargar el historial.',
} as const

type Query = { filter: InspectionHistoryFilter }
type Read = {
  client: InspectionHistoryClient
  query: Query
  result: InspectionHistoryResult
  workerIds: readonly string[]
}

const CONTROL = 'p-inputtext p-component min-h-11 w-full min-w-0'
const percent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 1 })

function HistorySummary({ attempts }: { attempts: readonly InspectionHistoryAttempt[] }) {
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

export function InspectionHistoryPanel({ client }: { client: InspectionHistoryClient }) {
  const filterId = useId()
  const [draft, setDraft] = useState(EMPTY)
  const [query, setQuery] = useState<Query>({ filter: {} })
  const [read, setRead] = useState<Read | null>(null)
  const [validation, setValidation] = useState('')
  const ownRead = read?.client === client ? read : null
  const result = ownRead?.query === query ? ownRead.result : undefined

  useEffect(() => {
    let active = true
    async function load() {
      let response: InspectionHistoryResult
      try {
        response = await client.list(query.filter)
      } catch {
        response = UNAVAILABLE
      }
      if (!active) return
      const next = response
      setRead((previous) => {
        const unfiltered = Object.keys(query.filter).length === 0
        let workerIds = previous?.client === client ? previous.workerIds : []
        if (next.ok && unfiltered) workerIds = [...new Set(next.data.map((entry) => entry.workerId))]
        if (!next.ok && next.reason === 'unauthorized') workerIds = []
        return { client, query, result: next, workerIds }
      })
      if (!next.ok && next.reason === 'unauthorized') {
        setDraft((current) => ({ ...current, workerId: '' }))
      }
    }
    void load()
    return () => { active = false }
  }, [client, query])

  function update(key: keyof typeof EMPTY, value: string) {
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
    setQuery({ filter: {
      ...(area ? { area } : {}),
      ...(draft.workerId ? { workerId: draft.workerId } : {}),
      ...(dates.from ? { from: dates.from } : {}),
      ...(dates.to ? { to: dates.to } : {}),
    } })
  }

  function reset() {
    setDraft(EMPTY)
    setValidation('')
    setQuery({ filter: {} })
  }

  return (
    <section aria-labelledby="inspection-history-heading" className="grid gap-4 text-slate-900">
      <h2 id="inspection-history-heading" className="sr-only">Historial de inspecciones</h2>
      {result?.ok && (
        <>
          <HistorySummary attempts={result.data} />
          <InspectionOverview attempts={result.data} />
        </>
      )}
      <form aria-label="Filtros del historial" onSubmit={apply}
        className="grid gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h3 className="m-0 text-lg font-semibold">Filtros del historial</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid min-w-0 content-start gap-1">
            <label htmlFor={`${filterId}-area`} className="text-sm font-medium">Área</label>
            <select id={`${filterId}-area`} value={draft.area} className={CONTROL}
              onChange={(event) => update('area', event.target.value)}>
              <option value="">Todas las áreas</option>
              {TEMPLATE_AREAS.map((area) => <option key={area} value={area}>{AREA_LABELS[area]}</option>)}
            </select>
          </div>
          <div className="grid min-w-0 content-start gap-1">
            <label htmlFor={`${filterId}-worker`} className="text-sm font-medium">Trabajador</label>
            <select id={`${filterId}-worker`} value={draft.workerId} className={CONTROL}
              onChange={(event) => update('workerId', event.target.value)}>
              <option value="">Todos los trabajadores</option>
              {ownRead?.workerIds.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </div>
          <div className="grid min-w-0 content-start gap-1">
            <label htmlFor={`${filterId}-from`} className="text-sm font-medium">Desde (fecha de Santiago)</label>
            <InputText id={`${filterId}-from`} type="date" value={draft.from} className="min-h-11 w-full min-w-0"
              onChange={(event) => update('from', event.target.value)} />
          </div>
          <div className="grid min-w-0 content-start gap-1">
            <label htmlFor={`${filterId}-to`} className="text-sm font-medium">Hasta (fecha de Santiago)</label>
            <InputText id={`${filterId}-to`} type="date" value={draft.to} className="min-h-11 w-full min-w-0"
              aria-describedby={`${filterId}-to-help`} onChange={(event) => update('to', event.target.value)} />
            <p id={`${filterId}-to-help`} className="m-0 text-xs text-slate-600">Incluye todo el día seleccionado.</p>
          </div>
        </div>
        {validation && <Message severity="error" text={validation} />}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" label="Aplicar filtros" disabled={!result} />
          <Button type="button" label="Restablecer" outlined onClick={reset} disabled={!result} />
        </div>
      </form>
      {!result && <p role="status">Cargando historial…</p>}
      {result?.ok === false && (result.reason === 'unauthorized'
        ? <Message severity="error" text="No tienes permiso para consultar este historial." />
        : <div className="grid gap-2">
            <Message severity="error" text="No se pudo cargar el historial." />
            <Button type="button" label="Reintentar" className="justify-self-start" onClick={() => setQuery({ filter: query.filter })} />
          </div>)}
      {result?.ok && result.data.length === 0 && (
        <p role="status">No hay inspecciones para los filtros seleccionados.</p>
      )}
      {result?.ok && result.data.map((attempt) => (
        <article key={attempt.attemptId} id={inspectionAttemptAnchor(attempt.attemptId)} tabIndex={-1}
          className="grid min-w-0 gap-2 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm wrap-anywhere sm:p-6">
          <h3 className="m-0 text-lg font-semibold">
            {attempt.title} · {AREA_LABELS[attempt.area]} · intento {attempt.attemptNo}
          </h3>
          <p className="m-0 text-sm text-slate-700">Versión de la plantilla: v{attempt.version}</p>
          <p className="m-0 text-sm text-slate-700">Autor: {attempt.workerId}</p>
          <p className="m-0 text-sm text-slate-700">Enviada: {formatSantiagoDateTime(attempt.submittedAt)} (Santiago)</p>
          {attempt.answers.map((answer, index) => (
            <div key={index} className="rounded-lg bg-slate-50 p-2 text-sm">
              <p className={answer.result === 'conforme' ? 'm-0 font-medium text-green-800' : 'm-0 font-medium text-red-800'}>
                {attempt.items[index]}: {answer.result === 'conforme' ? 'Conforme' : 'No conforme'}
              </p>
              {answer.observation && <p className="m-0 mt-1">Observación: {answer.observation}</p>}
            </div>
          ))}
        </article>
      ))}
      <p className="m-0 text-sm text-slate-600">Próximamente: indicadores por sucursal, hallazgos y acciones, metas y comparaciones por período.</p>
    </section>
  )
}
