import { useEffect, useRef, useState, useTransition } from 'react'
import { Button } from 'primereact/button'
import { ConfirmDialog } from 'primereact/confirmdialog'
import { Message } from 'primereact/message'
import { Menu } from 'primereact/menu'
import { ProgressBar } from 'primereact/progressbar'
import { Link } from 'react-router'
import { EvidenceDialog, type EvidenceTarget } from './EvidenceDialog'

import { firstInvalid, requiresPhoto, type ChecklistDraft } from './completion'
import { InspectionSummary } from './InspectionList'
import type { Inspection } from './overview'

const options = [
  { value: 'complies', label: 'Cumple', icon: 'pi pi-check', severity: 'success' },
  { value: 'doesNotComply', label: 'No cumple', icon: 'pi pi-times', severity: 'danger' },
  { value: 'notApplicable', label: 'No aplica', icon: 'pi pi-circle', severity: 'secondary' },
] as const

type Props = {
  draft: ChecklistDraft
  fromLibrary: boolean
  onChange: (draft: ChecklistDraft) => void
  onComplete: (draft: ChecklistDraft) => Inspection
  preview?: boolean
  onClosePreview?: () => void
}

export function Checklist({ draft, fromLibrary, onChange, onComplete, preview = false, onClosePreview }: Props) {
  const back = fromLibrary ? '/checklists' : '/'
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
  const { site, answers, template } = draft
  const { questions } = template
  const answered = questions.filter(question => answers[question.id] !== undefined).length
  const progress = questions.length ? Math.round(100 * answered / questions.length) : 0
  const pending = questions.findIndex(question => !answers[question.id])

  const invalid = firstInvalid(draft)

  function focusQuestion(index: number) {
    const heading = document.getElementById('question-' + index)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'start' })
  }

  function jumpToQuestion() { focusQuestion(pending < 0 ? 0 : pending) }

  function requestCompletion() {
    if (preview) return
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
        setFinished(onComplete(draft))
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
          {preview ? <Button text rounded icon="pi pi-times" aria-label="Cerrar vista previa" onClick={onClosePreview} /> : <Link to={back} aria-label={fromLibrary ? 'Volver a la biblioteca' : 'Volver al panel'}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-blue-700 focus-visible:outline-2">
            <span aria-hidden="true" className="pi pi-arrow-left" />
          </Link>}
          <h1 className="min-w-0 flex-1 text-center text-lg font-semibold">{preview ? `Vista previa · ${template.title}` : template.title}</h1>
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
          {!preview && <div className="space-y-2">
            <div role="status" className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span>{answered} de {questions.length} puntos</span>
              <span>{progress}%</span>
            </div>
            <ProgressBar value={progress} showValue={false} aria-label="Progreso del checklist" />
            {questions.some(question => !question.required) && (
              <p className="text-sm text-slate-600">Los puntos opcionales cuentan para el progreso, pero podés finalizar sin responderlos.</p>
            )}
            <p className="text-sm text-slate-600">El borrador se pierde al recargar o cerrar la pestaña.</p>
          </div>}
          <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-4">
            {questions.map((question, index) => {
              const answer = answers[question.id]
              const evidence = draft.evidence?.[question.id]
              const needsNote = answer === 'doesNotComply' && !evidence?.note?.trim()
              const section = question.sectionId ? template.sections?.find(item => item.id === question.sectionId) : undefined
              const startsSection = Boolean(section && questions[index - 1]?.sectionId !== question.sectionId)
              return <section key={question.id} className="space-y-3 py-4">
                {startsSection && <div role="heading" aria-level={2} className="font-semibold text-slate-700">{section?.title}</div>}
                <h2 id={`question-${index}`} tabIndex={-1} className="scroll-mt-24 font-medium leading-snug">
                  {question.text}
                </h2>
                {!question.required && <p className="text-sm text-slate-600">Opcional</p>}
                {submitAttempted && invalid?.index === index && <Message severity="error" text={invalid.message} className="w-full" />}
                <div role="group" aria-labelledby={`question-${index}`} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {options.filter(option => option.value !== 'notApplicable' || question.allowsNotApplicable).map(option => {
                    const selected = answer === option.value
                    const darkLabel = selected && option.severity !== 'secondary'
                    return (
                      <Button key={option.value} type="button" size="small" label={option.label} icon={option.icon}
                        severity={selected ? option.severity : 'secondary'} outlined={!selected} aria-pressed={selected}
                        pt={{ label: { className: darkLabel ? 'text-slate-950' : '' } }}
                        className="min-h-11 w-full scroll-my-24 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                        onClick={() => onChange({ ...draft, answers: { ...answers, [question.id]: option.value } })} />
                    )
                  })}
                </div>
                {needsNote && <p id={`note-${index}`} className="text-sm text-red-700">Observación obligatoria antes de finalizar.</p>}
                <Button type="button" text severity="secondary" size="small" className="min-h-11 max-w-full"
                  icon={evidence?.photo ? 'pi pi-image' : 'pi pi-camera'}
                  label={evidence?.photo || evidence?.note?.trim() ? 'Editar evidencia y nota' : 'Evidencia y nota'}
                  aria-label={`Evidencia y nota: ${question.text}`} aria-describedby={needsNote ? `note-${index}` : undefined}
                  onClick={() => setTarget({ id: question.id, title: question.text, focus: needsNote ? 'note' : 'photo',
                    photoRequired: requiresPhoto(question, answer) })} />
              </section>
            })}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button type="button" severity="secondary" outlined icon="pi pi-camera" className="min-h-11"
              label={draft.generalEvidence?.photo ? 'Ver evidencia (foto)' : 'Agregar evidencia (foto)'}
              onClick={() => setTarget({ id: null, title: 'Inspección general', focus: 'photo', photoRequired: false })} />
            <Button type="button" severity="secondary" outlined icon="pi pi-pencil" className="min-h-11" label="Observaciones"
              onClick={() => setTarget({ id: null, title: 'Inspección general', focus: 'note', photoRequired: false })} />
          </div>
        </div>
        <EvidenceDialog target={target} value={(target && (target.id === null ? draft.generalEvidence : draft.evidence?.[target.id])) ?? {}}
          onChange={value => target && (target.id === null
            ? onChange({ ...draft, generalEvidence: value })
            : onChange({ ...draft, evidence: { ...draft.evidence, [target.id]: value } }))}
          onHide={() => setTarget(null)} />
        {completionError && <Message severity="error" text={completionError} className="mx-4 mb-2" />}
        {!preview && <footer className="sticky bottom-0 border-t border-slate-200 bg-white p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link to={back} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 font-semibold text-blue-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              <span aria-hidden="true" className="pi pi-bookmark" /> Seguir después
            </Link>
            <Button type="button" icon="pi pi-check" label="Finalizar inspección" className="w-full min-h-12 flex-1"
              pt={{ label: { className: 'text-slate-950' } }} loading={isPending} disabled={isPending} onClick={requestCompletion} />
          </div>
        </footer>}
      </div>
      {!preview && <ConfirmDialog header="Confirmar finalización" visible={confirming} message={isPending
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
        className="mx-4 w-full max-w-md" />}
    </main>
  )
}
