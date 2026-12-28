import { Button } from 'primereact/button'
import { useEffect, useId, useRef } from 'react'
import { Link, useNavigate } from 'react-router'
import type { VersionedTemplatesClient } from '../api/versionedTemplatesClient'
import { useVersionedTemplatesPanel } from '../hooks/useVersionedTemplatesPanel'
import { CHECKLISTS_PATH } from '../model/templateNavigation'
import { VersionedTemplateEditor, type VersionedTemplateEditorRenderState } from './VersionedTemplateEditor'
import { listErrorText, publishNoticeText } from './versionedTemplateMessages'

export type VersionedTemplateCreationProps = {
  readonly client: VersionedTemplatesClient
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

export function VersionedTemplateCreation({ client }: VersionedTemplateCreationProps) {
  const panel = useVersionedTemplatesPanel(client)
  const navigate = useNavigate()
  const publicationId = useId()
  const started = useRef(false)
  const {
    load,
    loadReason,
    editing,
    editorKey,
    publishStatus,
    publishNotice,
    requiresRefresh,
    refreshing,
    refreshFailed,
    refresh,
    publish,
    onVersionUpdated,
    openNew,
  } = panel

  useEffect(() => {
    if (started.current || load !== 'ready' || requiresRefresh) return
    started.current = true
    openNew()
  }, [load, requiresRefresh, openNew])

  const publishing = publishStatus !== 'idle'
  const busy = refreshing || publishing
  const editorLocked = publishing || refreshing || requiresRefresh
  const refreshDisabled = load === 'loading' || busy
  const refreshNeeded = requiresRefresh || refreshFailed
  const notice = publishNotice ? publishNoticeText(publishNotice) : null
  const refreshButton = (
    <Button
      type="button"
      outlined
      label={refreshing ? 'Actualizando…' : 'Actualizar lista'}
      disabled={refreshDisabled}
      onClick={() => void refresh()}
      className="min-h-11 w-full sm:w-auto"
    />
  )

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Link
        to={CHECKLISTS_PATH}
        className="inline-flex min-h-11 w-fit max-w-full items-center gap-2 rounded-xl pr-3 text-sm font-semibold text-blue-700 no-underline hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        <span aria-hidden="true" className="pi pi-arrow-left" /> Volver a checklists
      </Link>

      <header className="rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
          Nueva plantilla
        </span>
        <h1 className="m-0 mt-3 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
          Crear checklist
        </h1>
        <p className="m-0 mt-1 text-sm text-slate-600">
          Define el título, las respuestas y las preguntas. Guarda el borrador y publícalo cuando esté listo.
        </p>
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
          {refreshFailed && (
            <p className="m-0 wrap-anywhere">No pudimos actualizar la lista. Reintenta antes de continuar.</p>
          )}
          {refreshButton}
        </div>
      )}

      {load === 'ready' && editing !== null && (
        <VersionedTemplateEditor
          key={editorKey ?? 'new'}
          client={client}
          initial={{ kind: 'new' }}
          locked={editorLocked}
          variant="creation"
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
                    {refreshButton}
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

      {load === 'ready' && refreshFailed && (
        <div
          role="alert"
          className="rounded-2xl border border-solid border-red-200 bg-red-50 p-4 text-sm text-red-950"
        >
          <p className="m-0 wrap-anywhere">No pudimos actualizar la lista. Reintenta antes de continuar.</p>
        </div>
      )}
    </div>
  )
}
