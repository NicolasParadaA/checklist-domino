import { useState } from 'react'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { Tag } from 'primereact/tag'
import { Image } from 'primereact/image'
import { totals, type Inspection } from './overview'

const dateTime = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function InspectionSummary({ inspection }: { inspection: Inspection }) {
  const { score } = totals([inspection])
  return (
    <div className="space-y-2 wrap-anywhere">
      <h2 className="font-semibold">{inspection.site} · {dateTime.format(inspection.completedAt)}</h2>
      {inspection.snapshot && <>
        <p className="text-sm text-slate-600">Demo · {inspection.snapshot.title} · v{inspection.snapshot.version}</p>
        <p>Progreso: {inspection.snapshot.questions.filter(question => question.answer !== undefined).length} de {inspection.snapshot.questions.length} · Cumplimiento: {score === null ? 'Sin datos' : score + '%'}</p>
        {inspection.snapshot.general?.note && <p>Observación general: {inspection.snapshot.general.note}</p>}
        {inspection.snapshot.general?.photo && (
          <Image src={inspection.snapshot.general.photo.src} alt={'Evidencia general: ' + inspection.snapshot.general.photo.name}
            preview imageClassName="max-h-48 max-w-full object-contain" />
        )}
      </>}
      <p>Cumple: {inspection.complies} · No cumple: {inspection.doesNotComply}</p>
      <p>Hallazgos abiertos: {inspection.openFindings} · Acciones pendientes: {inspection.pendingActions}</p>
      {inspection.snapshot && (
        <ul aria-label="Puntos de la inspección" className="space-y-3">
          {inspection.snapshot.questions.map((question, index) => <li key={question.id} className="border-t border-slate-100 pt-3">
            <p className="font-medium">{index + 1}. {question.text} · {
              question.answer === undefined ? 'Sin responder' : question.answer === 'complies' ? 'Cumple' : question.answer === 'doesNotComply' ? 'No cumple' : 'No aplica'}</p>
            {question.finding && <p>Hallazgo abierto</p>}
            {question.evidence?.note && <p>Observación: {question.evidence.note}</p>}
            {question.evidence?.photo && (
              <Image src={question.evidence.photo.src} alt={'Evidencia del punto ' + (index + 1) + ': ' + question.evidence.photo.name}
                preview imageClassName="max-h-48 max-w-full object-contain" />
            )}
          </li>)}
        </ul>
      )}
      <p className="text-sm text-slate-600">El umbral del 90 % es una referencia de la demo, no una certificación.</p>
    </div>
  )
}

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
        {detail && <InspectionSummary inspection={detail} />}
      </Dialog>
    </>
  )
}
