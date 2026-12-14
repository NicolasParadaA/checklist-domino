import { useEffect, useRef, useState, useTransition } from 'react'
import { Button } from 'primereact/button'
import { ConfirmDialog } from 'primereact/confirmdialog'
import { Message } from 'primereact/message'
import { Menu } from 'primereact/menu'
import { ProgressBar } from 'primereact/progressbar'
import { Link } from 'react-router'
import { EvidenceDialog, type EvidenceTarget } from './EvidenceDialog'

import { firstInvalid, type ChecklistDraft, type ChecklistTemplate } from './completion'
import { InspectionSummary } from './InspectionList'
import type { Inspection } from './overview'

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

const template = { title: 'Checklist de inspección', version: 1, questions }

const options = [
  { value: 'complies', label: 'Cumple', icon: 'pi pi-check', severity: 'success' },
  { value: 'doesNotComply', label: 'No cumple', icon: 'pi pi-times', severity: 'danger' },
  { value: 'notApplicable', label: 'No aplica', icon: 'pi pi-circle', severity: 'secondary' },
] as const

type Props = {
  draft: ChecklistDraft
  onChange: (draft: ChecklistDraft) => void
  onComplete: (draft: ChecklistDraft, template: ChecklistTemplate) => Inspection
}

export function Checklist({ draft, onChange, onComplete }: Props) {
  const [finished, setFinished] = useState<Inspection | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [completionError, setCompletionError] = useState('')
  const [isPending, startTransition] = useTransition()
  const completing = useRef(false)
  const success = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!finished) return
    success.current?.focus({ preventScroll: true })
    document.documentElement.scrollTop = 0
  }, [finished])
  const menu = useRef<Menu>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [target, setTarget] = useState<EvidenceTarget | null>(null)
  const { site, answers } = draft
  const answered = Object.keys(answers).length
  const progress = Math.round(100 * answered / questions.length)
  const pending = questions.findIndex((_, index) => !answers[index])

  const invalid = firstInvalid(draft, questions)

  function focusQuestion(index: number) {
    const heading = document.getElementById('question-' + index)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'start' })
  }

  function jumpToQuestion() { focusQuestion(pending < 0 ? 0 : pending) }

  function requestCompletion() {
    if (invalid) {
      setSubmitAttempted(true)
      focusQuestion(invalid.index)
      return
    }
    setCompletionError('')
    setConfirming(true)
  }

  function finish() {
    if (!confirming || completing.current) return
    completing.current = true
    startTransition(() => {
      try {
        setFinished(onComplete(draft, template))
      } catch {
        completing.current = false
        setConfirming(false)
        setCompletionError('No se pudo finalizar. El borrador se conservó; intentá de nuevo.')
      }
    })
  }

  if (finished) return (
    <main className="min-h-dvh bg-slate-50 px-4 py-6 font-sans text-slate-900">
      <section ref={success} tabIndex={-1} aria-labelledby="completion-title"
        className="mx-auto w-full max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h1 id="completion-title" className="text-xl font-semibold">Inspección finalizada</h1>
        <Link to="/" className="inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-blue-700 hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
          Volver al panel
        </Link>
        <InspectionSummary inspection={finished} />
      </section>
    </main>
  )

  return (
    <main className="min-h-dvh bg-slate-50 font-sans text-slate-900">
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <Link to="/" aria-label="Volver al panel"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-blue-700 focus-visible:outline-2">
            <span aria-hidden="true" className="pi pi-arrow-left" />
          </Link>
          <h1 className="min-w-0 flex-1 text-center text-lg font-semibold">{template.title}</h1>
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
            <span>{site}</span>
            <span className="ml-auto text-xs font-medium text-slate-600">Demo · v{template.version}</span>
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
                {submitAttempted && invalid?.index === index && <Message severity="error" text={invalid.message} className="w-full" />}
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
        {completionError && <Message severity="error" text={completionError} className="mx-4 mb-2" />}
        <footer className="sticky bottom-0 border-t border-slate-200 bg-white p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link to="/" className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 font-semibold text-blue-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              <span aria-hidden="true" className="pi pi-bookmark" /> Seguir después
            </Link>
            <Button type="button" icon="pi pi-check" label="Finalizar inspección" className="w-full min-h-12 flex-1"
              pt={{ label: { className: 'text-slate-950' } }} loading={isPending} disabled={isPending} onClick={requestCompletion} />
          </div>
        </footer>
      </div>
      <ConfirmDialog header="Confirmar finalización" visible={confirming} message={isPending
        ? 'Finalizando la inspección…'
        : `¿Finalizar la inspección de ${site}? El resultado se pierde al recargar o cerrar la pestaña.`}
        icon="pi pi-check" acceptLabel="Confirmar finalización" rejectLabel="Cancelar"
        acceptClassName="min-h-11 text-slate-950" rejectClassName="min-h-11 bg-white text-blue-800" defaultFocus="reject"
        accept={finish} onHide={() => setConfirming(false)}
        onShow={() => {
          const cancel = document.getElementById('cancel-completion')
          if (!cancel?.closest('[role="dialog"]')?.contains(document.activeElement)) cancel?.focus()
        }}
        pt={{ rejectButton: { id: 'cancel-completion' }, footer: { className: 'flex flex-wrap justify-end gap-2' } }}
        className="mx-4 w-full max-w-md" />
    </main>
  )
}
