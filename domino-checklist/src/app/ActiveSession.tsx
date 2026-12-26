import { useState } from 'react'
import { SessionPanel, type ActiveSessionState, type AppRole, type SignOutResult } from '../features/auth'
import { AppRoutes } from './AppRoutes'
import type { AppServices } from './services/appServices'
import { AppShell } from './shell/AppShell'
import { ConnectedShell } from './shell/ConnectedShell'
import type { ConnectedSectionId } from './shell/connectedSections'

const SIGN_OUT_ERROR = 'No se pudo cerrar sesión. Inténtalo de nuevo.'

function navigationSections(role: AppRole, services: AppServices): readonly ConnectedSectionId[] {
  if (role === 'admin') {
    return [
      ...(services.templates ? ['checklists' as const] : []),
      ...(services.assignments ? ['asignaciones' as const] : []),
      ...(services.inspectionHistory ? ['inspecciones' as const] : []),
    ]
  }
  return services.assignments ? ['bandeja'] : []
}

export function ActiveSession({ state, services, signOut }: {
  state: ActiveSessionState
  services: AppServices
  signOut: () => Promise<SignOutResult>
}) {
  // Moving the session controls into the authenticated header must not reset
  // a sign-out already in flight for the same user.
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    if (signingOut) return

    setSigningOut(true)
    setSignOutError(null)
    const result = await signOut()
    if (!result.ok) {
      setSignOutError(SIGN_OUT_ERROR)
      setSigningOut(false)
    }
  }

  const session = <SessionPanel state={state} signOutError={signOutError} signingOut={signingOut} onSignOut={handleSignOut} />
  if (state.status !== 'authenticated') return <AppShell>{session}</AppShell>

  return (
    <ConnectedShell role={state.role} sections={navigationSections(state.role, services)} session={session}>
      <AppRoutes state={state} services={services} />
    </ConnectedShell>
  )
}
