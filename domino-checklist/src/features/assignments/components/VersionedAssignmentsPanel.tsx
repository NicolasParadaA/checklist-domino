import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useId, type FormEvent } from 'react'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type {
  VersionedAssignmentWorker,
  VersionedAssignmentsClient,
  VersionedAssignmentsFailureReason,
  VersionedPublishedAssignment,
} from '../api/versionedAssignmentsClient'
import {
  useVersionedAssignmentsPanel,
  type VersionedAssignmentsNotice,
} from '../hooks/useVersionedAssignmentsPanel'
import type { VersionedAssignmentFieldErrors } from '../model/versionedAssignmentRules'

export type VersionedAssignmentsPanelProps = {
  readonly client: VersionedAssignmentsClient
}

function versionLabel(version: VersionedPublishedAssignment): string {
  return `${version.title} · ${AREA_LABELS[version.area]} · v${version.version}`
}

function workerLabel(worker: VersionedAssignmentWorker): string {
  return worker.email ?? worker.id
}

function loadErrorMessage(reason: VersionedAssignmentsFailureReason | null): string {
  if (reason === 'unauthorized') {
    return 'No tienes permiso para administrar asignaciones versionadas.'
  }
  if (reason === 'unsupported') {
    return 'La asignación versionada no está disponible en este proyecto.'
  }
  return 'No pudimos cargar las versiones publicadas y los trabajadores.'
}

function noticeMessage(
  notice: VersionedAssignmentsNotice,
): { severity: 'success' | 'error'; text: string } {
  if (notice.kind === 'confirmed') {
    const target = `${versionLabel(notice.version)} para ${workerLabel(notice.worker)} vence el ${notice.dueOn}`
    return {
      severity: 'success',
      text: `Asignación versionada creada: ${target}. Identificador: ${notice.assignmentId}.`,
    }
  }
  if (notice.kind === 'uncertain') {
    return {
      severity: 'error',
      text: 'No pudimos confirmar la asignación. No se reenviará automáticamente: usa «Actualizar opciones» para consultar las listas autoritativas y verifica la bandeja del trabajador antes de intentar de nuevo.',
    }
  }
  if (notice.reason === 'missing') {
    return {
      severity: 'error',
      text: 'La versión publicada o el trabajador ya no está disponible. Actualiza las opciones antes de volver a intentar; no se creó ninguna asignación.',
    }
  }
  if (notice.reason === 'unauthorized') {
    return {
      severity: 'error',
      text: 'No tienes permiso para asignar checklists versionadas. No se creó ninguna asignación.',
    }
  }
  if (notice.reason === 'unsupported') {
    return {
      severity: 'error',
      text: 'La versión seleccionada no admite asignaciones versionadas o el servicio no está disponible en este proyecto. No se creó ninguna asignación.',
    }
  }
  return {
    severity: 'error',
    text: 'El servidor rechazó los datos de la asignación. Revisa la versión, el trabajador y la fecha; no se creó ninguna asignación.',
  }
}

function validationMessages(errors: VersionedAssignmentFieldErrors, prefix: string) {
  const messages: Array<{ id: string; text: string }> = []
  if (errors.version) {
    messages.push({
      id: `${prefix}-version-error`,
      text: 'Selecciona una versión publicada vigente.',
    })
  }
  if (errors.worker) {
    messages.push({
      id: `${prefix}-worker-error`,
      text: 'Selecciona un trabajador vigente.',
    })
  }
  if (errors.date) {
    messages.push({
      id: `${prefix}-date-error`,
      text: 'Ingresa una fecha de vencimiento válida con el formato AAAA-MM-DD.',
    })
  }
  return messages
}

export function VersionedAssignmentsPanel({ client }: VersionedAssignmentsPanelProps) {
  const {
    versions,
    workers,
    load,
    loadFailure,
    versionId,
    workerId,
    dueOn,
    validation,
    submitting,
    recovery,
    notice,
    changeVersion,
    changeWorker,
    changeDueOn,
    refresh,
    submit: submitAssignment,
  } = useVersionedAssignmentsPanel(client)
  const headingId = useId()
  const helpId = `${headingId}-date-help`
  const errorPrefix = `${headingId}-field`
  const fieldsDisabled = submitting || load !== 'ready'
  const submitDisabled = submitting || load !== 'ready' || recovery !== 'none'
  const message = notice ? noticeMessage(notice) : null
  const fieldErrors = validationMessages(validation, errorPrefix)
  const versionErrorId = `${errorPrefix}-version-error`
  const workerErrorId = `${errorPrefix}-worker-error`
  const dateErrorId = `${errorPrefix}-date-error`

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitAssignment()
  }

  return (
    <section
      className="grid gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-slate-900 sm:p-6"
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="m-0 text-xl font-semibold">Asignar checklist versionada</h2>
      {load === 'loading' && (
        <p role="status" className="m-0">Cargando versiones publicadas y trabajadores…</p>
      )}
      {load === 'error' && <Message severity="error" text={loadErrorMessage(loadFailure)} />}
      <form className="grid gap-4" aria-labelledby={headingId} onSubmit={submit} noValidate>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            <span>Versión publicada <span aria-hidden="true">*</span></span>
            <select
              className="p-inputtext p-component min-h-11 w-full min-w-0"
              required
              value={versionId}
              disabled={fieldsDisabled}
              aria-invalid={validation.version || undefined}
              aria-describedby={validation.version ? versionErrorId : undefined}
              onChange={(event) => changeVersion(event.target.value)}
            >
              <option value="">Selecciona una versión publicada</option>
              {versions.map((version) => (
                <option key={version.id} value={version.id}>{versionLabel(version)}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            <span>Trabajador <span aria-hidden="true">*</span></span>
            <select
              className="p-inputtext p-component min-h-11 w-full min-w-0"
              required
              value={workerId}
              disabled={fieldsDisabled}
              aria-invalid={validation.worker || undefined}
              aria-describedby={validation.worker ? workerErrorId : undefined}
              onChange={(event) => changeWorker(event.target.value)}
            >
              <option value="">Selecciona un trabajador</option>
              {workers.map((worker) => (
                <option key={worker.id} value={worker.id}>{workerLabel(worker)}</option>
              ))}
            </select>
          </label>
          <div className="grid min-w-0 gap-1">
            <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
              <span>Fecha de vencimiento <span aria-hidden="true">*</span></span>
              <InputText
                className="min-h-11 w-full min-w-0"
                required
                type="date"
                value={dueOn}
                disabled={fieldsDisabled}
                aria-invalid={validation.date || undefined}
                aria-describedby={validation.date ? `${helpId} ${dateErrorId}` : helpId}
                onChange={(event) => changeDueOn(event.target.value)}
              />
            </label>
            <p id={helpId} className="m-0 text-xs text-slate-600">
              Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.
            </p>
          </div>
          {load === 'ready' && versions.length === 0 && (
            <p className="m-0">No hay versiones publicadas versionadas todavía.</p>
          )}
          {load === 'ready' && workers.length === 0 && (
            <p className="m-0">No hay trabajadores disponibles.</p>
          )}
        </div>
        {fieldErrors.length > 0 && (
          <div
            role="alert"
            className="flex min-w-0 flex-col gap-1 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950"
          >
            {fieldErrors.map((error) => (
              <p key={error.id} id={error.id} className="m-0 wrap-anywhere">{error.text}</p>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="submit"
            label={submitting ? 'Asignando…' : 'Asignar checklist versionada'}
            disabled={submitDisabled}
            className="min-h-11 w-full sm:w-auto"
          />
          <Button
            type="button"
            label="Actualizar opciones"
            outlined
            disabled={submitting || load === 'loading'}
            onClick={() => void refresh()}
            className="min-h-11 w-full sm:w-auto"
          />
        </div>
        <p className="m-0 text-sm text-slate-600">
          Solo se asignan versiones publicadas con respuestas configurables. «Actualizar opciones» vuelve a consultar las listas autoritativas sin reenviar asignaciones.
        </p>
      </form>
      {message && <Message severity={message.severity} text={message.text} />}
    </section>
  )
}
