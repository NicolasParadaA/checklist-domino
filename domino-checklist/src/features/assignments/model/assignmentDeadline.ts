export type DeadlineStatus = 'overdue' | 'due-soon' | 'pending'

/**
 * Proleptic-Gregorian day number of a calendar date. Pure integer arithmetic:
 * a stored calendar date never becomes an instant, so no time zone or DST rule
 * can move it to a different day.
 */
function dayNumber(year: number, month: number, day: number): number {
  const adjustedYear = year - (month <= 2 ? 1 : 0)
  const era = Math.floor(adjustedYear / 400)
  const yearOfEra = adjustedYear - era * 400
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}

/**
 * Compares the stored `YYYY-MM-DD` deadline with today in the device's local
 * calendar: yesterday or earlier is overdue, today and tomorrow are due soon.
 */
export function deadlineStatus(dueOn: string, now: Date): DeadlineStatus {
  const beforeCommonEra = dueOn.endsWith(' BC')
  const calendarDate = beforeCommonEra ? dueOn.slice(0, -3) : dueOn
  const [displayYear, month, day] = calendarDate.split('-').map(Number)
  const year = beforeCommonEra ? 1 - displayYear : displayYear
  const remaining = dayNumber(year, month, day) -
    dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate())
  if (remaining < 0) return 'overdue'
  if (remaining <= 1) return 'due-soon'
  return 'pending'
}
