import { Button } from 'primereact/button'
import { useId, useState, type FormEvent } from 'react'
import type { InspectionAnswer, InspectionAnswerResult } from '../api/inspectionsClient'
import '../../../styles/inspectionProgress.css'

/** Product labels: the text, never the colour alone, identifies the answer. */
const RESULT_LABELS: Record<InspectionAnswerResult, string> = {
  conforme: 'Conforme',
  no_conforme: 'No conforme',
}

/**
 * Unicode whitespace, including the code points the backend also rejects:
 * NBSP, NARROW NBSP, BOM and NEL. `\s` covers most of them, but not NEL.
 */
const BLANK = /^[\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$/

const MISSING_ANSWER = 'Elige «Conforme» o «No conforme».'
const MISSING_OBSERVATION = 'Escribe una observación para «No conforme».'

type Draft = { readonly result: InspectionAnswerResult | null; readonly observation: string }
type Drafts = Readonly<Record<number, Draft>>
type Errors = Readonly<Record<number, { readonly answer?: string; readonly observation?: string }>>

const EMPTY_DRAFT: Draft = { result: null, observation: '' }

function draftOf(drafts: Drafts, index: number): Draft {
  return drafts[index] ?? EMPTY_DRAFT
}

function isBlank(value: string): boolean {
  return BLANK.test(value)
}

/**
 * The first attempt's answers. Each pinned item has one required, named choice
 * and its own observation; answers reach `onSubmit` in the frozen order of
 * `items` and never while an item is unanswered or a «No conforme» is blank.
 */
export function InspectionForm({
  items,
  onSubmit,
  disabled = false,
}: {
  items: readonly string[]
  /** Receives one answer per item, in the pinned order of `items`. */
  onSubmit: (answers: readonly InspectionAnswer[]) => void
  /** Locks every field, e.g. while the detail is sending or its confirmation is uncertain. */
  disabled?: boolean
}) {
  const baseId = useId()
  const [drafts, setDrafts] = useState<Drafts>({})
  const [errors, setErrors] = useState<Errors>({})

  function change(index: number, patch: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [index]: { ...draftOf(current, index), ...patch } }))
    // Correcting one item retires its own inline error, not the others'.
    setErrors((current) => {
      if (!(index in current)) return current
      const next = { ...current }
      delete next[index]
      return next
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // A locked form cannot start a send, even if a submit event reaches it.
    if (disabled) return
    const rejected: Record<number, { answer?: string; observation?: string }> = {}
    const answers: InspectionAnswer[] = []
    for (const index of items.keys()) {
      const draft = draftOf(drafts, index)
      if (draft.result === null) {
        rejected[index] = { answer: MISSING_ANSWER }
        continue
      }
      if (draft.result === 'no_conforme' && isBlank(draft.observation)) {
        rejected[index] = { observation: MISSING_OBSERVATION }
        continue
      }
      // An observation with no content is no observation; text is kept verbatim.
      answers.push({
        result: draft.result,
        observation: isBlank(draft.observation) ? null : draft.observation,
      })
    }
    setErrors(rejected)
    if (Object.keys(rejected).length > 0) return
    onSubmit(answers)
  }

  const completed = items.reduce((count, _, index) => {
    const { result, observation } = draftOf(drafts, index)
    return count + Number(result === 'conforme' || (result === 'no_conforme' && !isBlank(observation)))
  }, 0)
  const progressText = `${completed} de ${items.length} puntos completos`
  const percent = items.length ? Math.floor(completed / items.length * 100) : 0

  return (
    <form className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 p-4" noValidate onSubmit={submit}>
      <div className="grid gap-2">
        <div aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-2 text-sm font-semibold tabular-nums">
          <span>{progressText}</span><span>{percent}%</span>
        </div>
        <progress className="inspection-progress h-3 w-full appearance-none overflow-hidden rounded-full border-0 bg-slate-200" aria-label="Avance de la inspección" aria-valuetext={progressText}
          value={completed} max={items.length || 1} />
      </div>
      <p className="m-0 text-sm text-slate-600">
        Marca una opción en cada ítem. Si eliges «No conforme», describe el hallazgo.
      </p>
      {items.map((item, index) => {
        const draft = draftOf(drafts, index)
        const error = errors[index]
        const legendId = `${baseId}-item-${index}`
        const answerErrorId = `${legendId}-answer-error`
        const observationId = `${legendId}-observation`
        const observationErrorId = `${legendId}-observation-error`
        const observationRequired = draft.result === 'no_conforme'
        return (
          <fieldset key={`item:${index}`} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <legend id={legendId} className="max-w-full px-1 text-base font-semibold text-slate-900 wrap-anywhere">{item}</legend>
            <div
              role="radiogroup"
              aria-labelledby={legendId}
              aria-required="true"
              aria-describedby={error?.answer ? answerErrorId : undefined}
              className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {(Object.keys(RESULT_LABELS) as InspectionAnswerResult[]).map((result) => (
                <label
                  key={result}
                  className={`flex min-h-11 items-center gap-3 rounded-lg border border-solid px-3 py-2 text-sm font-medium ${
                    draft.result !== result ? 'border-slate-300 bg-white text-slate-800' : result === 'conforme'
                      ? 'border-green-700 bg-green-50 text-green-950' : 'border-red-700 bg-red-50 text-red-950'
                  } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                >
                  <input
                    type="radio"
                    name={`${baseId}-answer-${index}`}
                    value={result}
                    checked={draft.result === result}
                    disabled={disabled}
                    onChange={() => change(index, { result })}
                    className={`size-4 shrink-0 scroll-mb-24 focus-visible:outline-2 focus-visible:outline-offset-2 sm:scroll-mb-0 ${result === 'conforme' ? 'accent-green-700' : 'accent-red-700'}`}
                  />
                  {RESULT_LABELS[result]}
                </label>
              ))}
            </div>
            {error?.answer ? <p id={answerErrorId} aria-live="polite" className="mt-2 text-sm text-red-700">{error.answer}</p> : null}
            <div className="mt-4 flex items-center gap-2 text-sm font-medium text-slate-800">
              <label className="min-w-0 wrap-anywhere" htmlFor={observationId}>Observación de {item.trim()}</label>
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
              aria-invalid={Boolean(error?.observation)}
              aria-describedby={error?.observation ? observationErrorId : undefined}
              onChange={(event) => change(index, { observation: event.target.value })}
            />
            {error?.observation ? <p id={observationErrorId} aria-live="polite" className="mt-1 text-sm text-red-700">{error.observation}</p> : null}
          </fieldset>
        )
      })}
      <section aria-label="Funciones pendientes (mockup inactivo)" className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-700">
        <h3 className="font-semibold">Funciones pendientes (mockup inactivo)</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>No aplica</li>
          <li>Fotos y evidencia</li>
          <li>Borrador y Seguir después</li>
        </ul>
      </section>
      <footer className="sticky bottom-0 z-0 grid gap-2 rounded-t-xl border border-solid border-slate-200 bg-white p-3 shadow-sm sm:static sm:justify-end sm:rounded-xl">
        <Button type="submit" icon="pi pi-check" label="Enviar inspección" disabled={disabled} className="min-h-12 w-full sm:w-auto" />
      </footer>
    </form>
  )
}
