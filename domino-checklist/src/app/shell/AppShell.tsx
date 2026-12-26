import type { ReactNode } from 'react'

export function AppShell({ children }: { children: ReactNode }) {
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
