import { Button } from 'primereact/button'
import { useEffect, useId, useRef, type KeyboardEvent } from 'react'
import type { VersionedTemplateLifecycleTarget } from '../model/versionedTemplatesAdmin'

export type TemplateLifecycleConfirmationProps = {
  readonly target: VersionedTemplateLifecycleTarget
  readonly status: 'idle' | 'archiving' | 'deleting' | 'reconciling'
  readonly onCancel: () => void
  readonly onConfirm: () => void
}

function busyText(status: TemplateLifecycleConfirmationProps['status']): string {
  if (status === 'archiving') return 'Archivando checklist…'
  if (status === 'deleting') return 'Eliminando borrador…'
  if (status === 'reconciling') return 'Confirmando estado en la lista…'
  return ''
}

export function TemplateLifecycleConfirmation({
  target,
  status,
  onCancel,
  onConfirm,
}: TemplateLifecycleConfirmationProps) {
  const headingId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const busy = status !== 'idle'
  const archive = target.kind === 'archive'
  const heading = archive
    ? `Archivar checklist «${target.title}»`
    : `Eliminar borrador «${target.title}» · v${target.version}`
  const description = archive
    ? `Se archivará la checklist «${target.title}». Todas sus versiones dejarán de ofrecerse para nuevas asignaciones; las asignaciones existentes y el historial de inspecciones se conservan. El mantenimiento de borradores continúa disponible. No hay una acción para restaurarla desde esta aplicación.`
    : `Se eliminará definitivamente el borrador v${target.version} de «${target.title}». Esta acción no se puede deshacer y solo afecta a este borrador: las demás versiones, las asignaciones y el historial se conservan. Si no quedan otras versiones, también se retira la plantilla vacía.`

  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    return () => {
      if (trigger && trigger.isConnected
        && !(trigger instanceof HTMLButtonElement && trigger.disabled)) {
        trigger.focus()
        return
      }
      document.getElementById('versioned-templates-heading')?.focus()
    }
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (!busy) onCancel()
      return
    }
    if (event.key !== 'Tab') return
    const buttons = Array.from(
      dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
    )
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-4 sm:items-center">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={descriptionId}
        aria-busy={busy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="flex w-full max-w-lg min-w-0 flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-slate-900 shadow-xl sm:p-6"
      >
        <h2 id={headingId} className="m-0 text-xl font-semibold tracking-tight text-slate-950 wrap-anywhere">
          {heading}
        </h2>
        <p id={descriptionId} className="m-0 text-sm text-slate-700 wrap-anywhere">
          {description}
        </p>
        {busy && (
          <p
            role="status"
            className="m-0 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"
          >
            {busyText(status)}
          </p>
        )}
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            outlined
            label="Cancelar"
            disabled={busy}
            onClick={onCancel}
            className="min-h-11 w-full sm:w-auto"
          />
          <Button
            type="button"
            severity={archive ? undefined : 'danger'}
            label={archive ? 'Confirmar archivado' : 'Confirmar eliminación'}
            disabled={busy}
            onClick={onConfirm}
            className="min-h-11 w-full sm:w-auto"
          />
        </div>
      </div>
    </div>
  )
}
