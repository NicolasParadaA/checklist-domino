import { Button } from 'primereact/button'
import { useId, useState, type FormEvent } from 'react'
import type {
  VersionedInspectionAnswerInput,
  VersionedInspectionOption,
  VersionedInspectionQuestion,
} from '../api/versionedInspectionsClient'
import {
  observationRequiredFor,
  selectedVersionedOption,
  validateVersionedInspectionDrafts,
  versionedDraftOf,
  type VersionedInspectionDraft,
  type VersionedInspectionDrafts,
  type VersionedInspectionErrors,
} from '../model/versionedInspectionForm'

const MISSING_ANSWER = 'Elige una opción.'

function missingObservation(option: VersionedInspectionOption | null): string {
  return option === null
    ? 'Escribe una observación para la opción elegida.'
    : `Escribe una observación para «${option.label.trim()}».`
}

export type VersionedInspectionFormProps = {
  readonly questions: readonly VersionedInspectionQuestion[]
  /** Receives one answer per opened question, in the pinned order of `questions`. */
  readonly onSubmit: (answers: readonly VersionedInspectionAnswerInput[]) => void
  /** Locks every field while the parent is sending or its outcome is uncertain. */
  readonly disabled?: boolean
}

/**
 * The v2 first attempt's answers: one required choice per opened question and
 * one observation that becomes required for an unfavorable option. Answers
 * reach `onSubmit` in the frozen order of `questions`, with exact ids, with no
 * scoring or audit configuration and without network calls.
 */
export function VersionedInspectionForm({
  questions,
  onSubmit,
  disabled = false,
}: VersionedInspectionFormProps) {
  const baseId = useId()
  const [drafts, setDrafts] = useState<VersionedInspectionDrafts>({})
  const [errors, setErrors] = useState<VersionedInspectionErrors>({})

  function change(questionId: string, patch: Partial<VersionedInspectionDraft>) {
    setDrafts((current) => ({
      ...current,
      [questionId]: { ...versionedDraftOf(current, questionId), ...patch },
    }))
    // Correcting one question retires its own inline error, not the others'.
    setErrors((current) => {
      if (!(questionId in current)) return current
      const next = { ...current }
      delete next[questionId]
      return next
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // A locked form cannot start a send, even if a submit event reaches it.
    if (disabled) return
    const { answers, errors: rejected } = validateVersionedInspectionDrafts(questions, drafts)
    setErrors(rejected)
    if (Object.keys(rejected).length > 0 || answers.length === 0) return
    onSubmit(answers)
  }

  return (
    <form className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 p-4" noValidate onSubmit={submit}>
      <p className="m-0 text-sm text-slate-600">
        Elige una opción en cada pregunta. Algunas opciones requieren una observación.
      </p>
      {questions.map((question, index) => {
        const draft = versionedDraftOf(drafts, question.id)
        const option = selectedVersionedOption(question, draft)
        const error = errors[question.id]
        const answerError = error?.answer ? MISSING_ANSWER : undefined
        const observationError = error?.observation ? missingObservation(option) : undefined
        const legendId = `${baseId}-question-${index}`
        const answerErrorId = `${legendId}-answer-error`
        const observationId = `${legendId}-observation`
        const observationErrorId = `${legendId}-observation-error`
        const observationRequired = observationRequiredFor(option)
        const radiosName = `${baseId}-answer-${question.id}`
        return (
          <div key={`question:${question.id}`} className="min-w-0 rounded-xl border border-solid border-slate-200 bg-white p-4 shadow-sm">
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend id={legendId} className="max-w-full p-0 text-base font-semibold text-slate-900 wrap-anywhere">{question.prompt}</legend>
              <div
                role="radiogroup"
                aria-labelledby={legendId}
                aria-required="true"
                aria-describedby={answerError ? answerErrorId : undefined}
                className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                {question.options.map((candidate) => (
                  <label
                    key={candidate.id}
                    className={`flex min-h-11 min-w-0 items-center gap-3 rounded-lg border border-solid px-3 py-2 text-sm font-medium ${
                      draft.optionId !== candidate.id
                        ? 'border-slate-300 bg-white text-slate-800'
                        : 'border-blue-700 bg-blue-50 text-blue-950'
                    } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                  >
                    <input
                      type="radio"
                      name={radiosName}
                      value={candidate.id}
                      checked={draft.optionId === candidate.id}
                      disabled={disabled}
                      onChange={() => change(question.id, { optionId: candidate.id })}
                      className="size-4 shrink-0 scroll-mb-24 accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 sm:scroll-mb-0"
                    />
                    <span className="min-w-0 wrap-anywhere">{candidate.label}</span>
                  </label>
                ))}
              </div>
              {answerError ? <p id={answerErrorId} aria-live="polite" className="mt-2 text-sm text-red-700">{answerError}</p> : null}
              <div className="mt-4 flex items-center gap-2 text-sm font-medium text-slate-800">
                <label className="min-w-0 wrap-anywhere" htmlFor={observationId}>Observación de {question.prompt.trim()}</label>
                {observationRequired ? <span>(obligatoria)</span> : null}
              </div>
              <textarea
                id={observationId}
                className="mt-1 min-h-20 w-full resize-y scroll-mb-24 rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-950 focus-visible:outline-2 focus-visible:outline-blue-700 disabled:bg-slate-100 sm:scroll-mb-0"
                rows={2}
                disabled={disabled}
                value={draft.observation}
                required={observationRequired}
                aria-required={observationRequired}
                aria-invalid={Boolean(observationError)}
                aria-describedby={observationError ? observationErrorId : undefined}
                onChange={(event) => change(question.id, { observation: event.target.value })}
              />
              {observationError ? <p id={observationErrorId} aria-live="polite" className="mt-1 text-sm text-red-700">{observationError}</p> : null}
            </fieldset>
          </div>
        )
      })}
      <footer className="sticky bottom-0 z-0 grid gap-2 rounded-t-xl border border-solid border-slate-200 bg-white p-3 shadow-sm sm:static sm:justify-end sm:rounded-xl">
        <Button type="submit" icon="pi pi-check" label="Enviar inspección" disabled={disabled} className="min-h-12 w-full sm:w-auto" />
      </footer>
    </form>
  )
}
