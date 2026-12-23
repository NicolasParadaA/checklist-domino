import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useState, type FormEvent, type ReactNode } from 'react'
import { AssignmentForm } from '../assignments/AssignmentForm'
import { AssignmentInbox } from '../assignments/AssignmentInbox'
import { InspectionHistoryPanel } from '../inspections/InspectionHistoryPanel'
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
    <Box component="main" sx={{ maxWidth: 460, mx: 'auto', px: 2, py: 8 }}>
      <Stack spacing={3}>
        <Typography variant="h4" component="h1">
          Checklist Dominó
        </Typography>
        {children}
      </Stack>
    </Box>
  )
}

function ConfigProblemScreen({ problem }: { problem: SupabaseConfigProblem }) {
  return (
    <AppShell>
      <Alert severity="error">
        {`No se puede iniciar sesión: ${CONFIG_PROBLEM_MESSAGES[problem]}`}
      </Alert>
      <Typography variant="body2" color="text.secondary">
        El propietario debe definir las variables de entorno del cliente y recargar la página.
      </Typography>
    </AppShell>
  )
}

function SessionLoading() {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }} role="status">
      <CircularProgress size={20} />
      <Typography>Restaurando sesión…</Typography>
    </Stack>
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
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <Stack spacing={2}>
        <Typography variant="h5" component="h2">
          Iniciar sesión
        </Typography>
        <TextField
          label="Correo"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          fullWidth
        />
        <TextField
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          fullWidth
        />
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Button type="submit" variant="contained" disabled={submitting}>
          {submitting ? 'Ingresando…' : 'Ingresar'}
        </Button>
        <Typography variant="body2" color="text.secondary">
          No hay registro público. Las cuentas de la demo las crea el propietario del proyecto.
        </Typography>
      </Stack>
    </Box>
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
    <Stack spacing={2}>
      <Typography variant="h5" component="h2">
        Sesión iniciada
      </Typography>
      {state.status === 'resolving-role' ? (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }} role="status">
          <CircularProgress size={20} />
          <Typography>Verificando rol…</Typography>
        </Stack>
      ) : null}
      {state.status === 'authenticated' ? (
        <Typography>Rol asignado: {APP_ROLE_LABELS[state.role]}</Typography>
      ) : null}
      {state.status === 'profile-denied' ? (
        <Alert severity="error">{DENIAL_MESSAGES[state.reason]}</Alert>
      ) : null}
      {signOutError ? <Alert severity="error">{signOutError}</Alert> : null}
      <Button variant="outlined" onClick={handleSignOut} disabled={signingOut}>
        Cerrar sesión
      </Button>
    </Stack>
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
        <TemplatesPanel key={`templates:${state.userId}`} client={client.templates} />
      ) : null}
      {state.status === 'authenticated' && state.role === 'admin' && client.assignments ? (
        <AssignmentForm key={`assignment-form:${state.userId}`} client={client.assignments} />
      ) : null}
      {state.status === 'authenticated' && state.role === 'admin' && client.inspectionHistory ? (
        <InspectionHistoryPanel key={state.userId} client={client.inspectionHistory} />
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
