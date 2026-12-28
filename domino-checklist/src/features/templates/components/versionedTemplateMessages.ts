import type { VersionedTemplatesFailureReason } from '../api/versionedTemplatesClient'
import type { VersionedTemplatesPublishNotice } from '../hooks/useVersionedTemplatesPanel'

export function listErrorText(reason: VersionedTemplatesFailureReason | null): string {
  if (reason === 'unauthorized') return 'No tienes permiso para administrar plantillas versionadas.'
  if (reason === 'unsupported') {
    return 'La administración de plantillas versionadas no está disponible en este proyecto.'
  }
  return 'No pudimos cargar las versiones de checklist. Actualiza la lista para reintentar.'
}

export function publishNoticeText(notice: VersionedTemplatesPublishNotice): string {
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
