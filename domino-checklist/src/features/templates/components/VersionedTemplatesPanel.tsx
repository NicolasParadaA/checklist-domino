import { Button } from 'primereact/button'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type { VersionedTemplatesClient } from '../api/versionedTemplatesClient'
import {
  useVersionedTemplatesPanel,
  type VersionedTemplatesPanelOpenFailure,
} from '../hooks/useVersionedTemplatesPanel'
import { CHECKLIST_CREATION_PATH } from '../model/templateNavigation'
import {
  archiveTargetForTemplate,
  deleteTargetForMetadata,
  groupLifecycleMetadata,
  visibleLifecycleGroups,
} from '../model/versionedTemplatesAdmin'
import { TemplateLifecycleConfirmation } from './TemplateLifecycleConfirmation'
import { VersionedTemplateEditor } from './VersionedTemplateEditor'
import { lifecycleNoticeText, listErrorText, publishNoticeText } from './versionedTemplateMessages'

export type VersionedTemplatesPanelProps = {
  readonly client: VersionedTemplatesClient
}

function openFailureText(failure: VersionedTemplatesPanelOpenFailure): string {
  if (failure === 'unauthorized') return 'No tienes permiso para administrar plantillas versionadas.'
  if (failure === 'unsupported') {
    return 'La administración de plantillas versionadas no está disponible en este proyecto.'
  }
  if (failure === 'stale') {
    return 'La lista estaba desactualizada. Actualiza la lista y abre el borrador actualizado.'
  }
  return 'No pudimos leer el borrador seleccionado. Actualiza la lista antes de intentarlo de nuevo.'
}

export function VersionedTemplatesPanel({ client }: VersionedTemplatesPanelProps) {
  const panel = useVersionedTemplatesPanel(client, { listMode: 'lifecycle' })
  const navigate = useNavigate()
  const [showArchived, setShowArchived] = useState(false)
  const groups = groupLifecycleMetadata(panel.versions)
  const visibleGroups = visibleLifecycleGroups(groups, showArchived)
  const archivedCount = groups.filter((group) => group.archivedAt !== null).length
  const publishing = panel.publishStatus !== 'idle'
  const lifecycleBusy = panel.lifecycleStatus !== 'idle'
  const confirming = panel.confirmation !== null
  const busy = panel.refreshing || publishing || panel.openingId !== null || lifecycleBusy || confirming
  const editorLocked = publishing || panel.refreshing || panel.requiresRefresh || lifecycleBusy || confirming
  const refreshDisabled = panel.load === 'loading' || busy
  const newDisabled = panel.load !== 'ready' || busy || panel.requiresRefresh
  const editDisabled = panel.load !== 'ready' || busy || panel.requiresRefresh
  const lifecycleDisabled = panel.load !== 'ready' || busy || panel.requiresRefresh
    || panel.editing !== null
  const notice = panel.publishNotice ? publishNoticeText(panel.publishNotice) : null
  const lifecycleNotice = panel.lifecycleNotice ? lifecycleNoticeText(panel.lifecycleNotice) : null
  const lifecycleSuccess = panel.lifecycleNotice?.kind === 'archived'
    || panel.lifecycleNotice?.kind === 'deleted'

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      aria-labelledby="versioned-templates-heading"
    >
      <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1
            id="versioned-templates-heading"
            tabIndex={-1}
            className="m-0 rounded text-xl font-semibold tracking-tight text-slate-950 wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            Plantillas versionadas
          </h1>
          <p className="m-0 mt-1 text-sm text-slate-600">
            Administra versiones con respuestas configurables (v2). Las versiones v1 se muestran solo para consulta.
          </p>
          <p className="m-0 mt-1 text-sm text-slate-600">
            Archiva una checklist publicada para retirarla de nuevas asignaciones o elimina un borrador v2 que nunca se publicó.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            type="button"
            outlined
            label={panel.refreshing ? 'Actualizando…' : 'Actualizar lista'}
            disabled={refreshDisabled}
            onClick={() => void panel.refresh()}
            className="min-h-11 w-full sm:w-auto"
          />
          <Button
            type="button"
            label="+ Nueva plantilla"
            disabled={newDisabled}
            onClick={() => navigate(CHECKLIST_CREATION_PATH)}
            className="min-h-11 w-full sm:w-auto"
          />
        </div>
      </header>

      {panel.load === 'loading' && (
        <p
          role="status"
          className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
        >
          Cargando versiones…
        </p>
      )}

      {panel.load === 'error' && (
        <div
          role="alert"
          className="flex min-w-0 flex-col gap-2 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950"
        >
          <p className="m-0 wrap-anywhere">{listErrorText(panel.loadReason)}</p>
        </div>
      )}

      {panel.load === 'ready' && (
        <div className="flex min-w-0 flex-col gap-3">
          {panel.versions.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-800">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
                    checked={showArchived}
                    disabled={busy}
                    onChange={(event) => setShowArchived(event.target.checked)}
                  />
                  Ver archivadas
                </label>
                {archivedCount > 0 && (
                  <span className="text-sm text-slate-600">
                    {`${archivedCount} ${archivedCount === 1 ? 'archivada' : 'archivadas'}`}
                  </span>
                )}
              </div>
              {panel.requiresRefresh && (
                <p className="m-0 text-sm font-medium text-amber-900">
                  Actualiza la lista antes de archivar o eliminar borradores.
                </p>
              )}
            </div>
          )}

          {panel.versions.length === 0 ? (
            <p
              className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
            >
              No hay versiones de checklist registradas.
            </p>
          ) : visibleGroups.length === 0 ? (
            <p
              className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
            >
              No hay checklists activas. Activa «Ver archivadas» para consultar las archivadas.
            </p>
          ) : (
            <div className="flex min-w-0 flex-col gap-3">
              {visibleGroups.map((group) => {
                const archiveTarget = archiveTargetForTemplate(group.rows, group.templateId)
                const archived = group.archivedAt !== null
                const headingId = `template-${group.templateId}`
                return (
                  <section
                    key={group.templateId}
                    aria-labelledby={headingId}
                    className="flex min-w-0 flex-col gap-3 rounded-xl border border-solid border-slate-200 p-3 sm:p-4"
                  >
                    <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <h2
                            id={headingId}
                            className="m-0 text-lg font-semibold text-slate-950 wrap-anywhere"
                          >
                            {group.title}
                          </h2>
                          {archived && (
                            <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
                              Archivada
                            </span>
                          )}
                        </div>
                        <p className="m-0 mt-1 text-sm text-slate-600">
                          {`${AREA_LABELS[group.rows[0].area]} · ${group.rows.length} ${group.rows.length === 1 ? 'versión' : 'versiones'}`}
                        </p>
                        {archived && (
                          <p className="m-0 mt-1 text-sm text-slate-600">
                            Checklist archivada: no se ofrece para nuevas asignaciones. Las asignaciones existentes, el historial y el mantenimiento de borradores se conservan.
                          </p>
                        )}
                      </div>
                      {archiveTarget !== null && (
                        <Button
                          type="button"
                          outlined
                          label="Archivar checklist"
                          disabled={lifecycleDisabled}
                          onClick={() => panel.requestArchive(group.templateId)}
                          className="min-h-11 w-full sm:w-auto"
                        />
                      )}
                    </header>
                    <ul
                      className="m-0 flex min-w-0 list-none flex-col gap-3 p-0"
                      aria-label={`Versiones de ${group.title}`}
                    >
                      {group.rows.map((entry) => {
                        const draft = entry.answerSchema === 2 && entry.publishedAt === null
                        const deleteTarget = deleteTargetForMetadata(entry)
                        return (
                          <li
                            key={entry.id}
                            className="flex min-w-0 flex-col gap-3 rounded-xl border border-solid border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                          >
                            <div className="min-w-0">
                              <h3 className="m-0 text-base font-semibold text-slate-950 wrap-anywhere">{entry.title}</h3>
                              <p className="m-0 mt-1 text-sm text-slate-600">
                                {`Versión v${entry.version} · ${AREA_LABELS[entry.area]}`}
                              </p>
                              <p className="m-0 mt-1 text-sm text-slate-700">
                                <span>{entry.answerSchema === 2 ? 'Esquema v2' : 'Esquema v1'}</span>
                                {' · '}
                                <span>
                                  {entry.publishedAt !== null
                                    ? entry.answerSchema === 1 ? 'Publicada (solo lectura)' : 'Publicada'
                                    : entry.answerSchema === 1 ? 'Borrador v1 (solo lectura)' : 'Borrador'}
                                </span>
                              </p>
                              {entry.answerSchema === 1 && (
                                <p className="m-0 mt-1 text-sm text-slate-600">
                                  Solo lectura: las versiones v1 no se editan ni publican desde este panel.
                                </p>
                              )}
                              {entry.answerSchema === 2 && entry.publishedAt !== null && (
                                <p className="m-0 mt-1 text-sm text-slate-600">Versión publicada: solo lectura.</p>
                              )}
                            </div>
                            {(draft || deleteTarget !== null) && (
                              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                                {draft && (
                                  <Button
                                    type="button"
                                    outlined
                                    label={panel.openingId === entry.id ? 'Abriendo…' : 'Editar borrador'}
                                    disabled={editDisabled}
                                    onClick={() => void panel.openDraft(entry)}
                                    className="min-h-11 w-full sm:w-auto"
                                  />
                                )}
                                {deleteTarget !== null && (
                                  <Button
                                    type="button"
                                    outlined
                                    severity="danger"
                                    label="Eliminar borrador"
                                    disabled={lifecycleDisabled}
                                    onClick={() => panel.requestDelete(entry.id)}
                                    className="min-h-11 w-full sm:w-auto"
                                  />
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
            </div>
          )}

          {panel.editing !== null && (
            <p className="m-0 text-sm text-slate-600">
              Cierra el editor para archivar checklists o eliminar borradores.
            </p>
          )}
        </div>
      )}

      {panel.refreshFailed && panel.load === 'ready' && (
        <div
          role="alert"
          className="flex min-w-0 flex-col gap-2 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950"
        >
          <p className="m-0 wrap-anywhere">No pudimos actualizar la lista. Reintenta antes de continuar.</p>
        </div>
      )}

      {panel.openFailure !== null && (
        <div
          role="alert"
          className="flex min-w-0 flex-col gap-2 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950"
        >
          <p className="m-0 wrap-anywhere">{openFailureText(panel.openFailure)}</p>
        </div>
      )}

      {panel.editing !== null && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex justify-end">
            <Button
              type="button"
              text
              label="Cerrar editor"
              disabled={publishing || panel.refreshing || panel.requiresRefresh || lifecycleBusy || confirming}
              onClick={panel.closeEditor}
              className="min-h-11 w-full sm:w-auto"
            />
          </div>
          <VersionedTemplateEditor
            key={panel.editorKey ?? 'editor'}
            client={client}
            initial={panel.editing.kind === 'new'
              ? { kind: 'new' }
              : { kind: 'draft', version: panel.editing.version }}
            locked={editorLocked}
            onVersionUpdated={panel.onVersionUpdated}
            onReloadToList={() => {
              panel.closeEditor()
              void panel.refresh()
            }}
            publishControl={(state) => {
              const busyText = panel.publishStatus === 'publishing'
                ? 'Publicando versión…'
                : panel.publishStatus === 'reconciling'
                  ? 'Confirmando publicación en la lista…'
                  : panel.refreshing ? 'Actualizando lista…' : ''
              const publishDisabled = !state.publishReady
                || publishing
                || panel.refreshing
                || panel.requiresRefresh
                || lifecycleBusy
                || confirming
                || panel.load !== 'ready'
              const hint = state.version === null
                ? 'Guarda el borrador antes de publicar.'
                : state.dirty
                  ? 'Guarda los cambios del borrador antes de publicar.'
                  : panel.requiresRefresh
                    ? 'Actualiza la lista antes de reintentar la publicación.'
                    : state.blocked !== null
                      ? 'Resuelve el estado del borrador antes de publicar.'
                      : !state.publishReady
                        ? 'Guarda los cambios del borrador antes de publicar.'
                        : `Se publicará la versión guardada v${state.version.version}.`
              return (
                <>
                  <div className="min-w-0">
                    <h3 className="m-0 text-lg font-semibold text-slate-950">Publicación</h3>
                    <p className="m-0 mt-1 text-sm text-slate-600">
                      Guardar y publicar son acciones separadas: se publica la última versión guardada.
                    </p>
                  </div>
                  {busyText !== '' && (
                    <p
                      role="status"
                      className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
                    >
                      {busyText}
                    </p>
                  )}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Button
                      type="button"
                      label={panel.publishStatus === 'publishing'
                        ? 'Publicando…'
                        : panel.publishStatus === 'reconciling'
                          ? 'Confirmando publicación…'
                          : 'Publicar versión'}
                      disabled={publishDisabled}
                      onClick={() => {
                        if (state.version !== null) void panel.publish(state.version)
                      }}
                      className="min-h-11 w-full sm:w-auto"
                    />
                  </div>
                  <p className="m-0 text-sm text-slate-600">{hint}</p>
                </>
              )
            }}
          />
        </div>
      )}

      {notice !== null && (
        <div
          role={panel.publishNotice?.kind === 'published' ? 'status' : 'alert'}
          className={panel.publishNotice?.kind === 'published'
            ? 'rounded-xl border border-solid border-green-200 bg-green-50 p-3 text-sm text-green-950'
            : 'rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950'}
        >
          <p className="m-0 wrap-anywhere">{notice}</p>
        </div>
      )}

      {lifecycleNotice !== null && (
        <div
          role={lifecycleSuccess ? 'status' : 'alert'}
          className={lifecycleSuccess
            ? 'rounded-xl border border-solid border-green-200 bg-green-50 p-3 text-sm text-green-950'
            : 'rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-950'}
        >
          <p className="m-0 wrap-anywhere">{lifecycleNotice}</p>
        </div>
      )}

      {panel.confirmation !== null && (
        <TemplateLifecycleConfirmation
          target={panel.confirmation}
          status={panel.lifecycleStatus}
          onCancel={panel.cancelConfirmation}
          onConfirm={() => void panel.confirmLifecycle()}
        />
      )}
    </section>
  )
}
