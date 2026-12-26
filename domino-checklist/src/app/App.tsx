import { AuthApp } from './AuthApp'
import type { CreateAppServices } from './services/appServices'
import { readSupabaseConfig, type SupabaseEnv } from '../shared/config/supabaseConfig'

export type AppProps = {
  env?: SupabaseEnv
  createServices?: CreateAppServices
}

/** Explicit allowlist: only these owner-managed variables reach the browser config. */
function readBrowserEnv(): SupabaseEnv {
  return {
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  }
}

function App({ env = readBrowserEnv(), createServices }: AppProps) {
  return <AuthApp configResult={readSupabaseConfig(env)} createServices={createServices} />
}

export default App
