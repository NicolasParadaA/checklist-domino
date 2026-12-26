import type { ReactNode } from 'react'

export function SessionStatus({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-center gap-2 text-sm font-medium text-slate-700" role="status">
      <span aria-hidden="true" className="pi pi-clock text-blue-700" /> {children}
    </p>
  )
}
