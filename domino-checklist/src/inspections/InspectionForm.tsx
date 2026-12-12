import { Button } from 'primereact/button'
import { InputTextarea } from 'primereact/inputtextarea'
import { useId, useState, type FormEvent } from 'react'
import type { InspectionAnswer, InspectionAnswerResult } from './inspectionsClient'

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

  return (
    <form className="inspection-form" noValidate onSubmit={submit}>
      <p className="inspection-form__hint">
        Marca una opción en cada ítem. Si eliges «No conforme», describe el hallazgo.
      </p>
      {items.map((item, index) => {
        const draft = draftOf(drafts, index)
        const error = errors[index]
        const legendId = `${baseId}-item-${index}`
        const answerErrorId = `${legendId}-answer-error`
        const observationId = `${legendId}-observation`
        const observationErrorId = `${observationId}-error`
        const observationRequired = draft.result === 'no_conforme'
        return (
          <fieldset className="inspection-form__item" key={`item:${index}`}>
            <legend id={legendId}>{item}</legend>
            <div role="radiogroup"
              aria-labelledby={legendId}
              aria-required="true"
              // The inline help describes this group, not the whole form.
              aria-describedby={error?.answer ? answerErrorId : undefined}
            >
              {(Object.keys(RESULT_LABELS) as InspectionAnswerResult[]).map((result) => (
                <label key={result} className="inspection-form__choice">
                  <input
                    type="radio"
                    name={legendId}
                    value={result}
                    checked={draft.result === result}
                    disabled={disabled}
                    onChange={() => change(index, { result })}
                  />
                  {RESULT_LABELS[result]}
                </label>
              ))}
            </div>
            {error?.answer ? (
              <p className="inspection-form__error" id={answerErrorId}>{error.answer}</p>
            ) : null}
            <label htmlFor={observationId}>{`Observación de ${item.trim()}`}</label>
            <InputTextarea
              id={observationId}
              rows={2}
              disabled={disabled}
              value={draft.observation}
              invalid={Boolean(error?.observation)}
              aria-invalid={Boolean(error?.observation)}
              aria-describedby={error?.observation ? observationErrorId : undefined}
              // The observation is required only for «No conforme»: say so to assistive tech.
              aria-required={observationRequired}
              onChange={(event) => change(index, { observation: event.target.value })}
            />
            {error?.observation ? (
              <p className="inspection-form__error" id={observationErrorId}>{error.observation}</p>
            ) : null}
          </fieldset>
        )
      })}
      <Button type="submit" label="Enviar inspección" disabled={disabled} />
    </form>
  )
}
