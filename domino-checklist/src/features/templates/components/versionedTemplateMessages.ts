import type { VersionedTemplatesFailureReason } from '../api/versionedTemplatesClient'
import type {
  VersionedTemplatesPanelLifecycleNotice,
  VersionedTemplatesPanelOpenFailure,
  VersionedTemplatesPublishNotice,
} from '../hooks/useVersionedTemplatesPanel'

export function listErrorText(reason: VersionedTemplatesFailureReason | null): string {
  if (reason === 'unauthorized') return 'No tienes permiso para administrar plantillas versionadas.'
  if (reason === 'unsupported') {
    return 'La administración de plantillas versionadas no está disponible en este proyecto.'
  }
  return 'No pudimos cargar las versiones de checklist. Actualiza la lista para reintentar.'
}

export function draftOpenFailureText(failure: VersionedTemplatesPanelOpenFailure): string {
  if (failure === 'unauthorized') return 'No tienes permiso para administrar plantillas versionadas.'
  if (failure === 'unsupported') {
    return 'La administración de plantillas versionadas no está disponible en este proyecto.'
  }
  if (failure === 'stale') {
    return 'La lista estaba desactualizada. Actualiza la lista y abre el borrador actualizado.'
  }
  return 'No pudimos leer el borrador seleccionado. Actualiza la lista antes de intentarlo de nuevo.'
}

export function draftLookupAlertText(kind: 'missing' | 'not-draft'): string {
  if (kind === 'missing') {
    return 'No encontramos el borrador solicitado en la lista de versiones. Actualiza la lista para reintentar.'
  }
  return 'La versión seleccionada no es un borrador editable. Vuelve a checklists y elige otro borrador.'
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

export function lifecycleNoticeText(notice: VersionedTemplatesPanelLifecycleNotice): string {
  if (notice.kind === 'archived') {
    return `Checklist «${notice.title}» archivada. Todas sus versiones dejaron de ofrecerse para nuevas asignaciones; las asignaciones existentes y el historial se conservan.`
  }
  if (notice.kind === 'deleted') {
    if (notice.templateRemoved) {
      return `Borrador v${notice.version} de «${notice.title}» eliminado definitivamente. La plantilla no tenía otras versiones y también se retiró.`
    }
    return `Borrador v${notice.version} de «${notice.title}» eliminado definitivamente.`
  }
  if (notice.kind === 'referenced') {
    return `No se eliminó el borrador v${notice.version} de «${notice.title}»: tiene asignaciones o inspecciones asociadas y no se puede borrar.`
  }
  if (notice.kind === 'failure') {
    if (notice.reason === 'unauthorized') {
      return 'No tienes permiso para administrar plantillas versionadas.'
    }
    if (notice.action === 'archive') {
      if (notice.reason === 'unsupported') {
        return 'El archivado de checklists no está disponible en este proyecto.'
      }
      return 'El servidor rechazó la solicitud de archivado. Actualiza la lista antes de continuar.'
    }
    if (notice.reason === 'unsupported') {
      return 'La eliminación de borradores no está disponible en este proyecto.'
    }
    return 'El servidor rechazó la solicitud de eliminación del borrador. Actualiza la lista antes de continuar.'
  }
  if (notice.kind === 'stale') {
    if (notice.action === 'archive') {
      if (notice.resolution === 'already-archived') {
        return 'La checklist ya figura como archivada en la lista actualizada.'
      }
      if (notice.resolution === 'missing') {
        return 'No se archivó la checklist: ya no aparece en la lista actualizada. Revisa el estado actual.'
      }
      if (notice.resolution === 'refresh-failed') {
        return 'No se archivó la checklist y no pudimos actualizar la lista. Actualiza la lista antes de reintentar.'
      }
      return 'No se archivó la checklist porque la lista estaba desactualizada. Actualizamos la lista; revisa el estado actual antes de volver a intentar.'
    }
    if (notice.resolution === 'missing') {
      return 'No se eliminó el borrador: ya no aparece en la lista actualizada. Revisa el estado actual.'
    }
    if (notice.resolution === 'refresh-failed') {
      return 'No se eliminó el borrador y no pudimos actualizar la lista. Actualiza la lista antes de reintentar.'
    }
    return 'No se eliminó el borrador porque cambió o la lista estaba desactualizada. Actualizamos la lista; revisa el estado actual antes de volver a intentar.'
  }
  if (notice.action === 'archive') {
    if (notice.resolution === 'already-archived') {
      return 'No pudimos confirmar el archivado, pero la checklist figura como archivada en la lista actualizada.'
    }
    if (notice.resolution === 'missing') {
      return 'No pudimos confirmar el archivado y la checklist no aparece en la lista actualizada. Revisa el estado actual.'
    }
    if (notice.resolution === 'changed') {
      return 'No pudimos confirmar el archivado y la checklist cambió. Actualizamos la lista; revisa el estado actual antes de volver a intentar.'
    }
    if (notice.resolution === 'refresh-failed') {
      return 'No pudimos confirmar el archivado ni actualizar la lista. Actualiza la lista antes de reintentar; no se reintentará automáticamente.'
    }
    return 'No pudimos confirmar el archivado; la checklist sigue activa en la lista actualizada. Revisa el estado actual y, si corresponde, vuelve a intentarlo con una nueva confirmación.'
  }
  if (notice.resolution === 'missing') {
    return 'No pudimos confirmar la eliminación y el borrador no aparece en la lista actualizada. Revisa el estado actual.'
  }
  if (notice.resolution === 'changed') {
    return 'No pudimos confirmar la eliminación y el borrador cambió. Actualizamos la lista; revisa el estado actual antes de volver a intentar.'
  }
  if (notice.resolution === 'refresh-failed') {
    return 'No pudimos confirmar la eliminación ni actualizar la lista. Actualiza la lista antes de reintentar; no se reintentará automáticamente.'
  }
  return 'No pudimos confirmar la eliminación; el borrador sigue en la lista actualizada. Revisa el estado actual y, si corresponde, vuelve a intentarlo con una nueva confirmación.'
}
