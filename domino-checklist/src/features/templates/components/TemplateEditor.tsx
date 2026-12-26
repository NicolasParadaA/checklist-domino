import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import type { FormEvent } from 'react'
import { AREA_LABELS as AREAS, TEMPLATE_AREAS, type TemplateArea } from '../../../shared/kernel/workAreas'
import type { TemplateEditorForm } from '../model/templateRules'

type TemplateEditorProps = {
  form: TemplateEditorForm
  editable: boolean
  canSave: boolean
  canPublish: boolean
  onChangeTitle: (value: string) => void
  onChangeArea: (value: TemplateArea) => void
  onChangeItemText: (id: number, value: string) => void
  onMoveItem: (index: number, offset: number) => void
  onRemoveItem: (id: number) => void
  onAddItem: () => void
  onSaveDraft: () => void
  onPublish: () => void
}

export function TemplateEditor({
  form,
  editable,
  canSave,
  canPublish,
  onChangeTitle,
  onChangeArea,
  onChangeItemText,
  onMoveItem,
  onRemoveItem,
  onAddItem,
  onSaveDraft,
  onPublish,
}: TemplateEditorProps) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSaveDraft()
  }

  return (
    <form className="flex flex-col gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 sm:p-6" onSubmit={submit}>
      {form.base?.publishedAt && <p className="m-0 text-sm text-slate-600">Guardar cambios crea un borrador nuevo.</p>}
      <label className="flex flex-col gap-1 text-sm font-medium">
        Título
        <InputText value={form.title} disabled={!editable} onChange={(event) => onChangeTitle(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Área
        <select className="p-inputtext p-component min-h-11 w-full" value={form.area} disabled={!editable}
          onChange={(event) => onChangeArea(event.target.value as TemplateArea)}>
          {TEMPLATE_AREAS.map((area) => <option key={area} value={area}>{AREAS[area]}</option>)}
        </select>
      </label>
      {form.items.map((item, index) => (
        <div key={item.id} className="flex flex-col gap-2 rounded-xl border border-solid border-slate-200 p-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Ítem {index + 1}
            <InputText value={item.text} disabled={!editable}
              onChange={(event) => onChangeItemText(item.id, event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" text label="Subir" aria-label={`Subir ítem ${index + 1}`}
              disabled={!editable || index === 0} onClick={() => onMoveItem(index, -1)} />
            <Button type="button" text label="Bajar" aria-label={`Bajar ítem ${index + 1}`}
              disabled={!editable || index === form.items.length - 1} onClick={() => onMoveItem(index, 1)} />
            <Button type="button" text label="Eliminar" aria-label={`Eliminar ítem ${index + 1}`} disabled={!editable}
              onClick={() => onRemoveItem(item.id)} />
          </div>
        </div>
      ))}
      <Button type="button" text label="Agregar ítem" disabled={!editable} onClick={onAddItem} />
      <aside className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700" aria-label="Funciones pendientes">
        <p className="m-0"><span className="font-semibold">Próximamente:</span> secciones y descripción, reglas de respuesta y evidencia por ítem, y vista previa.</p>
      </aside>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" label="Guardar borrador" disabled={!canSave} />
        <Button type="button" outlined label="Publicar versión" disabled={!canPublish} onClick={onPublish} />
      </div>
      <p className="m-0 text-sm text-slate-600">Para publicar, guarda el borrador con al menos un ítem.</p>
    </form>
  )
}
