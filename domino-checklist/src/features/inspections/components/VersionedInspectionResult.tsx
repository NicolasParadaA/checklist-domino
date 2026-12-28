import type { VersionedAuditResult, VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'

const percent = new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 2 })
const points = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 })

const VERDICT_LABELS: Record<'passed' | 'failed', string> = {
  passed: 'Aprobado',
  failed: 'No aprobado',
}

function formatPercent(value: number): string {
  return percent.format(value / 100)
}

export type VersionedInspectionResultProps = {
  readonly answers: readonly VersionedStoredAnswer[]
  readonly auditResult: VersionedAuditResult | null
}

/** Read-only stored result: never infers a verdict or recomputes audit values. */
export function VersionedInspectionResult({ answers, auditResult }: VersionedInspectionResultProps) {
  return (
    <section aria-label="Resultado de la inspección" className="grid min-w-0 gap-4 wrap-anywhere">
      <ol className="m-0 grid list-none gap-2 p-0">
        {answers.map((answer) => (
          <li key={answer.question_id} className="min-w-0 rounded-lg bg-slate-50 p-3 text-sm">
            <p className="m-0 font-medium text-slate-900 wrap-anywhere">
              {answer.prompt}: {answer.label}
            </p>
            {answer.observation && (
              <p className="m-0 mt-1 text-slate-800 wrap-anywhere">
                Observación: {answer.observation}
              </p>
            )}
          </li>
        ))}
      </ol>
      <section
        aria-label="Auditoría"
        className="grid min-w-0 gap-3 rounded-xl border border-solid border-slate-200 bg-white p-4 text-sm"
      >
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
                <dd className="m-0 mt-1 font-semibold tabular-nums text-slate-950 wrap-anywhere">
                  {auditResult.verdict === null ? 'Sin veredicto' : VERDICT_LABELS[auditResult.verdict]}
                </dd>
              </div>
            </dl>
            <p className="m-0 text-slate-600">
              Los porcentajes se muestran redondeados. El porcentaje y el veredicto provienen de la
              inspección guardada y no se recalculan.
            </p>
          </>
        )}
      </section>
    </section>
  )
}
