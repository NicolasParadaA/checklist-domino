import type { InspectionSnapshot } from './completion'

export type Inspection = {
  id: string
  site: string
  completedAt: Date
  complies: number
  doesNotComply: number
  openFindings: number
  pendingActions: number
  snapshot?: InspectionSnapshot
}

export const sites = ['Sucursal Centro', 'Commissary', 'Sucursal Oriente', 'Sucursal Norte']

// Fictional completions: days ago, site, complies, does not comply, open findings, pending actions.
const samples = [
  [0, 0, 11, 1, 1, 0],
  [1, 1, 7, 2, 1, 1], [1, 2, 9, 0, 0, 0], [1, 3, 8, 2, 1, 1],
  [2, 2, 9, 1, 0, 0], [2, 1, 8, 2, 1, 0], [2, 0, 9, 1, 0, 0],
  [2, 3, 10, 0, 0, 0], [2, 2, 8, 2, 1, 1],
  [3, 3, 8, 2, 0, 0], [3, 0, 8, 2, 1, 1], [3, 1, 9, 1, 0, 0], [3, 2, 9, 1, 0, 0],
  [4, 0, 8, 2, 0, 0], [4, 1, 10, 0, 0, 0], [4, 3, 8, 2, 1, 1],
  [4, 2, 9, 1, 0, 0], [4, 0, 8, 2, 0, 0],
  [5, 1, 9, 1, 0, 0], [5, 3, 8, 2, 1, 0], [5, 2, 8, 2, 0, 0],
  [6, 0, 9, 1, 0, 0], [6, 3, 8, 2, 0, 0], [6, 1, 8, 2, 0, 0],
  [7, 1, 21, 4, 1, 0], [9, 2, 22, 3, 0, 0], [11, 0, 20, 5, 1, 1], [13, 3, 19, 6, 0, 0],
]

function dayAt(today: Date, offset: number) {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)
}

export function sampleInspections(today: Date): Inspection[] {
  return samples.map(([ago, site, complies, doesNotComply, openFindings, pendingActions], index) => {
    const completedAt = dayAt(today, -ago)
    if (ago) completedAt.setHours(15, 40 - index)
    return { id: `demo-${index}`, site: sites[site], completedAt: ago ? completedAt : today,
      complies, doesNotComply, openFindings, pendingActions }
  })
}

export function totals(rows: Inspection[]) {
  let complies = 0, doesNotComply = 0, openFindings = 0, pendingActions = 0
  for (const row of rows) {
    complies += row.complies
    doesNotComply += row.doesNotComply
    openFindings += row.openFindings
    pendingActions += row.pendingActions
  }
  const evaluated = complies + doesNotComply
  const score = evaluated ? Math.round(100 * complies / evaluated) : null
  return { complies, doesNotComply, openFindings, pendingActions, score }
}

export function overview(rows: Inspection[], today: Date, weeksAgo: number) {
  const start = -6 - weeksAgo * 7
  const between = (from: number, to: number) => {
    const lower = dayAt(today, from)
    const upper = dayAt(today, to)
    return rows.filter(row => row.completedAt >= lower && row.completedAt < upper)
  }
  const current = between(start, start + 7).sort((a, b) => +b.completedAt - +a.completedAt)
  const summary = totals(current)
  const previous = totals(between(start - 7, start)).score
  const change = previous === null || summary.score === null ? null : summary.score - previous
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: dayAt(today, start + i),
    ...totals(between(start + i, start + i + 1)),
  }))
  return { current, ...summary, change, days }
}
