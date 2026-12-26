import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useId, useState, type FormEvent } from 'react'
import type { SignInResult } from '../api/authClient'

export function SignInForm({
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
