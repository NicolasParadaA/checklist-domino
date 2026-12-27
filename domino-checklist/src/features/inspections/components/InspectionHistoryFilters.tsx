import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useId, type FormEvent } from 'react'
import { AREA_LABELS, TEMPLATE_AREAS } from '../../../shared/kernel/workAreas'
import type { InspectionHistoryDraft } from '../model/inspectionHistoryFilters'

const CONTROL = 'p-inputtext p-component min-h-11 w-full min-w-0'

export function InspectionHistoryFilters({
  draft, validation, workerIds, disabled, onUpdate, onApply, onReset,
}: {
  draft: InspectionHistoryDraft
  validation: string
  workerIds: readonly string[]
  disabled: boolean
  onUpdate: (key: keyof InspectionHistoryDraft, value: string) => void
  onApply: (event: FormEvent<HTMLFormElement>) => void
  onReset: () => void
}) {
  const filterId = useId()
  const workerOptions = draft.workerId && !workerIds.includes(draft.workerId)
    ? [draft.workerId, ...workerIds]
    : workerIds
  return (
    <form aria-label="Filtros del historial" onSubmit={onApply}
      className="grid gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h3 className="m-0 text-lg font-semibold">Filtros del historial</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid min-w-0 content-start gap-1">
          <label htmlFor={`${filterId}-area`} className="text-sm font-medium">Área</label>
          <select id={`${filterId}-area`} value={draft.area} className={CONTROL}
            onChange={(event) => onUpdate('area', event.target.value)}>
            <option value="">Todas las áreas</option>
            {TEMPLATE_AREAS.map((area) => <option key={area} value={area}>{AREA_LABELS[area]}</option>)}
          </select>
        </div>
        <div className="grid min-w-0 content-start gap-1">
          <label htmlFor={`${filterId}-worker`} className="text-sm font-medium">Trabajador</label>
          <select id={`${filterId}-worker`} value={draft.workerId} className={CONTROL}
            onChange={(event) => onUpdate('workerId', event.target.value)}>
            <option value="">Todos los trabajadores</option>
            {workerOptions.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </div>
        <div className="grid min-w-0 content-start gap-1">
          <label htmlFor={`${filterId}-from`} className="text-sm font-medium">Desde (fecha de Santiago)</label>
          <InputText id={`${filterId}-from`} type="date" value={draft.from} className="min-h-11 w-full min-w-0"
            onChange={(event) => onUpdate('from', event.target.value)} />
        </div>
        <div className="grid min-w-0 content-start gap-1">
          <label htmlFor={`${filterId}-to`} className="text-sm font-medium">Hasta (fecha de Santiago)</label>
          <InputText id={`${filterId}-to`} type="date" value={draft.to} className="min-h-11 w-full min-w-0"
            aria-describedby={`${filterId}-to-help`} onChange={(event) => onUpdate('to', event.target.value)} />
          <p id={`${filterId}-to-help`} className="m-0 text-xs text-slate-600">Incluye todo el día seleccionado.</p>
        </div>
      </div>
      {validation && <Message severity="error" text={validation} />}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" label="Aplicar filtros" disabled={disabled} />
        <Button type="button" label="Restablecer" outlined onClick={onReset} disabled={disabled} />
      </div>
    </form>
  )
}
