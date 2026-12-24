import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { AssignmentForm } from '../assignments/AssignmentForm'
import { AssignmentInbox } from '../assignments/AssignmentInbox'
import { InspectionHome } from '../inspections/InspectionHome'
import { InspectionHistoryPanel } from '../inspections/InspectionHistoryPanel'
import {
  SUPABASE_PUBLISHABLE_KEY_VARIABLE,
  SUPABASE_URL_VARIABLE,
  type SupabaseConfig,
  type SupabaseConfigProblem,
  type SupabaseConfigResult,
} from '../lib/supabaseConfig'
import { ConnectedNavigation } from '../preveo/ConnectedNavigation'
import { SECTION_PATHS, type ConnectedSectionId } from '../preveo/connectedSections'
import { TemplatesPanel } from '../templates/TemplatesPanel'
import { APP_ROLE_LABELS, type AppRole } from './appRole'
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

type ShellNavigation = { role: AppRole; sections: readonly ConnectedSectionId[] }

function ConnectedShell({ children, session, role, sections }: ShellNavigation & {
  children: ReactNode
  session: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const main = useRef<HTMLElement>(null)
  const previousPathname = useRef(location.pathname)
  const shortcut = role === 'admin' && sections.includes('asignaciones')
    ? { path: SECTION_PATHS.asignaciones, label: 'Crear asignación', icon: 'pi-calendar' }
    : role === 'worker' && sections.includes('bandeja')
      ? { path: SECTION_PATHS.bandeja, label: 'Ir a mi bandeja', icon: 'pi-inbox' }
      : null

  useEffect(() => {
    if (previousPathname.current === location.pathname) return
    previousPathname.current = location.pathname
    main.current?.focus({ preventScroll: true })
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
  }, [location.pathname])

  return (
    <div className="preveo-shell relative min-h-screen bg-slate-50 font-sans text-slate-900 lg:flex">
      <aside id="preveo-navigation" className={`${open ? 'block' : 'hidden'} absolute inset-x-4 top-16 z-10 max-h-3/4 overflow-y-auto rounded-2xl bg-blue-950 p-4 text-white shadow-lg lg:sticky lg:inset-x-auto lg:top-0 lg:flex lg:h-screen lg:max-h-none lg:w-60 lg:shrink-0 lg:flex-col lg:rounded-none lg:shadow-none xl:w-64`}>
        <ConnectedNavigation role={role} availableSections={sections} onNavigate={() => setOpen(false)} />
      </aside>
      <main ref={main} tabIndex={-1} className="min-w-0 flex-1 p-4 sm:p-6 xl:p-8">
        <div className="mx-auto w-full max-w-7xl space-y-6">
          <header className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <Button type="button" icon="pi pi-bars" text rounded aria-label="Menú PREVEO"
                  aria-expanded={open} aria-controls="preveo-navigation"
                  className="min-h-11 min-w-11 lg:hidden" onClick={() => setOpen((previous) => !previous)} />
                <h1 className="m-0 text-2xl font-bold tracking-tight sm:text-3xl">Hola, equipo</h1>
              </div>
              <p className="m-0 text-slate-600">Tu prevención, simple y bajo control.</p>
            </div>
            {session}
          </header>
          {shortcut && location.pathname !== shortcut.path && (
            <Link to={shortcut.path} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white no-underline hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              <span aria-hidden="true" className={`pi ${shortcut.icon}`} /> {shortcut.label}
            </Link>
          )}
          {children}
        </div>
      </main>
    </div>
  )
}

function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="preveo-shell min-h-screen bg-slate-50 font-sans text-slate-900">
      <main id="inicio" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-md px-4 py-8 sm:px-8">
        <div className="flex flex-col gap-6">
          <h1 className="m-0 flex items-center gap-2 text-3xl font-bold tracking-tight">
            <span aria-hidden="true" className="pi pi-shield text-blue-700" /> PREVEO
          </h1>
          {children}
        </div>
      </main>
    </div>
  )
}

function ConfigProblemScreen({ problem }: { problem: SupabaseConfigProblem }) {
  return (
    <AppShell>
      <Message severity="error" text={`No se puede iniciar sesión: ${CONFIG_PROBLEM_MESSAGES[problem]}`} />
      <p className="m-0 text-sm text-slate-600">
        El propietario debe definir las variables de entorno del cliente y recargar la página.
      </p>
    </AppShell>
  )
}

function SessionStatus({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-center gap-2 text-sm font-medium text-slate-700" role="status">
      <span aria-hidden="true" className="pi pi-clock text-blue-700" /> {children}
    </p>
  )
}

function SignInForm({
  signIn,
}: {
  signIn: (email: string, password: string) => Promise<SignInResult>
}) {
  const formId = useId()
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
    <form aria-labelledby={`${formId}-heading`} onSubmit={handleSubmit} noValidate
      className="grid gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={`${formId}-heading`} className="m-0 text-xl font-semibold">Iniciar sesión</h2>
      <div className="grid min-w-0 gap-1">
        <label htmlFor={`${formId}-email`} className="text-sm font-medium">Correo</label>
        <InputText id={`${formId}-email`} type="email" autoComplete="username" value={email}
          onChange={(event) => setEmail(event.target.value)} className="min-h-11 w-full min-w-0" />
      </div>
      <div className="grid min-w-0 gap-1">
        <label htmlFor={`${formId}-password`} className="text-sm font-medium">Contraseña</label>
        <InputText id={`${formId}-password`} type="password" autoComplete="current-password" value={password}
          onChange={(event) => setPassword(event.target.value)} className="min-h-11 w-full min-w-0" />
      </div>
      {error ? <Message severity="error" text={error} /> : null}
      <Button type="submit" label={submitting ? 'Ingresando…' : 'Ingresar'} disabled={submitting} />
      <p className="m-0 text-sm text-slate-600">
        No hay registro público. Las cuentas de la demo las crea el propietario del proyecto.
      </p>
    </form>
  )
}

function SessionPanel({ state, signOutError, signingOut, onSignOut }: {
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

function ActiveSessionShell({ state, client, signOut }: {
  state: ActiveSessionState
  client: AuthClient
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

  const navigation: ShellNavigation = {
    role: state.role,
    sections: state.role === 'admin' ? [
      ...(client.templates ? ['checklists' as const] : []),
      ...(client.assignments ? ['asignaciones' as const] : []),
      ...(client.inspectionHistory ? ['inspecciones' as const] : []),
    ] : client.assignments ? ['bandeja'] : [],
  }

  return (
    <ConnectedShell {...navigation} session={session}>
      <Routes>
        {state.role === 'admin' ? (
          <>
            <Route path={SECTION_PATHS.inicio} element={client.inspectionHistory ? (
              <InspectionHome key={`inspection-home:${state.userId}`} client={client.inspectionHistory} />
            ) : <></>} />
            {client.templates ? (
              <Route path={SECTION_PATHS.checklists} element={
                <section aria-label="Biblioteca de checklists">
                  <TemplatesPanel key={`templates:${state.userId}`} client={client.templates} />
                </section>
              } />
            ) : null}
            {client.assignments ? (
              <Route path={SECTION_PATHS.asignaciones} element={
                <section aria-label="Asignaciones de checklists">
                  <AssignmentForm key={`assignment-form:${state.userId}`} client={client.assignments} />
                </section>
              } />
            ) : null}
            {client.inspectionHistory ? (
              <Route path={SECTION_PATHS.inspecciones} element={
                <section aria-label="Historial administrativo">
                  <InspectionHistoryPanel key={state.userId} client={client.inspectionHistory} />
                </section>
              } />
            ) : null}
          </>
        ) : (
          <>
            <Route path={SECTION_PATHS.inicio} element={client.assignments
              ? <Navigate to={SECTION_PATHS.bandeja} replace />
              : <></>} />
            {client.assignments ? (
              <Route path={SECTION_PATHS.bandeja} element={
                <section aria-label="Bandeja del trabajador">
                  <AssignmentInbox key={state.userId} client={client.assignments} inspections={client.inspections} />
                </section>
              } />
            ) : null}
          </>
        )}
        <Route path="*" element={<Navigate to={SECTION_PATHS.inicio} replace />} />
      </Routes>
    </ConnectedShell>
  )
}

function ConfiguredAuthApp({ config, createClient }: { config: SupabaseConfig; createClient: CreateAuthClient }) {
  const [client] = useState(() => createClient(config))
  const { state, signIn, signOut } = useAuthSession(client)

  if (state.status === 'initializing') return <AppShell><SessionStatus>Restaurando sesión…</SessionStatus></AppShell>
  if (state.status === 'signed-out') return <AppShell><SignInForm signIn={signIn} /></AppShell>
  return <ActiveSessionShell key={state.userId} state={state} client={client} signOut={signOut} />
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
