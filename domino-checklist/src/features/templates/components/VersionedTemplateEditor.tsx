import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { useId, type FormEvent, type ReactNode } from 'react'
import { AREA_LABELS, TEMPLATE_AREAS, type TemplateArea } from '../../../shared/kernel/workAreas'
import type {
  VersionedTemplateVersion,
  VersionedTemplatesClient,
} from '../api/versionedTemplatesClient'
import {
  useVersionedTemplateEditor,
  type VersionedEditorNotice,
} from '../hooks/useVersionedTemplateEditor'
import type { VersionedTemplateEditorInitial } from '../model/versionedTemplateEditor'
import { VersionedAnswerOptionsEditor } from './VersionedAnswerOptionsEditor'

export type VersionedTemplateEditorRenderState = {
  readonly version: VersionedTemplateVersion | null
  readonly dirty: boolean
  readonly publishReady: boolean
  readonly writing: boolean
  readonly reading: boolean
  readonly blocked: 'create' | 'update' | null
}

type VersionedTemplateEditorBaseProps = {
  readonly client: VersionedTemplatesClient
  readonly initial: VersionedTemplateEditorInitial
  readonly sourceKey?: string
  readonly locked?: boolean
  readonly onVersionUpdated?: (version: VersionedTemplateVersion) => void
  readonly onReloadToList?: () => void
}

type VersionedTemplateEditorDefaultVariantProps = VersionedTemplateEditorBaseProps & {
  readonly variant?: 'default'
  readonly publishControl?: (state: VersionedTemplateEditorRenderState) => ReactNode
  readonly creationAction?: never
  readonly creationSidebar?: never
}

type VersionedTemplateEditorCreationVariantProps = VersionedTemplateEditorBaseProps & {
  readonly variant: 'creation'
  readonly creationAction: (state: VersionedTemplateEditorRenderState) => ReactNode
  readonly creationSidebar: (state: VersionedTemplateEditorRenderState) => ReactNode
  readonly creationFormLabel?: string
  readonly publishControl?: never
}

export type VersionedTemplateEditorProps =
  | VersionedTemplateEditorDefaultVariantProps
  | VersionedTemplateEditorCreationVariantProps

type RecoveryAction = {
  readonly id: 'retry' | 'read' | 'reload'
  readonly label: string
  readonly instruction: string
  readonly run: () => void
}

function blockedMessage(blocked: 'create' | 'update', actions: readonly RecoveryAction[]): string {
  const instruction = actions.map((action) => action.instruction).join(' o ')
  if (blocked === 'create') {
    return `No pudimos confirmar la creación del borrador. La edición está bloqueada; ${instruction}.`
  }
  const prefix = 'El borrador no se guardó o no pudimos confirmar el guardado. La edición está bloqueada'
  return instruction === ''
    ? `${prefix} para evitar sobrescribir cambios.`
    : `${prefix}; ${instruction} antes de continuar.`
}

function failureMessage(notice: VersionedEditorNotice, canReload: boolean): string | null {
  if (notice.kind !== 'failure' || notice.reason === 'invalid-source') return null
  if (notice.reason === 'unauthorized') return 'No tienes permiso para administrar plantillas versionadas.'
  if (notice.reason === 'unsupported') return 'Guardar borradores versionados no está disponible en este proyecto.'
  if (notice.reason === 'invalid') {
    return 'El servidor rechazó los datos del borrador. Revisa los campos e inténtalo de nuevo.'
  }
  if (notice.reason === 'read-failed') {
    return canReload
      ? 'No pudimos leer la versión guardada. Recarga la lista antes de continuar.'
      : 'No pudimos leer la versión guardada.'
  }
  return canReload ? 'La versión guardada ya no está disponible. Recarga la lista.' : 'La versión guardada ya no está disponible.'
}

function CreationSectionHeading({ number, id, title }: {
  readonly number: number
  readonly id: string
  readonly title: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-bold text-blue-700"
      >
        {number}
      </span>
      <h2 id={id} className="m-0 text-lg font-semibold tracking-tight text-slate-950 wrap-anywhere">
        {title}
      </h2>
    </div>
  )
}

export function VersionedTemplateEditor(props: VersionedTemplateEditorProps) {
  const {
    client,
    initial,
    sourceKey,
    locked,
    onVersionUpdated,
    onReloadToList,
  } = props
  const editor = useVersionedTemplateEditor({ client, initial, sourceKey, locked, onVersionUpdated })
  const headingId = useId()
  const { form, editable, canSave, writing, reading, blocked, notice } = editor
  const creation = props.variant === 'creation'
  const publishControl = props.variant === 'creation' ? null : props.publishControl
  const creationAction = props.variant === 'creation' ? props.creationAction : null
  const creationSidebar = props.variant === 'creation' ? props.creationSidebar : null
  const creationFormLabel = props.variant === 'creation'
    ? props.creationFormLabel ?? 'Crear checklist'
    : 'Crear checklist'

  if (form === null) {
    return (
      <section className="rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div role="alert" className="rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950">
          La versión inicial no es un borrador versionado editable.
        </div>
      </section>
    )
  }

  const recoveryActions: RecoveryAction[] = []
  if (blocked === 'create') {
    recoveryActions.push({
      id: 'retry', label: 'Reintentar guardado', instruction: 'reintenta el mismo guardado',
      run: () => void editor.retryCreate(),
    })
  } else if (blocked === 'update' && editor.canReadAuthoritative) {
    recoveryActions.push({
      id: 'read', label: 'Leer versión guardada', instruction: 'lee la versión guardada',
      run: () => void editor.readAuthoritative(),
    })
  }
  if (blocked !== null && onReloadToList) {
    recoveryActions.push({
      id: 'reload', label: 'Recargar lista', instruction: 'recarga la lista', run: onReloadToList,
    })
  }
  const blockText = blocked === null ? null : blockedMessage(blocked, recoveryActions)
  const failure = notice ? failureMessage(notice, recoveryActions.some((action) => action.id === 'reload')) : null
  const statusText = writing
    ? 'Guardando borrador…'
    : reading
      ? 'Leyendo la versión guardada…'
      : notice?.kind === 'saved'
        ? `Borrador guardado: v${notice.version}.`
        : notice?.kind === 'recovered'
          ? `Versión actualizada desde el servidor: v${notice.version}. Revisa los cambios antes de guardar.`
          : ''
  const renderState: VersionedTemplateEditorRenderState = {
    version: editor.version,
    dirty: editor.dirty,
    publishReady: editor.publishReady,
    writing,
    reading,
    blocked,
  }

  const statusRegion = statusText !== '' && (
    <p
      role="status"
      className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 wrap-anywhere"
    >
      {statusText}
    </p>
  )
  const alertRegion = (blockText !== null || failure !== null) && (
    <div
      role="alert"
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950"
    >
      {blockText !== null && <p className="m-0 wrap-anywhere">{blockText}</p>}
      {failure !== null && <p className="m-0 wrap-anywhere">{failure}</p>}
      {recoveryActions.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {recoveryActions.map((action) => (
            <Button
              key={action.id}
              type="button"
              outlined={action.id !== 'retry'}
              label={action.label}
              disabled={writing || reading}
              onClick={action.run}
              className="min-h-11 w-full sm:w-auto"
            />
          ))}
        </div>
      )}
    </div>
  )

  const generalFields = (
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
        Título
        <InputText
          value={form.title}
          disabled={!editable}
          onChange={(event) => editor.changeTitle(event.target.value)}
          className="min-h-11 w-full min-w-0"
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
        Área
        <select
          className="p-inputtext p-component min-h-11 w-full min-w-0"
          value={form.area}
          disabled={!editable}
          onChange={(event) => editor.changeArea(event.target.value as TemplateArea)}
        >
          {TEMPLATE_AREAS.map((area) => (
            <option key={area} value={area}>{AREA_LABELS[area]}</option>
          ))}
        </select>
      </label>
    </div>
  )

  const defaultOptionsEditor = (
    <VersionedAnswerOptionsEditor
      legend="Respuestas predeterminadas"
      options={form.defaultOptions}
      disabled={!editable}
      embedded={creation}
      onChangeLabel={editor.changeDefaultOptionLabel}
      onChangeOutcome={editor.changeDefaultOptionOutcome}
      onChangeFullCredit={editor.changeDefaultOptionFullCredit}
      onAdd={editor.addDefaultOption}
      onRemove={editor.removeDefaultOption}
    />
  )

  const questionFieldsets = form.questions.map((question, index) => {
    const number = index + 1
    const custom = question.options !== null
    return (
      <fieldset
        key={question.id}
        className="flex min-w-0 flex-col gap-3 rounded-xl border border-solid border-slate-200 p-3 sm:p-4"
      >
        <legend className="max-w-full px-1 text-base font-semibold text-slate-900">
          Pregunta {number}
        </legend>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
          {`Texto de la pregunta ${number}`}
          <InputText
            value={question.prompt}
            disabled={!editable}
            onChange={(event) => editor.changeQuestionPrompt(question.id, event.target.value)}
            className="min-h-11 w-full min-w-0"
          />
        </label>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
            {`Respuestas de la pregunta ${number}`}
            <select
              className="p-inputtext p-component min-h-11 w-full min-w-0"
              value={custom ? 'custom' : 'inherit'}
              disabled={!editable}
              onChange={(event) => editor.changeQuestionOptionsMode(
                question.id,
                event.target.value as 'inherit' | 'custom',
              )}
            >
              <option value="inherit">Usar las respuestas predeterminadas</option>
              <option value="custom">Personalizar para esta pregunta</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
            {`Puntaje de la pregunta ${number}`}
            <input
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              className="p-inputtext p-component min-h-11 w-full min-w-0"
              value={question.weight}
              disabled={!editable || !form.audit.enabled}
              onChange={(event) => editor.changeQuestionWeight(question.id, event.target.value)}
            />
          </label>
        </div>
        {!form.audit.enabled && (
          <p className="m-0 text-sm text-slate-600">Activa la auditoría para editar el puntaje.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            text
            label="Subir"
            aria-label={`Subir pregunta ${number}`}
            disabled={!editable || index === 0}
            onClick={() => editor.moveQuestion(index, -1)}
          />
          <Button
            type="button"
            text
            label="Bajar"
            aria-label={`Bajar pregunta ${number}`}
            disabled={!editable || index === form.questions.length - 1}
            onClick={() => editor.moveQuestion(index, 1)}
          />
          <Button
            type="button"
            text
            label="Eliminar"
            aria-label={`Eliminar pregunta ${number}`}
            disabled={!editable}
            onClick={() => editor.removeQuestion(question.id)}
          />
        </div>
        {custom && question.options !== null && (
          <VersionedAnswerOptionsEditor
            legend={`Respuestas propias de la pregunta ${number}`}
            options={question.options}
            disabled={!editable}
            onChangeLabel={(optionId, value) => editor.changeQuestionOptionLabel(question.id, optionId, value)}
            onChangeOutcome={(optionId, outcome) => editor.changeQuestionOptionOutcome(question.id, optionId, outcome)}
            onChangeFullCredit={(optionId, full) => editor.changeQuestionOptionFullCredit(question.id, optionId, full)}
            onAdd={() => editor.addQuestionOption(question.id)}
            onRemove={(optionId) => editor.removeQuestionOption(question.id, optionId)}
          />
        )}
      </fieldset>
    )
  })

  const auditFields = (
    <fieldset className={creation
      ? 'm-0 flex min-w-0 flex-col gap-3 border-0 p-0'
      : 'flex min-w-0 flex-col gap-3 rounded-xl border border-solid border-slate-200 p-3 sm:p-4'}>
      <legend className={creation
        ? 'sr-only'
        : 'max-w-full px-1 text-base font-semibold text-slate-900'}>Auditoría</legend>
      <label className="flex min-h-11 min-w-0 items-center gap-2 text-sm font-medium text-slate-800">
        <input
          type="checkbox"
          className="size-4 shrink-0"
          checked={form.audit.enabled}
          disabled={!editable}
          onChange={(event) => editor.changeAuditEnabled(event.target.checked)}
        />
        Activar auditoría
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
        Umbral de aprobación (%)
        <input
          type="number"
          min="0"
          max="100"
          step="any"
          inputMode="decimal"
          className="p-inputtext p-component min-h-11 w-full min-w-0"
          value={form.audit.passingPercent}
          disabled={!editable || !form.audit.enabled}
          onChange={(event) => editor.changeAuditPercent(event.target.value)}
        />
      </label>
      <p className="m-0 text-sm text-slate-600">
        Si la auditoría está desactivada, el umbral se guarda como nulo. Los puntajes se conservan y no se recalculan automáticamente.
      </p>
    </fieldset>
  )

  const saveButton = (
    <Button
      type="submit"
      label={writing ? 'Guardando…' : 'Guardar borrador'}
      disabled={!canSave}
      className="min-h-11 w-full sm:w-auto"
    />
  )

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void editor.saveDraft()
  }

  if (creation) {
    const defaultCount = form.defaultOptions.length
    const summaryStatus = editor.version === null
      ? 'Borrador nuevo'
      : editor.dirty ? 'Cambios sin guardar' : `Borrador v${editor.version.version}`
    const summaryResponses = `${defaultCount} ${defaultCount === 1 ? 'predeterminada' : 'predeterminadas'}`
    const summaryAudit = form.audit.enabled ? 'Activada' : 'Desactivada'

    return (
      <form
        className="flex min-w-0 flex-col gap-4"
        aria-label={creationFormLabel}
        onSubmit={submit}
        noValidate
      >
        {statusRegion}
        {alertRegion}
        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
          <div className="flex min-w-0 flex-col gap-4">
            <section
              className="flex min-w-0 flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
              aria-labelledby={`${headingId}-general`}
            >
              <CreationSectionHeading number={1} id={`${headingId}-general`} title="Datos generales" />
              {generalFields}
              <div className="grid min-w-0 gap-1 text-xs text-slate-500 sm:grid-cols-2">
                <p className="m-0">El título aparecerá en la bandeja del trabajador.</p>
                <p className="m-0">Elige el área operativa que corresponde al checklist.</p>
              </div>
            </section>

            <section
              className="flex min-w-0 flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
              aria-labelledby={`${headingId}-default-options`}
            >
              <CreationSectionHeading
                number={2}
                id={`${headingId}-default-options`}
                title="Respuestas predeterminadas"
              />
              <p className="m-0 text-sm text-slate-600">
                Se aplican a todas las preguntas que usen la configuración predeterminada.
              </p>
              {defaultOptionsEditor}
            </section>

            <section
              className="flex min-w-0 flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
              aria-labelledby={`${headingId}-questions`}
            >
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                <CreationSectionHeading number={3} id={`${headingId}-questions`} title="Preguntas" />
                <Button
                  type="button"
                  text
                  label="Agregar pregunta"
                  disabled={!editable}
                  onClick={editor.addQuestion}
                />
              </div>
              <p className="m-0 text-sm text-slate-600">
                Cada pregunta puede usar las respuestas predeterminadas o personalizar las suyas.
              </p>
              {questionFieldsets}
            </section>
          </div>

          <aside className="flex min-w-0 flex-col gap-4">
            <section
              className="rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
              aria-labelledby={`${headingId}-summary`}
            >
              <h2 id={`${headingId}-summary`} className="m-0 text-base font-semibold text-slate-950">
                Resumen del checklist
              </h2>
              <dl className="m-0 mt-4 grid min-w-0 gap-3 border-t border-solid border-slate-200 pt-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <dt className="text-sm text-slate-600">Estado</dt>
                  <dd className="m-0 min-w-0 text-right text-sm font-semibold text-slate-950 wrap-anywhere">
                    {summaryStatus}
                  </dd>
                </div>
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <dt className="text-sm text-slate-600">Preguntas</dt>
                  <dd className="m-0 text-right text-sm font-semibold text-slate-950">
                    {form.questions.length}
                  </dd>
                </div>
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <dt className="text-sm text-slate-600">Respuestas</dt>
                  <dd className="m-0 min-w-0 text-right text-sm font-semibold text-slate-950 wrap-anywhere">
                    {summaryResponses}
                  </dd>
                </div>
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <dt className="text-sm text-slate-600">Auditoría</dt>
                  <dd className="m-0 text-right text-sm font-semibold text-slate-950">
                    {summaryAudit}
                  </dd>
                </div>
              </dl>
            </section>

            <section
              className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
              aria-labelledby={`${headingId}-audit`}
            >
              <CreationSectionHeading number={4} id={`${headingId}-audit`} title="Auditoría" />
              <p className="m-0 text-sm text-slate-600">Define si el checklist tendrá puntaje y veredicto.</p>
              {auditFields}
            </section>

            {creationSidebar?.(renderState)}
          </aside>
        </div>

        <section
          className="rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
          aria-labelledby={`${headingId}-actions`}
        >
          <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <h2 id={`${headingId}-actions`} className="m-0 text-base font-semibold text-slate-950">
                Guardar y publicar
              </h2>
              <p className="m-0 mt-1 text-sm text-slate-600">
                Guardar y publicar son acciones separadas: se publica la última versión guardada.
              </p>
            </div>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              {creationAction?.(renderState)}
              {saveButton}
            </div>
          </div>
        </section>
      </form>
    )
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      aria-labelledby={headingId}
      onSubmit={submit}
      noValidate
    >
      <div className="min-w-0">
        <h2 id={headingId} className="m-0 text-xl font-semibold tracking-tight text-slate-950 wrap-anywhere">
          Borrador de checklist versionada
        </h2>
        <p className="m-0 mt-1 text-sm text-slate-600">
          Edita el título, las preguntas y las respuestas. Guardar crea o actualiza el borrador versionado.
        </p>
      </div>
      {statusRegion}
      {alertRegion}
      {generalFields}
      {defaultOptionsEditor}
      <section className="flex min-w-0 flex-col gap-3" aria-labelledby={`${headingId}-questions`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${headingId}-questions`} className="m-0 text-lg font-semibold text-slate-950">Preguntas</h3>
          <Button type="button" text label="Agregar pregunta" disabled={!editable} onClick={editor.addQuestion} />
        </div>
        {questionFieldsets}
      </section>
      {auditFields}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {saveButton}
      </div>
      {publishControl ? (
        <section
          className="flex min-w-0 flex-col gap-3 border-t border-solid border-slate-200 pt-4"
          aria-label="Publicación"
        >
          {publishControl(renderState)}
        </section>
      ) : (
        <p className="m-0 text-sm text-slate-600">La publicación de esta versión todavía no está disponible.</p>
      )}
    </form>
  )
}
