const ZONE = 'America/Santiago'
const DAY = 86_400_000
const calendar = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE, calendar: 'gregory', numberingSystem: 'latn',
  era: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
})
const display = new Intl.DateTimeFormat('es-CL', {
  timeZone: ZONE, dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23',
})
const activityDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
})
const activityDayLabel = new Intl.DateTimeFormat('es-CL', {
  timeZone: ZONE, day: 'numeric', month: 'long',
})

function calendarInput(value: string): number | undefined {
  if (!value) return undefined
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
  const date = new Date(`${value}T00:00:00.000Z`)
  const stamp = date.getTime()
  return Number.isFinite(stamp) && date.toISOString().slice(0, 10) === value ? stamp : NaN
}

function dateKey(year: number, month: number, day: number) {
  return year * 10000 + month * 100 + day
}

function localKey(stamp: number) {
  const parts = calendar.formatToParts(stamp)
  const year = Number(parts.find((part) => part.type === 'year')?.value)
  const era = parts.find((part) => part.type === 'era')?.value
  const month = Number(parts.find((part) => part.type === 'month')?.value)
  const day = Number(parts.find((part) => part.type === 'day')?.value)
  return dateKey(era === 'BC' ? 1 - year : year, month, day)
}

function startOfSantiagoDay(utcCalendarStamp: number): string {
  const date = new Date(utcCalendarStamp)
  const target = dateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
  // Santiago's seasonal transitions skip or repeat clock time without reversing the civil date.
  // Bracket the boundary and find the first instant of the date, even if midnight is skipped.
  let low = utcCalendarStamp - 2 * DAY
  let high = utcCalendarStamp + 2 * DAY
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (localKey(middle) < target) low = middle + 1
    else high = middle
  }
  if (localKey(low) !== target) throw new RangeError('Invalid Santiago calendar day')
  return new Date(low).toISOString()
}

export function historyDateBounds(from: string, to: string):
  | { ok: true; from?: string; to?: string }
  | { ok: false; message: string } {
  const start = calendarInput(from)
  const end = calendarInput(to)
  if (Number.isNaN(start) || Number.isNaN(end)) return { ok: false, message: 'Ingresa fechas válidas.' }
  if (start !== undefined && end !== undefined && start > end) {
    return { ok: false, message: 'La fecha desde no puede ser posterior a la fecha hasta.' }
  }
  try {
    // DAY advances the UTC calendar representation only, not the resolved Santiago instant.
    return {
      ok: true,
      ...(start === undefined ? {} : { from: startOfSantiagoDay(start) }),
      ...(end === undefined ? {} : { to: startOfSantiagoDay(end + DAY) }),
    }
  } catch {
    return { ok: false, message: 'La fecha está fuera del rango admitido.' }
  }
}

export function formatSantiagoDateTime(value: string): string {
  return display.format(new Date(value))
}

export function formatSantiagoDayKey(value: string): string {
  return activityDay.format(new Date(value))
}

export function formatSantiagoDayLabel(value: string): string {
  return activityDayLabel.format(new Date(value))
}
