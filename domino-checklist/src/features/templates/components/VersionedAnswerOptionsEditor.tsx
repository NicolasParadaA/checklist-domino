import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { ANSWER_OUTCOMES, type AnswerOutcome } from '../../../shared/kernel/answerOptions'
import type { VersionedEditorOption } from '../model/versionedTemplateEditor'

const OUTCOME_LABELS: Record<AnswerOutcome, string> = {
  favorable: 'Favorable',
  unfavorable: 'Desfavorable',
  not_applicable: 'No aplica',
  informative: 'Informativa',
}

const BEHAVIOR_TEXT: Record<Exclude<AnswerOutcome, 'informative'>, string> = {
  favorable: 'Siempre otorga el puntaje completo de la pregunta.',
  unfavorable: 'No otorga puntaje.',
  not_applicable: 'Se excluye del puntaje total.',
}

type VersionedAnswerOptionsEditorProps = {
  legend: string
  options: readonly VersionedEditorOption[]
  disabled: boolean
  embedded?: boolean
  onChangeLabel: (optionId: string, value: string) => void
  onChangeOutcome: (optionId: string, outcome: AnswerOutcome) => void
  onChangeFullCredit: (optionId: string, full: boolean) => void
  onAdd: () => void
  onRemove: (optionId: string) => void
}

export function VersionedAnswerOptionsEditor({
  legend,
  options,
  disabled,
  embedded = false,
  onChangeLabel,
  onChangeOutcome,
  onChangeFullCredit,
  onAdd,
  onRemove,
}: VersionedAnswerOptionsEditorProps) {
  return (
    <fieldset className={embedded
      ? 'm-0 flex min-w-0 flex-col gap-3 border-0 p-0'
      : 'flex min-w-0 flex-col gap-3 rounded-xl border border-solid border-slate-200 bg-white p-3 sm:p-4'}>
      <legend className={embedded
        ? 'sr-only'
        : 'max-w-full px-1 text-base font-semibold text-slate-900 wrap-anywhere'}>{legend}</legend>
      {options.map((option, index) => {
        const number = index + 1
        return (
          <fieldset
            key={option.id}
            className="flex min-w-0 flex-col gap-3 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3"
          >
            <legend className="max-w-full px-1 text-sm font-semibold text-slate-900">Respuesta {number}</legend>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
                Etiqueta<span className="sr-only">{` de la respuesta ${number}`}</span>
                <InputText
                  value={option.label}
                  disabled={disabled}
                  onChange={(event) => onChangeLabel(option.id, event.target.value)}
                  className="min-h-11 w-full min-w-0"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-800">
                Tipo de respuesta<span className="sr-only">{` ${number}`}</span>
                <select
                  className="p-inputtext p-component min-h-11 w-full min-w-0"
                  value={option.outcome}
                  disabled={disabled}
                  onChange={(event) => onChangeOutcome(option.id, event.target.value as AnswerOutcome)}
                >
                  {ANSWER_OUTCOMES.map((outcome) => (
                    <option key={outcome} value={outcome}>{OUTCOME_LABELS[outcome]}</option>
                  ))}
                </select>
              </label>
            </div>
            {option.outcome === 'informative' ? (
              <div className="flex min-w-0 flex-col gap-1">
                <label className="flex min-h-11 min-w-0 items-start gap-2 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0"
                    checked={option.credit === 'full'}
                    disabled={disabled}
                    onChange={(event) => onChangeFullCredit(option.id, event.target.checked)}
                  />
                  <span className="min-w-0 wrap-anywhere">
                    {`Otorga puntaje completo a la respuesta ${number}`}
                  </span>
                </label>
                <p className="m-0 text-sm text-slate-600">
                  Si no se marca, esta respuesta no suma ni resta puntaje.
                </p>
              </div>
            ) : (
              <p className="m-0 text-sm text-slate-600">{BEHAVIOR_TEXT[option.outcome]}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                text
                label="Eliminar"
                aria-label={`Eliminar respuesta ${number}`}
                disabled={disabled || options.length <= 1}
                onClick={() => onRemove(option.id)}
              />
            </div>
          </fieldset>
        )
      })}
      <div className="flex flex-wrap">
        <Button type="button" text label="Agregar respuesta" disabled={disabled} onClick={onAdd} />
      </div>
    </fieldset>
  )
}
