import { Button } from 'primereact/button'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import type {
  VersionedTemplatesClient,
  VersionedTemplatesFailureReason,
} from '../api/versionedTemplatesClient'
import {
  useVersionedTemplatesPanel,
  type VersionedTemplatesPanelOpenFailure,
  type VersionedTemplatesPublishNotice,
} from '../hooks/useVersionedTemplatesPanel'
import { VersionedTemplateEditor } from './VersionedTemplateEditor'

export type VersionedTemplatesPanelProps = {
  readonly client: VersionedTemplatesClient
}

function listErrorText(reason: VersionedTemplatesFailureReason | null): string {
  if (reason === 'unauthorized') return 'No tienes permiso para administrar plantillas versionadas.'
  if (reason === 'unsupported') {
    return 'La administración de plantillas versionadas no está disponible en este proyecto.'
  }
  return 'No pudimos cargar las versiones de checklist. Actualiza la lista para reintentar.'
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

function publishNoticeText(notice: VersionedTemplatesPublishNotice): string {
  if (notice.kind === 'published') return `Versión v${notice.version} publicada.`
  if (notice.kind === 'failure') {
    if (notice.reason === 'unauthorized') return 'No tienes permiso para publicar plantillas versionadas.'
    if (notice.reason === 'unsupported') {
      return 'La publicación versionada no está disponible para esta versión.'
    }
    return 'El servidor rechazó los datos de la versión. Revisa la configuración antes de intentar publicar.'
  }
  if (notice.kind === 'stale') {
    if (notice.resolution === 'retryable') {
      return 'No se publicó la versión: cambió el borrador o ya no estaba vigente. La lista ya está actualizada; puedes reintentar manualmente.'
    }
    if (notice.resolution === 'changed') {
      return 'No se publicó la versión y el borrador cambió. Actualizamos la lista; abre el borrador actualizado antes de reintentar.'
    }
    if (notice.resolution === 'already-published') {
      return 'La versión ya figura como publicada. Actualizamos la lista.'
    }
    if (notice.resolution === 'missing') {
      return 'La versión ya no está en la lista actualizada. Revisa el estado actual.'
    }
    return 'No pudimos confirmar el estado actualizado. Actualiza la lista antes de reintentar.'
  }
  if (notice.resolution === 'retryable') {
    return 'No pudimos confirmar la publicación; la versión sigue como borrador. Actualizamos la lista; puedes reintentar manualmente.'
  }
  if (notice.resolution === 'changed') {
    return 'No pudimos confirmar la publicación y el borrador cambió. Actualizamos la lista; abre el borrador actualizado antes de reintentar.'
  }
  if (notice.resolution === 'missing') {
    return 'No pudimos confirmar la publicación y la versión no aparece en la lista actualizada. Revisa el estado actual.'
  }
  return 'No pudimos confirmar la publicación ni actualizar la lista. Actualiza la lista antes de reintentar.'
}

export function VersionedTemplatesPanel({ client }: VersionedTemplatesPanelProps) {
  const panel = useVersionedTemplatesPanel(client)
  const publishing = panel.publishStatus !== 'idle'
  const busy = panel.refreshing || publishing || panel.openingId !== null
  const editorLocked = publishing || panel.refreshing || panel.requiresRefresh
  const refreshDisabled = panel.load === 'loading' || busy
  const newDisabled = panel.load !== 'ready' || busy || panel.requiresRefresh
  const editDisabled = panel.load !== 'ready' || busy || panel.requiresRefresh
  const notice = panel.publishNotice ? publishNoticeText(panel.publishNotice) : null

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      aria-labelledby="versioned-templates-heading"
    >
      <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1
            id="versioned-templates-heading"
            className="m-0 text-xl font-semibold tracking-tight text-slate-950 wrap-anywhere"
          >
            Plantillas versionadas
          </h1>
          <p className="m-0 mt-1 text-sm text-slate-600">
            Administra versiones con respuestas configurables (v2). Las versiones v1 se muestran solo para consulta.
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
            label="Nuevo borrador v2"
            disabled={newDisabled}
            onClick={panel.openNew}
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
          {panel.versions.length === 0 ? (
            <p
              className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
            >
              No hay versiones de checklist registradas.
            </p>
          ) : (
            <ul className="m-0 flex min-w-0 list-none flex-col gap-3 p-0" aria-label="Versiones de checklist">
              {panel.versions.map((entry) => {
                const draft = entry.answerSchema === 2 && entry.publishedAt === null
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
                  </li>
                )
              })}
            </ul>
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
              disabled={publishing || panel.refreshing || panel.requiresRefresh}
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
    </section>
  )
}
