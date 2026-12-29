import { Button } from 'primereact/button'
import { useEffect, useId, useRef } from 'react'
import { Link, useNavigate } from 'react-router'
import type { VersionedTemplatesClient } from '../api/versionedTemplatesClient'
import { useVersionedTemplatesPanel } from '../hooks/useVersionedTemplatesPanel'
import { CHECKLISTS_PATH } from '../model/templateNavigation'
import { isDraftV2Metadata } from '../model/versionedTemplatesAdmin'
import { TemplateLifecycleConfirmation } from './TemplateLifecycleConfirmation'
import { VersionedTemplateEditor, type VersionedTemplateEditorRenderState } from './VersionedTemplateEditor'
import {
  draftLookupAlertText,
  draftOpenFailureText,
  lifecycleNoticeText,
  listErrorText,
  publishNoticeText,
} from './versionedTemplateMessages'

export type VersionedTemplateCreationProps = {
  readonly client: VersionedTemplatesClient
  readonly draftId?: string | null
}

function creationPublicationHint(
  state: VersionedTemplateEditorRenderState,
  requiresRefresh: boolean,
): string {
  const version = state.version
  if (version === null) return 'Guarda el borrador antes de publicar.'
  if (state.dirty) return 'Guarda los cambios del borrador antes de publicar.'
  if (requiresRefresh) return 'Actualiza la lista antes de reintentar la publicación.'
  if (state.blocked !== null) return 'Resuelve el estado del borrador antes de publicar.'
  if (!state.publishReady) return 'Guarda los cambios del borrador antes de publicar.'
  return `Se publicará la versión guardada v${version.version}.`
}

export function VersionedTemplateCreation({
  client,
  draftId = null,
}: VersionedTemplateCreationProps) {
  const panel = useVersionedTemplatesPanel(client, { allowDraftDeleteWhileEditing: true })
  const navigate = useNavigate()
  const publicationId = useId()
  const started = useRef(false)
  const attemptedDraft = useRef<string | null>(null)
  const targetDraftId = draftId !== null && draftId.trim() !== '' ? draftId : null
  const draftMode = targetDraftId !== null
  const {
    versions,
    load,
    loadReason,
    editing,
    editorKey,
    openingId,
    openFailure,
    publishStatus,
    publishNotice,
    lifecycleStatus,
    lifecycleNotice,
    confirmation,
    requiresRefresh,
    refreshing,
    refreshFailed,
    refresh,
    publish,
    requestDelete,
    cancelConfirmation,
    confirmLifecycle,
    onVersionUpdated,
    openNew,
    openDraft,
  } = panel

  useEffect(() => {
    if (draftMode || started.current || load !== 'ready' || requiresRefresh) return
    started.current = true
    openNew()
  }, [draftMode, load, requiresRefresh, openNew])

  useEffect(() => {
    if (targetDraftId === null) return
    if (load !== 'ready' || refreshing || requiresRefresh) return
    if (publishStatus !== 'idle' || publishNotice !== null) return
    if (editing !== null || openingId !== null || openFailure !== null) return
    if (attemptedDraft.current === targetDraftId) return
    const entry = versions.find((row) => row.id === targetDraftId)
    if (!entry || !isDraftV2Metadata(entry)) return
    attemptedDraft.current = targetDraftId
    void openDraft(entry)
  }, [
    targetDraftId,
    load,
    refreshing,
    requiresRefresh,
    publishStatus,
    publishNotice,
    editing,
    openingId,
    openFailure,
    versions,
    openDraft,
  ])

  useEffect(() => {
    if (lifecycleNotice?.kind !== 'deleted') return
    navigate(CHECKLISTS_PATH, { replace: true })
  }, [lifecycleNotice, navigate])

  const targetEntry = targetDraftId === null
    ? undefined
    : versions.find((row) => row.id === targetDraftId)
  const draftEditingVersion = targetDraftId !== null
    && editing !== null
    && editing.kind === 'draft'
    && editing.version.id === targetDraftId
    ? editing.version
    : null
  const draftDeleteAvailable = draftEditingVersion !== null
    && targetEntry !== undefined
    && isDraftV2Metadata(targetEntry)
  const showNewEditor = targetDraftId === null && editing !== null
  const showEditor = showNewEditor || draftEditingVersion !== null
  const publishing = publishStatus !== 'idle'
  const lifecycleBusy = lifecycleStatus !== 'idle'
  const confirming = confirmation !== null
  const busy = refreshing || publishing || lifecycleBusy || confirming
  const editorLocked = publishing || refreshing || requiresRefresh || lifecycleBusy || confirming
  const deleteDisabled = load !== 'ready' || busy || requiresRefresh
  const refreshDisabled = load === 'loading' || busy
  const refreshNeeded = requiresRefresh || refreshFailed
  const notice = publishNotice ? publishNoticeText(publishNotice) : null
  const lifecycleSuccess = lifecycleNotice?.kind === 'deleted'
  const lifecycleText = lifecycleNotice ? lifecycleNoticeText(lifecycleNotice) : null
  const draftOpening = targetDraftId !== null
    && load === 'ready'
    && draftEditingVersion === null
    && targetEntry !== undefined
    && isDraftV2Metadata(targetEntry)
    && openFailure === null
    && publishNotice === null
    && !requiresRefresh
    && !refreshing

  function handleRefresh() {
    void refresh()
  }

  function handleDraftRefresh() {
    attemptedDraft.current = null
    void refresh()
  }

  function retryDraftOpen() {
    if (targetDraftId === null || load !== 'ready' || requiresRefresh || refreshing
      || publishStatus !== 'idle') {
      return
    }
    const entry = versions.find((row) => row.id === targetDraftId)
    if (!entry || !isDraftV2Metadata(entry)) return
    attemptedDraft.current = targetDraftId
    void openDraft(entry)
  }

  const refreshButtonProps = {
    type: 'button' as const,
    outlined: true,
    label: refreshing ? 'Actualizando…' : 'Actualizar lista',
    disabled: refreshDisabled,
    className: 'min-h-11 w-full sm:w-auto',
  }

  const refreshFailedMessage = refreshFailed
    ? (
        <p className="m-0 wrap-anywhere">
          No pudimos actualizar la lista. Reintenta antes de continuar.
        </p>
      )
    : null

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Link
        to={CHECKLISTS_PATH}
        className="inline-flex min-h-11 w-fit max-w-full items-center gap-2 rounded-xl pr-3 text-sm font-semibold text-blue-700 no-underline hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        <span aria-hidden="true" className="pi pi-arrow-left" /> Volver a checklists
      </Link>

      <header className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0">
          <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
            {draftMode ? 'Editar borrador' : 'Nueva plantilla'}
          </span>
          <h1 className="m-0 mt-3 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            {draftMode ? 'Editar checklist' : 'Crear checklist'}
          </h1>
          <p className="m-0 mt-1 text-sm text-slate-600">
            {draftMode
              ? 'Ajusta el título, las respuestas y las preguntas. Guarda el borrador y publícalo cuando esté listo.'
              : 'Define el título, las respuestas y las preguntas. Guarda el borrador y publícalo cuando esté listo.'}
          </p>
        </div>
        {draftDeleteAvailable && (
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button
              type="button"
              outlined
              severity="danger"
              label="Eliminar borrador"
              disabled={deleteDisabled}
              onClick={() => {
                if (deleteDisabled || targetDraftId === null) return
                requestDelete(targetDraftId)
              }}
              className="min-h-11 w-full sm:w-auto"
            />
          </div>
        )}
      </header>

      {load === 'loading' && (
        <p
          role="status"
          className="m-0 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm"
        >
          Cargando versiones…
        </p>
      )}

      {load === 'error' && (
        <div
          role="alert"
          className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950"
        >
          <p className="m-0 wrap-anywhere">{listErrorText(loadReason)}</p>
          {refreshFailedMessage}
          <Button
            {...refreshButtonProps}
            onClick={draftMode ? handleDraftRefresh : handleRefresh}
          />
        </div>
      )}

      {load === 'ready' && draftMode && draftEditingVersion === null && publishNotice === null && (
        targetEntry === undefined ? (
          <div
            role="alert"
            className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950"
          >
            <p className="m-0 wrap-anywhere">{draftLookupAlertText('missing')}</p>
            {refreshFailedMessage}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button {...refreshButtonProps} onClick={handleDraftRefresh} />
            </div>
          </div>
        ) : !isDraftV2Metadata(targetEntry) ? (
          <div
            role="alert"
            className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950"
          >
            <p className="m-0 wrap-anywhere">{draftLookupAlertText('not-draft')}</p>
            {refreshFailedMessage}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button {...refreshButtonProps} onClick={handleDraftRefresh} />
            </div>
          </div>
        ) : openFailure !== null ? (
          <div
            role="alert"
            className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950"
          >
            <p className="m-0 wrap-anywhere">{draftOpenFailureText(openFailure)}</p>
            {refreshFailedMessage}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {openFailure === 'stale' ? (
                <Button {...refreshButtonProps} onClick={handleDraftRefresh} />
              ) : (
                <>
                  <Button
                    type="button"
                    label="Reintentar"
                    disabled={busy}
                    onClick={retryDraftOpen}
                    className="min-h-11 w-full sm:w-auto"
                  />
                  <Button {...refreshButtonProps} onClick={handleDraftRefresh} />
                </>
              )}
            </div>
          </div>
        ) : requiresRefresh ? (
          <div
            role="alert"
            className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950"
          >
            <p className="m-0 wrap-anywhere">{draftOpenFailureText('stale')}</p>
            {refreshFailedMessage}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button {...refreshButtonProps} onClick={handleDraftRefresh} />
            </div>
          </div>
        ) : draftOpening ? (
          <p
            role="status"
            className="m-0 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm"
          >
            Abriendo borrador…
          </p>
        ) : null
      )}

      {load === 'ready' && showEditor && (
        <VersionedTemplateEditor
          key={draftEditingVersion !== null ? editorKey ?? 'draft' : editorKey ?? 'new'}
          client={client}
          initial={draftEditingVersion !== null
            ? { kind: 'draft', version: draftEditingVersion }
            : { kind: 'new' }}
          locked={editorLocked}
          variant="creation"
          creationFormLabel={draftMode ? 'Editar checklist' : 'Crear checklist'}
          onVersionUpdated={onVersionUpdated}
          onReloadToList={() => navigate(CHECKLISTS_PATH)}
          creationAction={(state) => {
            const publishDisabled = !state.publishReady
              || publishing
              || refreshing
              || requiresRefresh
              || load !== 'ready'
            const label = publishStatus === 'publishing'
              ? 'Publicando…'
              : publishStatus === 'reconciling'
                ? 'Confirmando publicación…'
                : 'Publicar versión'
            return (
              <Button
                type="button"
                label={label}
                disabled={publishDisabled}
                onClick={() => {
                  if (state.version !== null) void publish(state.version)
                }}
                className="min-h-11 w-full sm:w-auto"
              />
            )
          }}
          creationSidebar={(state) => {
            const busyText = publishStatus === 'publishing'
              ? 'Publicando versión…'
              : publishStatus === 'reconciling'
                ? 'Confirmando publicación en la lista…'
                : refreshing ? 'Actualizando lista…' : ''
            const hint = creationPublicationHint(state, requiresRefresh)
            return (
              <section
                className="flex min-w-0 flex-col gap-3 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
                aria-labelledby={publicationId}
              >
                <h2 id={publicationId} className="m-0 text-base font-semibold text-slate-950">
                  Publicación
                </h2>
                <p className="m-0 text-sm text-slate-600">
                  Guardar crea o actualiza el borrador. Publicar lo deja disponible para asignar.
                </p>
                {busyText !== '' && (
                  <p
                    role="status"
                    className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
                  >
                    {busyText}
                  </p>
                )}
                <p className="m-0 rounded-xl border border-solid border-blue-200 bg-blue-50 p-3 text-xs font-semibold text-blue-950">
                  {hint}
                </p>
                {refreshNeeded && (
                  <div className="flex min-w-0 flex-col gap-2">
                    <Button {...refreshButtonProps} onClick={handleRefresh} />
                    <p className="m-0 text-xs text-slate-600">
                      Actualiza la lista autoritativa antes de reintentar.
                    </p>
                  </div>
                )}
              </section>
            )
          }}
        />
      )}

      {notice !== null && (
        <div
          role={publishNotice?.kind === 'published' ? 'status' : 'alert'}
          className={publishNotice?.kind === 'published'
            ? 'rounded-2xl border border-solid border-green-200 bg-green-50 p-4 text-sm text-green-950'
            : 'rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950'}
        >
          <p className="m-0 wrap-anywhere">{notice}</p>
        </div>
      )}

      {load === 'ready' && refreshFailed && (!draftMode || showEditor) && (
        <div
          role="alert"
          className="rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950"
        >
          <p className="m-0 wrap-anywhere">No pudimos actualizar la lista. Reintenta antes de continuar.</p>
        </div>
      )}

      {lifecycleText !== null && (
        <div
          role={lifecycleSuccess ? 'status' : 'alert'}
          className={lifecycleSuccess
            ? 'rounded-2xl border border-solid border-green-200 bg-green-50 p-4 text-sm text-green-950'
            : 'rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950'}
        >
          <p className="m-0 wrap-anywhere">{lifecycleText}</p>
        </div>
      )}

      {confirmation !== null && (
        <TemplateLifecycleConfirmation
          target={confirmation}
          status={lifecycleStatus}
          onCancel={cancelConfirmation}
          onConfirm={() => void confirmLifecycle()}
        />
      )}
    </div>
  )
}
