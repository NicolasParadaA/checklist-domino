export type HistoryMetricAnswer = {
  readonly result: 'conforme' | 'no_conforme'
}

export type HistoryMetricAttempt = {
  readonly answers: readonly HistoryMetricAnswer[]
}

export type HistoryMetrics = {
  readonly attempts: number
  readonly compliant: number
  readonly nonCompliant: number
  readonly evaluated: number
  readonly complianceRate: number | null
}

export function historyMetrics(attempts: readonly HistoryMetricAttempt[]): HistoryMetrics {
  let compliant = 0
  let nonCompliant = 0
  for (const { answers } of attempts) {
    for (const answer of answers) {
      if (answer.result === 'conforme') compliant++
      if (answer.result === 'no_conforme') nonCompliant++
    }
  }
  const evaluated = compliant + nonCompliant
  return {
    attempts: attempts.length,
    compliant,
    nonCompliant,
    evaluated,
    complianceRate: evaluated ? compliant / evaluated : null,
  }
}
