import { Button } from 'primereact/button'
import { InputText } from 'primereact/inputtext'
import { Message } from 'primereact/message'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { AssignmentWorker, AssignmentsClient, PublishedAssignmentVersion } from '../api/assignmentsClient'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'

type Notice = { severity: 'error' | 'success'; text: string }

function versionLabel(version: PublishedAssignmentVersion): string {
  return `${version.title} · ${AREA_LABELS[version.area]} · v${version.version}`
}

/** The workers RPC may expose no email; ids stay unique so the option does too. */
function workerLabel(worker: AssignmentWorker): string {
  return worker.email ?? worker.id
}

export function AssignmentForm({ client }: { client: AssignmentsClient }) {
  const latestRequest = useRef(0)
  const [versions, setVersions] = useState<readonly PublishedAssignmentVersion[]>([])
  const [workers, setWorkers] = useState<readonly AssignmentWorker[]>([])
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [versionId, setVersionId] = useState('')
  const [workerId, setWorkerId] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [ambiguous, setAmbiguous] = useState(false)
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    const request = ++latestRequest.current
    void Promise.all([client.listPublished(), client.listWorkers()]).then(([published, available]) => {
      // Discard a response that arrived after unmount or after a newer request.
      if (request !== latestRequest.current) return
      if (!published.ok || !available.ok) {
        setLoad('error')
        return
      }
      setVersions(published.data)
      setWorkers(available.data)
      setLoad('ready')
    })
    return () => { latestRequest.current += 1 }
  }, [client])

  async function refresh() {
    const request = ++latestRequest.current
    setLoad('loading')
    setNotice(null)
    const [published, available] = await Promise.all([client.listPublished(), client.listWorkers()])
    if (request !== latestRequest.current) return
    if (!published.ok || !available.ok) {
      setLoad('error')
      return
    }
    setVersions(published.data)
    setWorkers(available.data)
    setVersionId((value) => (published.data.some((entry) => entry.id === value) ? value : ''))
    setWorkerId((value) => (available.data.some((entry) => entry.id === value) ? value : ''))
    setNeedsRefresh(false)
    setLoad('ready')
  }

  const busy = submitting || load === 'loading'
  const canSubmit = load === 'ready' && !busy && !ambiguous && !needsRefresh &&
    versionId !== '' && workerId !== '' && dueOn !== ''

  function change(setter: (value: string) => void, value: string) {
    setter(value)
    setNotice(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return
    const version = versions.find((entry) => entry.id === versionId)
    const worker = workers.find((entry) => entry.id === workerId)
    if (!version || !worker) return

    setSubmitting(true)
    setNotice(null)
    // The adapter sends the calendar date verbatim; never build an instant from it.
    const result = await client.create({ versionId, workerId, dueOn })
    setSubmitting(false)
    if (result.ok) {
      const target = `${versionLabel(version)} para ${workerLabel(worker)} vence el ${dueOn}`
      setNotice({ severity: 'success', text: `Asignación creada: ${target} y aparecerá en su bandeja.` })
      setVersionId('')
      setWorkerId('')
      setDueOn('')
      return
    }
    if (result.reason === 'unconfirmed') {
      setAmbiguous(true)
      setNotice({ severity: 'error',
        text: 'No pudimos confirmar la asignación. Verifica la bandeja del trabajador antes de volver a intentar; recarga la página para asignar de nuevo.' })
      return
    }
    if (result.reason === 'stale') {
      setNeedsRefresh(true)
      setNotice({ severity: 'error',
        text: 'La versión ya no está publicada o el trabajador ya no existe. Actualiza las opciones antes de volver a intentar.' })
      return
    }
    setNotice({ severity: 'error', text: result.reason === 'unauthorized'
      ? 'No tienes permiso para asignar checklists.'
      : 'Revisa la versión, el trabajador y la fecha de vencimiento.' })
  }

  return (
    <section className="grid gap-4 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-slate-900 sm:p-6"
      aria-labelledby="assignments-heading">
      <h2 id="assignments-heading" className="m-0 text-xl font-semibold">Asignar checklist</h2>
      {load === 'loading' && <p role="status" className="m-0">Cargando versiones publicadas…</p>}
      {load === 'error' && <Message severity="error" text="No pudimos cargar las versiones publicadas y los trabajadores." />}
      <form className="grid gap-4" aria-labelledby="assignments-heading" onSubmit={submit} noValidate>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            <span>Versión publicada <span aria-hidden="true">*</span></span>
            <select className="p-inputtext p-component min-h-11 w-full min-w-0" required value={versionId} disabled={busy}
              onChange={(event) => change(setVersionId, event.target.value)}>
              <option value="">Selecciona una versión publicada</option>
              {versions.map((version) => (
                <option key={version.id} value={version.id}>{versionLabel(version)}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            <span>Trabajador <span aria-hidden="true">*</span></span>
            <select className="p-inputtext p-component min-h-11 w-full min-w-0" required value={workerId} disabled={busy}
              onChange={(event) => change(setWorkerId, event.target.value)}>
              <option value="">Selecciona un trabajador</option>
              {workers.map((worker) => (
                <option key={worker.id} value={worker.id}>{workerLabel(worker)}</option>
              ))}
            </select>
          </label>
          <div className="grid min-w-0 gap-1">
            <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
              <span>Fecha de vencimiento <span aria-hidden="true">*</span></span>
              <InputText className="min-h-11 w-full min-w-0" required type="date" value={dueOn} disabled={busy}
                aria-describedby="assignment-date-help" onChange={(event) => change(setDueOn, event.target.value)} />
            </label>
            <p id="assignment-date-help" className="m-0 text-xs text-slate-600">
              Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.
            </p>
          </div>
          {load === 'ready' && versions.length === 0 && <p className="m-0">No hay versiones publicadas todavía.</p>}
          {load === 'ready' && workers.length === 0 && <p className="m-0">No hay trabajadores disponibles.</p>}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" label={submitting ? 'Asignando…' : 'Asignar checklist'} disabled={!canSubmit} />
          <Button type="button" label="Actualizar opciones" outlined onClick={() => void refresh()} disabled={busy} />
        </div>
        <p className="m-0 text-sm text-slate-600">
          Solo se asignan versiones publicadas. Una publicación nueva aparece al usar Actualizar opciones.
        </p>
      </form>
      {notice && <Message severity={notice.severity} text={notice.text} />}
    </section>
  )
}
