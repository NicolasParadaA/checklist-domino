/** A required text value: a string with non-whitespace content. */
export function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
