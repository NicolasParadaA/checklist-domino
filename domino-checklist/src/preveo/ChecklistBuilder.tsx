import { useEffect, useMemo, useRef, useState } from 'react'
import { Accordion, AccordionTab } from 'primereact/accordion'
import { Button } from 'primereact/button'
import { Checkbox } from 'primereact/checkbox'
import { Dialog } from 'primereact/dialog'
import { Dropdown } from 'primereact/dropdown'
import { InputText } from 'primereact/inputtext'
import { InputTextarea } from 'primereact/inputtextarea'
import type { ChecklistQuestion, ChecklistSection, ChecklistTemplate, PhotoPolicy } from './completion'

type Props = {
  initial?: ChecklistTemplate
  onSave: (template: ChecklistTemplate) => void
  onPublish: (template: ChecklistTemplate) => void
  onPreview: (template: ChecklistTemplate) => void
  previewOpen?: boolean
  onCancel: () => void
}
type BuilderQuestion = ChecklistQuestion & { sectionId: string }
type BuilderSection = ChecklistSection & { questions: BuilderQuestion[] }
const responseOptions = [
  { label: 'Cumple / No cumple / No aplica', value: 'withNotApplicable' },
  { label: 'Cumple / No cumple', value: 'withoutNotApplicable' },
]
const photoOptions = [
  { label: 'Opcional', value: 'optional' },
  { label: 'Obligatoria ante «No cumple»', value: 'onNonconformance' },
  { label: 'Obligatoria para toda respuesta', value: 'anyAnswered' },
]
const primaryActionClass = 'border-blue-700 bg-blue-700 text-white hover:border-blue-800 hover:bg-blue-800'
const outlinedActionClass = 'border-blue-700 text-blue-700'
let nextItemId = 0
function itemId(prefix: string) {
  nextItemId += 1
  return `${prefix}-${nextItemId}`
}
function makeSections(template?: ChecklistTemplate): BuilderSection[] {
  const sections = template?.sections?.length ? template.sections : [{ id: itemId('seccion'), title: 'Sección 1' }]
  return sections.map(section => ({ ...section, questions: (template?.questions ?? [])
    .filter(question => (question.sectionId ?? sections[0].id) === section.id)
    .map(question => ({ ...question, sectionId: section.id })) }))
}

export function ChecklistBuilder({ initial, onSave, onPublish, onPreview, previewOpen = false, onCancel }: Props) {
  const [templateId] = useState(() => initial?.id ?? itemId('plantilla'))
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [sections, setSections] = useState<BuilderSection[]>(() => makeSections(initial))
  const [openSectionIds, setOpenSectionIds] = useState(() => sections.map(section => section.id))
  const previewWasOpen = useRef(false)
  useEffect(() => {
    if (previewWasOpen.current && !previewOpen) document.getElementById('preview-template')?.focus()
    previewWasOpen.current = previewOpen
  }, [previewOpen])
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const errors = useMemo(() => ({
    title: title.trim() ? '' : 'Ingresá un nombre para el checklist.',
    questions: sections.some(section => section.questions.length > 0) && sections.every(section => section.questions.every(question => question.text.trim())) ? '' : 'Agregá al menos una pregunta y completá su texto.',
    empty: sections.some(section => !section.title.trim()) ? 'Completá el nombre de cada sección.' : '',
  }), [title, sections])
  const valid = !errors.title && !errors.questions && !errors.empty

  function updateSection(sectionId: string, update: (section: BuilderSection) => BuilderSection) {
    setSections(current => current.map(section => section.id === sectionId ? update(section) : section))
  }
  function flatten(): ChecklistQuestion[] {
    return sections.flatMap(section => section.questions.map(question => ({ ...question, sectionId: section.id })))
  }
  function value(status: ChecklistTemplate['status']): ChecklistTemplate {
    return { id: templateId, title: title.trim(), description: description.trim(),
      version: initial?.version ?? 1, status, sections: sections.map(({ id, title }) => ({ id, title: title.trim() })), questions: flatten() }
  }
  function save() {
    onSave(value('draft'))
  }
  function publish() {
    setAttempted(true)
    if (valid) setConfirmPublish(true)
  }
  function addQuestion(section: BuilderSection) {
    updateSection(section.id, current => ({ ...current, questions: [...current.questions,
      { id: itemId('pregunta'), text: '', required: true, allowsNotApplicable: true, photoPolicy: 'optional', sectionId: section.id }] }))
  }
  function moveQuestion(section: BuilderSection, index: number, delta: number) {
    updateSection(section.id, current => {
      const target = index + delta
      if (target < 0 || target >= current.questions.length) return current
      const questions = [...current.questions]
      ;[questions[index], questions[target]] = [questions[target], questions[index]]
      return { ...current, questions }
    })
  }
  function addSection() {
    const section = { id: itemId('seccion'), title: `Sección ${sections.length + 1}`, questions: [] }
    setSections(current => [...current, section])
    setOpenSectionIds(current => [...current, section.id])
  }
  function moveSection(index: number, delta: number) {
    const target = index + delta
    if (target < 0 || target >= sections.length) return
    setSections(current => { const result = [...current]; [result[index], result[target]] = [result[target], result[index]]; return result })
  }

  return <main className="mx-auto w-full max-w-4xl space-y-4 p-4 font-sans text-slate-900 sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold">{initial?.title ? 'Editar checklist' : 'Crear checklist'}</h1>
        <p className="text-sm text-slate-600">Los borradores se conservan solo mientras la aplicación está abierta.</p></div>
      <Button label="Volver a Checklists" className="text-blue-700" text onClick={onCancel} />
    </header>
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-label="Datos del checklist">
      <label className="grid gap-1 text-sm font-medium">Nombre
        <InputText value={title} onChange={event => setTitle(event.target.value)} className="w-full min-w-0" aria-invalid={Boolean(attempted && errors.title)} aria-describedby={attempted && errors.title ? 'title-error' : undefined} />
      </label>
      {attempted && errors.title && <p id="title-error" role="alert" className="text-sm text-red-700">{errors.title}</p>}
      <label className="grid gap-1 text-sm font-medium">Descripción
        <InputTextarea value={description} rows={3} autoResize className="w-full min-w-0" onChange={event => setDescription(event.target.value)} />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Secciones y preguntas</h2>
        <Button label="Agregar sección" className={outlinedActionClass} icon="pi pi-plus" outlined onClick={addSection} />
      </div>
      <Accordion multiple activeIndex={sections.map((section, index) => openSectionIds.includes(section.id) ? index : -1).filter(index => index >= 0)}
        onTabChange={event => {
          const indexes = Array.isArray(event.index) ? event.index : [event.index]
          setOpenSectionIds(indexes.map(index => sections[index]?.id).filter((id): id is string => Boolean(id)))
        }}>
        {sections.map((section, sectionIndex) => <AccordionTab key={section.id} header={section.title || `Sección ${sectionIndex + 1}`}>
          <div className="space-y-4">
            <label className="grid gap-1 text-sm font-medium">Nombre de sección
              <InputText value={section.title} className="w-full min-w-0" onChange={event => updateSection(section.id, current => ({ ...current, title: event.target.value }))} />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button label="Subir sección" className={outlinedActionClass} icon="pi pi-arrow-up" outlined disabled={sectionIndex === 0} onClick={() => moveSection(sectionIndex, -1)} />
              <Button label="Bajar sección" className={outlinedActionClass} icon="pi pi-arrow-down" outlined disabled={sectionIndex === sections.length - 1} onClick={() => moveSection(sectionIndex, 1)} />
              <Button label="Añadir pregunta" className={primaryActionClass} icon="pi pi-plus" onClick={() => addQuestion(section)} />
            </div>
            {!section.questions.length && <p className="text-sm text-slate-600">Esta sección todavía no tiene preguntas.</p>}
            {section.questions.map((question, index) => <article key={question.id} className="space-y-3 rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Pregunta {index + 1}</h3>
                <div className="flex gap-2"><Button label="Subir" className={outlinedActionClass} aria-label={`Subir pregunta ${index + 1} de ${section.title}`} outlined disabled={index === 0} onClick={() => moveQuestion(section, index, -1)} />
                  <Button label="Bajar" className={outlinedActionClass} aria-label={`Bajar pregunta ${index + 1} de ${section.title}`} outlined disabled={index === section.questions.length - 1} onClick={() => moveQuestion(section, index, 1)} /></div>
              </div>
              <label className="grid gap-1 text-sm font-medium">Pregunta
                <InputText value={question.text} className="w-full min-w-0" onChange={event => updateSection(section.id, current => ({ ...current, questions: current.questions.map(item => item.id === question.id ? { ...item, text: event.target.value } : item) }))} />
              </label>
              <label className="flex min-h-11 items-center gap-2"><Checkbox inputId={`required-${question.id}`} checked={question.required} onChange={event => updateSection(section.id, current => ({ ...current, questions: current.questions.map(item => item.id === question.id ? { ...item, required: event.checked ?? false } : item) }))} /><span>Respuesta obligatoria</span></label>
              <label className="grid gap-1 text-sm font-medium">Tipo de respuesta
                <Dropdown className="w-full min-w-0" ariaLabel={`Tipo de respuesta para pregunta ${index + 1} de ${section.title}`} options={responseOptions}
                  value={question.allowsNotApplicable ? 'withNotApplicable' : 'withoutNotApplicable'}
                  onChange={event => updateSection(section.id, current => ({ ...current, questions: current.questions.map(item => item.id === question.id ? { ...item, allowsNotApplicable: event.value === 'withNotApplicable' } : item) }))} />
              </label>
              <label className="grid gap-1 text-sm font-medium">Regla de foto
                <Dropdown className="w-full min-w-0" ariaLabel={`Regla de foto para pregunta ${index + 1} de ${section.title}`} options={photoOptions} value={question.photoPolicy} onChange={event => updateSection(section.id, current => ({ ...current, questions: current.questions.map(item => item.id === question.id ? { ...item, photoPolicy: event.value as PhotoPolicy } : item) }))} />
              </label>
            </article>)}
          </div>
        </AccordionTab>)}
      </Accordion>
      {attempted && errors.questions && <p role="alert" className="text-sm text-red-700">{errors.questions}</p>}
      {attempted && errors.empty && <p role="alert" className="text-sm text-red-700">{errors.empty}</p>}
      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
        <Button label="Guardar borrador" className={outlinedActionClass} icon="pi pi-save" outlined onClick={save} />
        <Button id="preview-template" label="Vista previa" className={outlinedActionClass} icon="pi pi-eye" outlined disabled={!valid} onClick={() => onPreview(value('draft'))} />
        <Button label="Publicar" className={primaryActionClass} icon="pi pi-check" onClick={publish} />
      </div>
    </section>
    <Dialog header="Confirmar publicación" visible={confirmPublish} onHide={() => setConfirmPublish(false)} modal className="mx-4 w-full max-w-md">
      <p>Al publicar, esta versión queda fija y las inspecciones ya iniciadas conservan su plantilla.</p>
      <div className="mt-4 flex justify-end gap-2"><Button label="Cancelar" severity="secondary" outlined autoFocus onClick={() => setConfirmPublish(false)} />
        <Button label="Confirmar publicación" className={primaryActionClass} onClick={() => { setConfirmPublish(false); onPublish(value('published')) }} /></div>
    </Dialog>
  </main>
}
