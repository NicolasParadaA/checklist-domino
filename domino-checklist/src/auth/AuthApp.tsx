import { Button as PrimeButton } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useState, type FormEvent, type ReactNode } from 'react'
import { AssignmentForm } from '../assignments/AssignmentForm'
import { AssignmentInbox } from '../assignments/AssignmentInbox'
import {
  SUPABASE_PUBLISHABLE_KEY_VARIABLE,
  SUPABASE_URL_VARIABLE,
  type SupabaseConfig,
  type SupabaseConfigProblem,
  type SupabaseConfigResult,
} from '../lib/supabaseConfig'
import { TemplatesPanel } from '../templates/TemplatesPanel'
import { APP_ROLE_LABELS } from './appRole'
import {
  createAuthClient as createSupabaseAuthClient,
  type AuthClient,
  type SignInResult,
  type SignOutResult,
} from './authClient'
import {
  useAuthSession,
  type ActiveSessionState,
  type ProfileDenialReason,
} from './useAuthSession'

export type CreateAuthClient = (config: SupabaseConfig) => AuthClient

const CONFIG_PROBLEM_MESSAGES: Record<SupabaseConfigProblem, string> = {
  'missing-url': `Falta configurar ${SUPABASE_URL_VARIABLE}.`,
  'invalid-url': `${SUPABASE_URL_VARIABLE} debe ser una URL HTTPS válida del proyecto demo.`,
  'missing-publishable-key': `Falta configurar ${SUPABASE_PUBLISHABLE_KEY_VARIABLE}.`,
  'invalid-publishable-key': `${SUPABASE_PUBLISHABLE_KEY_VARIABLE} debe empezar con el prefijo sb_publishable_.`,
}

const DENIAL_MESSAGES: Record<ProfileDenialReason, string> = {
  missing: 'Tu cuenta no tiene un perfil autorizado. Contacta al administrador.',
  'invalid-role': 'Tu perfil tiene un rol no permitido. Contacta al administrador.',
  error: 'No pudimos verificar tu rol. Inténtalo de nuevo más tarde.',
}

const SIGN_OUT_ERROR = 'No se pudo cerrar sesión. Inténtalo de nuevo.'

export type AuthAppProps = {
  configResult: SupabaseConfigResult
  createAuthClient?: CreateAuthClient
}

function AppShell({ children }: { children: ReactNode }) {
  return (
    <main className="app-shell">
      <h1>Checklist Dominó</h1>
      {children}
    </main>
  )
}

function ConfigProblemScreen({ problem }: { problem: SupabaseConfigProblem }) {
  return (
    <AppShell>
      <Message
        className="session-message"
        severity="error"
        text={`No se puede iniciar sesión: ${CONFIG_PROBLEM_MESSAGES[problem]}`}
      />
      <p className="session-config-note">
        El propietario debe definir las variables de entorno del cliente y recargar la página.
      </p>
    </AppShell>
  )
}

function SessionLoading() {
  return (
    <div className="session-progress" role="status">
      <i className="pi pi-spinner pi-spin" aria-hidden="true" />
      <span>Restaurando sesión…</span>
    </div>
  )
}

function SignInForm({
  signIn,
}: {
  signIn: (email: string, password: string) => Promise<SignInResult>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    setSubmitting(true)
    setError(null)
    const result = await signIn(email.trim(), password)
    if (!result.ok) setError(result.message)
    setSubmitting(false)
  }

  return (
    <form className="sign-in" onSubmit={handleSubmit} noValidate>
      <h2>Iniciar sesión</h2>
      <div className="sign-in__field">
        <label htmlFor="sign-in-email">Correo</label>
        <InputText
          id="sign-in-email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <div className="sign-in__field">
        <label htmlFor="sign-in-password">Contraseña</label>
        <InputText
          id="sign-in-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      {error ? <Message severity="error" text={error} /> : null}
      <PrimeButton
        type="submit"
        label={submitting ? 'Ingresando…' : 'Ingresar'}
        disabled={submitting}
        loading={submitting}
        loadingIcon="pi pi-spinner pi-spin"
      />
      <p className="sign-in__note">
        No hay registro público. Las cuentas de la demo las crea el propietario del proyecto.
      </p>
    </form>
  )
}

function SessionPanel({
  state,
  signOut,
}: {
  state: ActiveSessionState
  signOut: () => Promise<SignOutResult>
}) {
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

  return (
    <section className="session-panel">
      <h2>Sesión iniciada</h2>
      {state.status === 'resolving-role' ? (
        <div className="session-progress" role="status">
          <i className="pi pi-spinner pi-spin" aria-hidden="true" />
          <span>Verificando rol…</span>
        </div>
      ) : null}
      {state.status === 'authenticated' ? (
        <p>Rol asignado: {APP_ROLE_LABELS[state.role]}</p>
      ) : null}
      {state.status === 'profile-denied' ? (
        <Message className="session-message" severity="error" text={DENIAL_MESSAGES[state.reason]} />
      ) : null}
      {signOutError ? <Message className="session-message" severity="error" text={signOutError} /> : null}
      <PrimeButton type="button" label="Cerrar sesión" outlined onClick={handleSignOut} disabled={signingOut} />
    </section>
  )
}

function ConfiguredAuthApp({
  config,
  createClient,
}: {
  config: SupabaseConfig
  createClient: CreateAuthClient
}) {
  const [client] = useState(() => createClient(config))
  const { state, signIn, signOut } = useAuthSession(client)

  return (
    <AppShell>
      {state.status === 'initializing' ? <SessionLoading /> : null}
      {state.status === 'signed-out' ? <SignInForm signIn={signIn} /> : null}
      {state.status !== 'initializing' && state.status !== 'signed-out' ? (
        <SessionPanel state={state} signOut={signOut} />
      ) : null}
      {state.status === 'authenticated' && state.role === 'admin' && client.templates ? (
        <TemplatesPanel key={state.userId} client={client.templates} />
      ) : null}
      {state.status === 'authenticated' && state.role === 'admin' && client.assignments ? (
        <AssignmentForm key={state.userId} client={client.assignments} />
      ) : null}
      {state.status === 'authenticated' && state.role === 'worker' && client.assignments ? (
        <AssignmentInbox key={state.userId} client={client.assignments} inspections={client.inspections} />
      ) : null}
    </AppShell>
  )
}

export function AuthApp({
  configResult,
  createAuthClient = createSupabaseAuthClient,
}: AuthAppProps) {
  if (configResult.status === 'unconfigured') {
    // Fail closed before the Supabase SDK is ever initialized.
    return <ConfigProblemScreen problem={configResult.problem} />
  }

  return <ConfiguredAuthApp config={configResult.config} createClient={createAuthClient} />
}
