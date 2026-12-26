import { formatSantiagoDayKey, formatSantiagoDayLabel } from './historyCalendar'

export type HistoryActivityAnswer = {
  readonly result: 'conforme' | 'no_conforme'
}

export type HistoryActivityAttempt = {
  readonly submittedAt: string
  readonly answers: readonly HistoryActivityAnswer[]
}

export type HistoryActivityDay = {
  readonly key: string
  readonly label: string
  readonly compliant: number
  readonly nonCompliant: number
}

export function historyActivity(attempts: readonly HistoryActivityAttempt[]): HistoryActivityDay[] {
  const counts = new Map<string, { label: string; compliant: number; nonCompliant: number }>()
  for (const attempt of attempts) {
    if (!attempt.answers.length) continue
    const key = formatSantiagoDayKey(attempt.submittedAt)
    const day = counts.get(key) ?? {
      label: formatSantiagoDayLabel(attempt.submittedAt), compliant: 0, nonCompliant: 0,
    }
    for (const answer of attempt.answers) {
      if (answer.result === 'conforme') day.compliant++
      else day.nonCompliant++
    }
    counts.set(key, day)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([key, day]) => ({ key, ...day }))
}
