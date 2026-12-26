import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import type { FormEvent } from 'react'
import type { AssignmentWorker, AssignmentsClient, PublishedAssignmentVersion } from '../api/assignmentsClient'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import { useAssignmentForm, type AssignmentFormNotice } from '../hooks/useAssignmentForm'

function versionLabel(version: PublishedAssignmentVersion): string {
  return `${version.title} · ${AREA_LABELS[version.area]} · v${version.version}`
}

/** The workers RPC may expose no email; ids stay unique so the option does too. */
function workerLabel(worker: AssignmentWorker): string {
  return worker.email ?? worker.id
}

function noticeMessage(notice: AssignmentFormNotice): { severity: 'success' | 'error'; text: string } {
  if (notice.kind === 'created') {
    const target = `${versionLabel(notice.version)} para ${workerLabel(notice.worker)} vence el ${notice.dueOn}`
    return { severity: 'success', text: `Asignación creada: ${target} y aparecerá en su bandeja.` }
  }
  if (notice.reason === 'unconfirmed') {
    return {
      severity: 'error',
      text: 'No pudimos confirmar la asignación. Verifica la bandeja del trabajador antes de volver a intentar; recarga la página para asignar de nuevo.',
    }
  }
  if (notice.reason === 'stale') {
    return {
      severity: 'error',
      text: 'La versión ya no está publicada o el trabajador ya no existe. Actualiza las opciones antes de volver a intentar.',
    }
  }
  if (notice.reason === 'unauthorized') {
    return { severity: 'error', text: 'No tienes permiso para asignar checklists.' }
  }
  return { severity: 'error', text: 'Revisa la versión, el trabajador y la fecha de vencimiento.' }
}

export function AssignmentForm({ client }: { client: AssignmentsClient }) {
  const {
    versions, workers, load, versionId, workerId, dueOn, submitting, busy, canSubmit, notice,
    changeVersion, changeWorker, changeDueOn, refresh, submit: submitAssignment,
  } = useAssignmentForm(client)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitAssignment()
  }

  const message = notice ? noticeMessage(notice) : null

  return (
    <section className="grid gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-slate-900 sm:p-6"
      aria-labelledby="assignments-heading">
      <h2 id="assignments-heading" className="m-0 text-xl font-semibold">Asignar checklist</h2>
      {load === 'loading' && <p role="status" className="m-0">Cargando versiones publicadas…</p>}
      {load === 'error' && <Message severity="error" text="No pudimos cargar las versiones publicadas y los trabajadores." />}
      <form className="grid gap-4" aria-labelledby="assignments-heading" onSubmit={submit} noValidate>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            <span>Versión publicada <span aria-hidden="true">*</span></span>
            <select className="p-inputtext p-component min-h-11 w-full min-w-0" required value={versionId} disabled={busy}
              onChange={(event) => changeVersion(event.target.value)}>
              <option value="">Selecciona una versión publicada</option>
              {versions.map((version) => (
                <option key={version.id} value={version.id}>{versionLabel(version)}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            <span>Trabajador <span aria-hidden="true">*</span></span>
            <select className="p-inputtext p-component min-h-11 w-full min-w-0" required value={workerId} disabled={busy}
              onChange={(event) => changeWorker(event.target.value)}>
              <option value="">Selecciona un trabajador</option>
              {workers.map((worker) => (
                <option key={worker.id} value={worker.id}>{workerLabel(worker)}</option>
              ))}
            </select>
          </label>
          <div className="grid min-w-0 gap-1">
            <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
              <span>Fecha de vencimiento <span aria-hidden="true">*</span></span>
              <InputText className="min-h-11 w-full min-w-0" required type="date" value={dueOn} disabled={busy}
                aria-describedby="assignment-date-help" onChange={(event) => changeDueOn(event.target.value)} />
            </label>
            <p id="assignment-date-help" className="m-0 text-xs text-slate-600">
              Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.
            </p>
          </div>
          {load === 'ready' && versions.length === 0 && <p className="m-0">No hay versiones publicadas todavía.</p>}
          {load === 'ready' && workers.length === 0 && <p className="m-0">No hay trabajadores disponibles.</p>}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" label={submitting ? 'Asignando…' : 'Asignar checklist'} disabled={!canSubmit} />
          <Button type="button" label="Actualizar opciones" outlined onClick={() => void refresh()} disabled={busy} />
        </div>
        <p className="m-0 text-sm text-slate-600">
          Solo se asignan versiones publicadas. Una publicación nueva aparece al usar Actualizar opciones.
        </p>
      </form>
      {message && <Message severity={message.severity} text={message.text} />}
    </section>
  )
}
