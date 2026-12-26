import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import type { ActiveSessionState, ProfileDenialReason } from '../hooks/useAuthSession'
import { APP_ROLE_LABELS } from '../model/appRole'
import { SessionStatus } from './SessionStatus'

const DENIAL_MESSAGES: Record<ProfileDenialReason, string> = {
  missing: 'Tu cuenta no tiene un perfil autorizado. Contacta al administrador.',
  'invalid-role': 'Tu perfil tiene un rol no permitido. Contacta al administrador.',
  error: 'No pudimos verificar tu rol. Inténtalo de nuevo más tarde.',
}

export function SessionPanel({ state, signOutError, signingOut, onSignOut }: {
  state: ActiveSessionState
  signOutError: string | null
  signingOut: boolean
  onSignOut: () => void
}) {
  const confirmed = state.status === 'authenticated'
  return (
    <section aria-labelledby="session-heading" className={confirmed
      ? 'flex min-w-0 flex-wrap items-center gap-3'
      : 'grid gap-3 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6'}>
      <h2 id="session-heading" className={confirmed ? 'sr-only' : 'm-0 text-lg font-semibold'}>Sesión iniciada</h2>
      {state.status === 'resolving-role' ? <SessionStatus>Verificando rol…</SessionStatus> : null}
      {state.status === 'authenticated' ? (
        <p className="m-0 inline-flex items-center gap-2 text-sm font-medium text-slate-700">
          <span aria-hidden="true" className="pi pi-user rounded-full bg-blue-50 p-2 text-blue-700" />
          Rol asignado: {APP_ROLE_LABELS[state.role]}
        </p>
      ) : null}
      {state.status === 'profile-denied' ? <Message severity="error" text={DENIAL_MESSAGES[state.reason]} /> : null}
      {signOutError ? <Message severity="error" text={signOutError} /> : null}
      <Button type="button" label="Cerrar sesión" icon="pi pi-sign-out" outlined onClick={onSignOut}
        disabled={signingOut} className="min-h-11 shrink-0 sm:justify-self-start" />
    </section>
  )
}
