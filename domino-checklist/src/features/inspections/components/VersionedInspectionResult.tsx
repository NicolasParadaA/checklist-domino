import type { VersionedAuditResult, VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import { ReadOnlyAnswerList } from './ReadOnlyAnswerList'

const percent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 2 })
const points = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 })

const VERDICT_LABELS: Record<'passed' | 'failed', string> = {
  passed: 'Aprobado',
  failed: 'No aprobado',
}

const VERDICT_TONES = {
  passed: 'bg-green-100 text-green-900',
  failed: 'bg-red-100 text-red-800',
  none: 'bg-slate-200 text-slate-600',
} as const

function formatPercent(value: number): string {
  return percent.format(value / 100)
}

function verdictLabel(verdict: VersionedAuditResult['verdict']): string {
  return verdict === null ? 'Sin veredicto' : VERDICT_LABELS[verdict]
}

function verdictTone(verdict: VersionedAuditResult['verdict']): string {
  if (verdict === 'passed') return VERDICT_TONES.passed
  if (verdict === 'failed') return VERDICT_TONES.failed
  return VERDICT_TONES.none
}

export type VersionedInspectionResultProps = {
  readonly answers: readonly VersionedStoredAnswer[]
  readonly auditResult: VersionedAuditResult | null
}

/** Read-only stored result: never infers a verdict or recomputes audit values. */
export function VersionedInspectionResult({ answers, auditResult }: VersionedInspectionResultProps) {
  return (
    <section aria-label="Resultado de la inspección" className="grid min-w-0 gap-4 wrap-anywhere">
      <ReadOnlyAnswerList
        answers={answers.map((answer) => ({
          key: answer.question_id,
          prompt: answer.prompt,
          label: answer.label,
          observation: answer.observation,
          variant: 'selected' as const,
        }))}
      />
      <section
        aria-label="Auditoría"
        className="grid min-w-0 gap-3 rounded-xl border border-solid border-slate-200 bg-white p-4 text-sm"
      >
        <h3 className="m-0 text-base font-semibold text-slate-900">Auditoría</h3>
        {auditResult === null ? (
          <p className="m-0 text-slate-700">Auditoría desactivada.</p>
        ) : (
          <>
            <dl className="m-0 grid gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-slate-600">Puntaje</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-slate-950 wrap-anywhere">
                  {points.format(auditResult.earned_points)} / {points.format(auditResult.max_points)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-600">Umbral de aprobación</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-slate-950 wrap-anywhere">
                  {formatPercent(auditResult.passing_percent)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-600">Porcentaje obtenido</dt>
                <dd className="m-0 mt-1 font-semibold tabular-nums text-slate-950 wrap-anywhere">
                  {auditResult.percentage === null ? 'Sin porcentaje' : formatPercent(auditResult.percentage)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-600">Resultado</dt>
                <dd className="m-0 mt-1 wrap-anywhere">
                  <span
                    className={`inline-flex min-h-7 items-center rounded-full px-3 py-1 text-sm font-semibold ${verdictTone(auditResult.verdict)}`}
                  >
                    {verdictLabel(auditResult.verdict)}
                  </span>
                </dd>
              </div>
            </dl>
            <p className="m-0 border-t border-solid border-slate-200 pt-3 text-slate-600">
              Los porcentajes se muestran redondeados. El porcentaje y el veredicto provienen de la
              inspección guardada y no se recalculan.
            </p>
          </>
        )}
      </section>
    </section>
  )
}
