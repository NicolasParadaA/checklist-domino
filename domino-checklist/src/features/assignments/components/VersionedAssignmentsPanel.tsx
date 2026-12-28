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
import {
  latestPublishedVersions,
  type VersionedAssignmentFieldErrors,
} from '../model/versionedAssignmentRules'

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
    showOlder,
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
    changeShowOlder,
    changeWorker,
    changeDueOn,
    refresh,
    submit: submitAssignment,
  } = useVersionedAssignmentsPanel(client)
  const headingId = useId()
  const checklistHeadingId = `${headingId}-checklist`
  const checklistHelpId = `${headingId}-checklist-help`
  const olderToggleId = `${headingId}-older`
  const olderHelpId = `${headingId}-older-help`
  const olderHeadingId = `${headingId}-older-heading`
  const workerHeadingId = `${headingId}-worker`
  const summaryHeadingId = `${headingId}-summary`
  const versionGroupId = `${headingId}-versions`
  const helpId = `${headingId}-date-help`
  const errorPrefix = `${headingId}-field`
  const fieldsDisabled = submitting || load !== 'ready'
  const submitDisabled = submitting || load !== 'ready' || recovery !== 'none'
  const message = notice ? noticeMessage(notice) : null
  const fieldErrors = validationMessages(validation, errorPrefix)
  const versionErrorId = `${errorPrefix}-version-error`
  const workerErrorId = `${errorPrefix}-worker-error`
  const dateErrorId = `${errorPrefix}-date-error`

  const latestVersions = latestPublishedVersions(versions)
  const latestByTemplate = new Map(
    latestVersions.map((version) => [version.templateId, version]),
  )
  const latestOptions = versions.filter(
    (version) => latestByTemplate.get(version.templateId) === version,
  )
  const olderOptions = versions.filter(
    (version) => latestByTemplate.get(version.templateId) !== version,
  )
  const selectedVersion = versions.find((version) => version.id === versionId)
  const selectedWorker = workers.find((worker) => worker.id === workerId)
  const latestForSelection = selectedVersion
    ? latestByTemplate.get(selectedVersion.templateId)
    : undefined
  const selectedIsOlder = Boolean(
    selectedVersion && latestForSelection
      && selectedVersion.version < latestForSelection.version,
  )

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitAssignment()
  }

  function renderVersionOption(
    version: VersionedPublishedAssignment,
    isLatest: boolean,
  ) {
    const checked = version.id === versionId
    const cardTone = checked
      ? isLatest
        ? 'border-blue-600 bg-blue-50'
        : 'border-amber-500 bg-amber-50'
      : 'border-slate-300 bg-white hover:border-blue-300'
    return (
      <label
        key={version.id}
        className={`flex min-w-0 items-start gap-3 rounded-xl border-2 p-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600 ${cardTone} ${fieldsDisabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
      >
        <input
          type="radio"
          name={versionGroupId}
          value={version.id}
          checked={checked}
          disabled={fieldsDisabled}
          onChange={() => changeVersion(version.id)}
          className="mt-1 h-4 w-4 shrink-0 accent-blue-700"
        />
        <span className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-base font-semibold text-slate-950 wrap-anywhere">
              {version.title}
            </span>
            <span className="block text-sm text-slate-600">
              {`${AREA_LABELS[version.area]} · v${version.version}`}
            </span>
          </span>
          <span
            className={`w-fit rounded-full px-2 py-1 text-xs font-semibold ${
              isLatest
                ? 'bg-green-50 text-green-700'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {isLatest ? 'Última publicada' : 'Versión antigua'}
          </span>
        </span>
      </label>
    )
  }

  return (
    <section
      className="grid min-w-0 gap-4 text-slate-900"
      aria-labelledby={headingId}
    >
      <header className="grid min-w-0 gap-1 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2
          id={headingId}
          className="m-0 text-2xl font-bold tracking-tight text-slate-950 wrap-anywhere"
        >
          Asignar checklist versionada
        </h2>
        <p className="m-0 text-sm text-slate-600">
          Elige la checklist publicada, el trabajador y la fecha de vencimiento.
        </p>
      </header>
      {load === 'loading' && (
        <p role="status" className="m-0">
          Cargando versiones publicadas y trabajadores…
        </p>
      )}
      {load === 'error' && (
        <Message severity="error" text={loadErrorMessage(loadFailure)} />
      )}
      <form
        className="grid min-w-0 gap-4"
        aria-labelledby={headingId}
        onSubmit={submit}
        noValidate
      >
        {fieldErrors.length > 0 && (
          <div
            role="alert"
            className="flex min-w-0 flex-col gap-1 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950"
          >
            {fieldErrors.map((error) => (
              <p key={error.id} id={error.id} className="m-0 wrap-anywhere">
                {error.text}
              </p>
            ))}
          </div>
        )}
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
          <div className="grid min-w-0 gap-4">
            <section
              aria-labelledby={checklistHeadingId}
              className="grid min-w-0 gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-semibold text-blue-700"
                >
                  1
                </span>
                <div className="min-w-0">
                  <h3
                    id={checklistHeadingId}
                    className="m-0 text-base font-semibold text-slate-950"
                  >
                    Checklist a asignar
                  </h3>
                  <p id={checklistHelpId} className="m-0 mt-1 text-sm text-slate-600">
                    {showOlder
                      ? 'Se muestran todas las versiones publicadas porque activaste «Ver versiones antiguas».'
                      : 'Se muestra solo la última versión publicada de cada checklist.'}
                  </p>
                </div>
              </div>
              {load === 'ready' && versions.length === 0 && (
                <p className="m-0 text-sm text-slate-600">
                  No hay versiones publicadas versionadas todavía.
                </p>
              )}
              <div
                role="radiogroup"
                aria-labelledby={checklistHeadingId}
                aria-describedby={validation.version
                  ? `${checklistHelpId} ${versionErrorId}`
                  : checklistHelpId}
                aria-invalid={validation.version || undefined}
                className="grid min-w-0 gap-2"
              >
                {latestOptions.map((version) => renderVersionOption(version, true))}
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3">
                <input
                  id={olderToggleId}
                  type="checkbox"
                  checked={showOlder}
                  disabled={fieldsDisabled}
                  aria-describedby={olderHelpId}
                  onChange={(event) => changeShowOlder(event.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-blue-700"
                />
                <div className="grid min-w-0 gap-1">
                  <label
                    htmlFor={olderToggleId}
                    className={`text-sm font-semibold text-slate-900 ${fieldsDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    Ver versiones antiguas
                  </label>
                  <p id={olderHelpId} className="m-0 text-xs text-slate-600">
                    {showOlder
                      ? 'Mostrando versiones anteriores publicadas.'
                      : 'Muéstralas para asignar explícitamente una versión anterior.'}
                  </p>
                </div>
              </div>
              {showOlder && olderOptions.length > 0 && (
                <div className="grid min-w-0 gap-2">
                  <h4
                    id={olderHeadingId}
                    className="m-0 text-xs font-semibold uppercase tracking-wide text-amber-800"
                  >
                    Versiones antiguas
                  </h4>
                  <div
                    role="radiogroup"
                    aria-labelledby={olderHeadingId}
                    aria-describedby={validation.version ? versionErrorId : undefined}
                    aria-invalid={validation.version || undefined}
                    className="grid min-w-0 gap-2"
                  >
                    {olderOptions.map((version) => renderVersionOption(version, false))}
                  </div>
                </div>
              )}
              {showOlder && olderOptions.length === 0 && (
                <p className="m-0 text-sm text-slate-600">
                  No hay versiones anteriores publicadas.
                </p>
              )}
            </section>
            <section
              aria-labelledby={workerHeadingId}
              className="grid min-w-0 gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-semibold text-blue-700"
                >
                  2
                </span>
                <h3
                  id={workerHeadingId}
                  className="m-0 text-base font-semibold text-slate-950"
                >
                  Trabajador y vencimiento
                </h3>
              </div>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
                  <span>
                    Trabajador <span aria-hidden="true">*</span>
                  </span>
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
                      <option key={worker.id} value={worker.id}>
                        {workerLabel(worker)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid min-w-0 gap-1">
                  <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
                    <span>
                      Fecha de vencimiento <span aria-hidden="true">*</span>
                    </span>
                    <InputText
                      className="min-h-11 w-full min-w-0"
                      required
                      type="date"
                      value={dueOn}
                      disabled={fieldsDisabled}
                      aria-invalid={validation.date || undefined}
                      aria-describedby={validation.date
                        ? `${helpId} ${dateErrorId}`
                        : helpId}
                      onChange={(event) => changeDueOn(event.target.value)}
                    />
                  </label>
                  <p id={helpId} className="m-0 text-xs text-slate-600">
                    Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.
                  </p>
                </div>
              </div>
              {load === 'ready' && workers.length === 0 && (
                <p className="m-0 text-sm text-slate-600">
                  No hay trabajadores disponibles.
                </p>
              )}
              <p className="m-0 text-xs text-slate-600">
                Solo se asignan versiones publicadas con respuestas configurables.
              </p>
            </section>
          </div>
          <aside
            aria-labelledby={summaryHeadingId}
            className="grid min-w-0 content-start gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
          >
            <h3 id={summaryHeadingId} className="m-0 text-lg font-semibold text-slate-950">
              Resumen de la asignación
            </h3>
            <div className="grid min-w-0 gap-4 border-t border-solid border-slate-200 pt-4">
              <div className="grid min-w-0 gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Checklist
                </span>
                {selectedVersion ? (
                  <>
                    <span className="text-base font-semibold text-slate-950 wrap-anywhere">
                      {selectedVersion.title}
                    </span>
                    {selectedIsOlder ? (
                      <>
                        <span className="w-fit rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">
                          {`Versión antigua · v${selectedVersion.version}`}
                        </span>
                        <span className="text-sm text-slate-600">
                          {`${AREA_LABELS[selectedVersion.area]} · v${selectedVersion.version}`}
                        </span>
                      </>
                    ) : (
                      <span className="text-sm text-slate-600">
                        {`${AREA_LABELS[selectedVersion.area]} · v${selectedVersion.version} · Última publicada`}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-sm text-slate-600">Sin seleccionar</span>
                )}
              </div>
              {selectedIsOlder && latestForSelection && (
                <div className="grid min-w-0 gap-1 rounded-xl border border-solid border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="m-0 font-semibold">Asignarás una versión antigua.</p>
                  <p className="m-0">
                    {`La última publicada de esta checklist es v${latestForSelection.version}.`}
                  </p>
                </div>
              )}
              <div className="grid min-w-0 gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Trabajador
                </span>
                <span className="text-sm font-semibold text-slate-950 wrap-anywhere">
                  {selectedWorker ? workerLabel(selectedWorker) : 'Sin seleccionar'}
                </span>
              </div>
              <div className="grid min-w-0 gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Vence el
                </span>
                <span className="text-sm font-semibold text-slate-950">
                  {dueOn || 'Sin definir'}
                </span>
              </div>
            </div>
            <p className="m-0 rounded-xl border border-solid border-blue-200 bg-blue-50 p-3 text-xs text-blue-950">
              Al confirmar, la asignación aparecerá en la bandeja del trabajador.
            </p>
            <div className="grid min-w-0 gap-2">
              <Button
                type="submit"
                label={submitting ? 'Asignando…' : 'Asignar checklist versionada'}
                disabled={submitDisabled}
                className="min-h-11 w-full"
              />
              {selectedIsOlder && (
                <p className="m-0 text-xs font-semibold text-amber-800">
                  Versión antigua seleccionada explícitamente.
                </p>
              )}
            </div>
            <div className="grid min-w-0 gap-2">
              <Button
                type="button"
                label="Actualizar opciones"
                outlined
                disabled={submitting || load === 'loading'}
                onClick={() => void refresh()}
                className="min-h-11 w-full"
              />
              <p className="m-0 text-xs text-slate-600">
                Vuelve a consultar las listas autoritativas sin reenviar asignaciones. Si no se puede confirmar el envío, no se reenviará automáticamente.
              </p>
            </div>
          </aside>
        </div>
      </form>
      {message && <Message severity={message.severity} text={message.text} />}
    </section>
  )
}
