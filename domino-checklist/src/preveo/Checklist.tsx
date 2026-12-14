import { useRef, useState } from 'react'
import { Button } from 'primereact/button'
import { Menu } from 'primereact/menu'
import { ProgressBar } from 'primereact/progressbar'
import { Link } from 'react-router'
import { EvidenceDialog, type Evidence, type EvidenceTarget } from './EvidenceDialog'

type Answer = 'complies' | 'doesNotComply' | 'notApplicable'
export type ChecklistDraft = {
  site: string
  answers: Partial<Record<number, Answer>>
  evidence?: Partial<Record<number | 'general', Evidence>>
}

const questions = [
  'Extintores operativos, señalizados y con mantención',
  'Vías de evacuación libres de obstrucción.',
  'Uso de EPP adecuado en tareas.',
  'Señalización de seguridad visible y en buen estado.',
  'Salidas de emergencia accesibles y señalizadas.',
  'Botiquín disponible y con insumos vigentes.',
  'Equipos y herramientas en condiciones seguras.',
  'Pisos limpios, secos y sin obstáculos.',
  'Productos químicos identificados y almacenados correctamente.',
  'Personal conoce el procedimiento de emergencia.',
  'Tableros eléctricos despejados y protegidos.',
  'Elementos de protección personal disponibles.',
  'Escaleras y plataformas en buen estado.',
  'Iluminación adecuada en las áreas de trabajo.',
  'Residuos depositados en contenedores correspondientes.',
  'Zonas de tránsito señalizadas y despejadas.',
  'Equipos de emergencia accesibles.',
  'Condiciones inseguras comunicadas al responsable.',
]

const options = [
  { value: 'complies', label: 'Cumple', icon: 'pi pi-check', severity: 'success' },
  { value: 'doesNotComply', label: 'No cumple', icon: 'pi pi-times', severity: 'danger' },
  { value: 'notApplicable', label: 'No aplica', icon: 'pi pi-circle', severity: 'secondary' },
] as const

type Props = {
  draft: ChecklistDraft
  onChange: (draft: ChecklistDraft) => void
}

export function Checklist({ draft, onChange }: Props) {
  const menu = useRef<Menu>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [target, setTarget] = useState<EvidenceTarget | null>(null)
  const { site, answers } = draft
  const answered = Object.keys(answers).length
  const progress = Math.round(100 * answered / questions.length)
  const pending = questions.findIndex((_, index) => !answers[index])

  function jumpToQuestion() {
    const heading = document.getElementById(`question-${pending < 0 ? 0 : pending}`)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'start' })
  }

  return (
    <main className="min-h-dvh bg-slate-50 font-sans text-slate-900">
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <Link to="/" aria-label="Volver al panel"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-blue-700 focus-visible:outline-2">
            <span aria-hidden="true" className="pi pi-arrow-left" />
          </Link>
          <h1 className="min-w-0 flex-1 text-center text-lg font-semibold">Checklist de inspección</h1>
          <Button text rounded icon="pi pi-ellipsis-v" aria-label="Acciones del checklist"
            className="min-h-11 min-w-11" aria-haspopup="menu" aria-controls="checklist-menu"
            aria-expanded={menuOpen} onClick={event => menu.current?.toggle(event)} />
          <Menu id="checklist-menu" ref={menu} popup onShow={() => setMenuOpen(true)}
            onHide={() => setMenuOpen(false)} model={[{
              label: pending < 0 ? 'Ir al primer punto' : `Ir al pendiente ${pending + 1}`,
              icon: 'pi pi-list', command: jumpToQuestion,
            }]} />
        </header>
        <div className="flex-1 space-y-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2 text-base font-semibold">
            <span aria-hidden="true" className="pi pi-map-marker text-blue-700" />
            {site}
          </div>
          <div className="space-y-2">
            <div role="status" className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span>{answered} de {questions.length} puntos</span>
              <span>{progress}%</span>
            </div>
            <ProgressBar value={progress} showValue={false} aria-label="Progreso del checklist" />
            <p className="text-sm text-slate-600">El borrador se pierde al recargar o cerrar la pestaña.</p>
          </div>
          <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-4">
            {questions.map((question, index) => {
              const evidence = draft.evidence?.[index]
              const needsNote = answers[index] === 'doesNotComply' && !evidence?.note?.trim()
              return <section key={index} className="space-y-3 py-4">
                <h2 id={`question-${index}`} tabIndex={-1} className="scroll-mt-24 font-medium leading-snug">
                  {question}
                </h2>
                <div role="group" aria-labelledby={`question-${index}`} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {options.map(option => {
                    const selected = answers[index] === option.value
                    const darkLabel = selected && option.severity !== 'secondary'
                    return (
                      <Button key={option.value} type="button" size="small" label={option.label} icon={option.icon}
                        severity={selected ? option.severity : 'secondary'} outlined={!selected} aria-pressed={selected}
                        pt={{ label: { className: darkLabel ? 'text-slate-950' : '' } }}
                        className="min-h-11 w-full scroll-my-24 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                        onClick={() => onChange({ ...draft, answers: { ...answers, [index]: option.value } })} />
                    )
                  })}
                </div>
                {needsNote && <p id={`note-${index}`} className="text-sm text-red-700">Observación obligatoria antes de finalizar.</p>}
                <Button type="button" text severity="secondary" size="small" className="min-h-11 max-w-full"
                  icon={evidence?.photo ? 'pi pi-image' : 'pi pi-camera'}
                  label={evidence?.photo || evidence?.note?.trim() ? 'Editar evidencia y nota' : 'Evidencia y nota'}
                  aria-label={`Evidencia y nota: ${question}`} aria-describedby={needsNote ? `note-${index}` : undefined}
                  onClick={() => setTarget({ id: index, title: question, focus: needsNote ? 'note' : 'photo' })} />
              </section>
            })}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button type="button" severity="secondary" outlined icon="pi pi-camera" className="min-h-11"
              label={draft.evidence?.general?.photo ? 'Ver evidencia (foto)' : 'Agregar evidencia (foto)'}
              onClick={() => setTarget({ id: 'general', title: 'Inspección general', focus: 'photo' })} />
            <Button type="button" severity="secondary" outlined icon="pi pi-pencil" className="min-h-11" label="Observaciones"
              onClick={() => setTarget({ id: 'general', title: 'Inspección general', focus: 'note' })} />
          </div>
        </div>
        <EvidenceDialog target={target} value={target ? draft.evidence?.[target.id] ?? {} : {}}
          onChange={value => target && onChange({ ...draft, evidence: { ...draft.evidence, [target.id]: value } })}
          onHide={() => setTarget(null)} />
        <footer className="sticky bottom-0 border-t border-slate-200 bg-white p-4">
          <Link to="/" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 font-semibold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
            <span aria-hidden="true" className="pi pi-bookmark" /> Seguir después
          </Link>
        </footer>
      </div>
    </main>
  )
}
