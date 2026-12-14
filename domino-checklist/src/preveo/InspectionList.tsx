import { useState } from 'react'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { Tag } from 'primereact/tag'
import { totals, type Inspection } from './overview'

const dateTime = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function InspectionList({ rows }: { rows: Inspection[] }) {
  const [detail, setDetail] = useState<Inspection | null>(null)
  if (!rows.length) return <p>No hay inspecciones finalizadas para estos filtros.</p>
  return (
    <>
      <ul className="divide-y divide-slate-100">
        {rows.map(row => {
          const { score } = totals([row])
          const date = dateTime.format(row.completedAt)
          return (
            <li key={row.id}>
              <Button text severity="secondary" className="min-h-11 w-full gap-3 px-0 py-3 text-left" onClick={() => setDetail(row)}>
                <span aria-hidden="true" className="pi pi-file rounded-xl bg-slate-100 p-2 text-lg text-slate-600" />
                <span className="min-w-0 flex-1 text-sm text-slate-900">
                  <strong className="block">{row.site}</strong>
                  <time dateTime={row.completedAt.toISOString()} className="text-slate-600">{date}</time>
                </span>
                {score === null ? <span>Sin datos</span> : (
                  <Tag severity={score >= 90 ? 'success' : 'warning'} value={
                    <span className="inline-flex items-center gap-1 text-slate-950">
                      <span aria-hidden="true" className={score >= 90 ? 'pi pi-check' : 'pi pi-exclamation-triangle'} />
                      {score}%
                    </span>
                  } />
                )}
              </Button>
            </li>
          )
        })}
      </ul>
      <Dialog header="Resumen de inspección" visible={detail !== null} onHide={() => setDetail(null)} className="mx-4 w-full max-w-md">
        {detail && (
          <div className="space-y-2">
            <h3 className="font-semibold">{detail.site} · {dateTime.format(detail.completedAt)}</h3>
            <p>Cumple: {detail.complies} · No cumple: {detail.doesNotComply}</p>
            <p>Hallazgos abiertos: {detail.openFindings} · Acciones pendientes: {detail.pendingActions}</p>
            <p className="text-sm text-slate-600">El umbral del 90 % es una referencia de la demo, no una certificación.</p>
          </div>
        )}
      </Dialog>
    </>
  )
}
