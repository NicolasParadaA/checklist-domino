export type AppRole = 'admin' | 'worker'

/** Product labels for the v1 roles (requisitos-v1.md, §2). */
export const APP_ROLE_LABELS: Record<AppRole, string> = {
  admin: 'Administrador',
  worker: 'Trabajador',
}

export function isAppRole(value: unknown): value is AppRole {
  return value === 'admin' || value === 'worker'
}
