import { Message } from 'primereact/message'
import type { TemplatesClient } from '../api/templatesClient'
import { useTemplatesPanel, type TemplateNotice } from '../hooks/useTemplatesPanel'
import { TemplateEditor } from './TemplateEditor'
import { TemplateLibrary } from './TemplateLibrary'

function noticeMessage(notice: TemplateNotice): { severity: 'success' | 'error'; text: string } {
  if (notice.kind === 'success') {
    return {
      severity: 'success',
      text: `${notice.action === 'published' ? 'Versión publicada' : 'Borrador guardado'}: v${notice.version.version}.`,
    }
  }
  if (notice.reason === 'refresh-required') {
    return {
      severity: 'error',
      text: 'No pudimos confirmar el estado de la plantilla. Actualizar la lista cierra este formulario; revisa la lista antes de volver a guardar.',
    }
  }
  if (notice.reason === 'unauthorized') {
    return { severity: 'error', text: 'No tienes permiso para administrar plantillas.' }
  }
  return { severity: 'error', text: 'Revisa el título, el área y los ítems antes de guardar.' }
}

export function TemplatesPanel({ client }: { client: TemplatesClient }) {
  const panel = useTemplatesPanel(client)
  const { form, notice } = panel
  const message = notice ? noticeMessage(notice) : null

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6" aria-labelledby="templates-heading">
      <TemplateLibrary
        versions={panel.versions}
        load={panel.load}
        busy={panel.busy}
        editable={panel.editable}
        activeVersionId={form?.base?.id ?? null}
        onNew={() => panel.open(null)}
        onRefresh={() => void panel.refresh()}
        onOpen={panel.open}
      />
      {message && <Message severity={message.severity} text={message.text} />}
      {form && (
        <TemplateEditor
          form={form}
          editable={panel.editable}
          canSave={panel.canSave}
          canPublish={panel.canPublish}
          onChangeTitle={panel.changeTitle}
          onChangeArea={panel.changeArea}
          onChangeItemText={panel.changeItemText}
          onMoveItem={panel.move}
          onRemoveItem={panel.removeItem}
          onAddItem={panel.addItem}
          onSaveDraft={() => void panel.saveDraft()}
          onPublish={() => void panel.publish()}
        />
      )}
    </section>
  )
}
