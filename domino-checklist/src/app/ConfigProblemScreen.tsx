import { Message } from 'primereact/message'
import {
  SUPABASE_PUBLISHABLE_KEY_VARIABLE,
  SUPABASE_URL_VARIABLE,
  type SupabaseConfigProblem,
} from '../shared/config/supabaseConfig'

const CONFIG_PROBLEM_MESSAGES: Record<SupabaseConfigProblem, string> = {
  'missing-url': `Falta configurar ${SUPABASE_URL_VARIABLE}.`,
  'invalid-url': `${SUPABASE_URL_VARIABLE} debe ser una URL HTTPS válida del proyecto demo.`,
  'missing-publishable-key': `Falta configurar ${SUPABASE_PUBLISHABLE_KEY_VARIABLE}.`,
  'invalid-publishable-key': `${SUPABASE_PUBLISHABLE_KEY_VARIABLE} debe empezar con el prefijo sb_publishable_.`,
}

export function ConfigProblemScreen({ problem }: { problem: SupabaseConfigProblem }) {
  return (
    <>
      <Message severity="error" text={`No se puede iniciar sesión: ${CONFIG_PROBLEM_MESSAGES[problem]}`} />
      <p className="m-0 text-sm text-slate-600">
        El propietario debe definir las variables de entorno del cliente y recargar la página.
      </p>
    </>
  )
}
