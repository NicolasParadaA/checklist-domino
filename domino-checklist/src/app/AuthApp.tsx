import { useState } from 'react'
import { SessionStatus, SignInForm, useAuthSession } from '../features/auth'
import type { SupabaseConfig, SupabaseConfigResult } from '../shared/config/supabaseConfig'
import { ActiveSession } from './ActiveSession'
import { ConfigProblemScreen } from './ConfigProblemScreen'
import { createDeployedAppServices, type CreateAppServices } from './services/appServices'
import { AppShell } from './shell/AppShell'

export type AuthAppProps = {
  configResult: SupabaseConfigResult
  createServices?: CreateAppServices
}

function ConfiguredAuthApp({ config, createServices }: {
  config: SupabaseConfig
  createServices: CreateAppServices
}) {
  const [services] = useState(() => createServices(config))
  const { state, signIn, signOut } = useAuthSession(services.auth)

  if (state.status === 'initializing') {
    return <AppShell><SessionStatus>Restaurando sesión…</SessionStatus></AppShell>
  }
  if (state.status === 'signed-out') {
    return <AppShell><SignInForm signIn={signIn} /></AppShell>
  }
  return <ActiveSession key={state.userId} state={state} services={services} signOut={signOut} />
}

export function AuthApp({
  configResult,
  createServices = createDeployedAppServices,
}: AuthAppProps) {
  if (configResult.status === 'unconfigured') {
    // Fail closed before the Supabase SDK is ever initialized.
    return (
      <AppShell>
        <ConfigProblemScreen problem={configResult.problem} />
      </AppShell>
    )
  }

  return <ConfiguredAuthApp config={configResult.config} createServices={createServices} />
}
