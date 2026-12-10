import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { TemplateArea } from '../templates/templatesClient'
import type { AssignmentWorker, AssignmentsClient, PublishedAssignmentVersion } from './assignmentsClient'

const AREA_LABELS: Record<TemplateArea, string> = {
  premises: 'Instalaciones', vehicles: 'Vehículos', prevention: 'Prevención',
}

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
    <Stack component="section" aria-labelledby="assignments-heading" spacing={2}>
      <Typography id="assignments-heading" component="h2" variant="h5">Asignar checklist</Typography>
      {load === 'loading' && <Typography role="status">Cargando versiones publicadas…</Typography>}
      {load === 'error' && <Alert severity="error">No pudimos cargar las versiones publicadas y los trabajadores.</Alert>}
      <Box component="form" onSubmit={submit} noValidate>
        <Stack spacing={2}>
          <TextField select required label="Versión publicada" value={versionId} disabled={busy}
            onChange={(event) => change(setVersionId, event.target.value)}
            slotProps={{ select: { native: true } }}>
            <option value="">Selecciona una versión publicada</option>
            {versions.map((version) => (
              <option key={version.id} value={version.id}>{versionLabel(version)}</option>
            ))}
          </TextField>
          <TextField select required label="Trabajador" value={workerId} disabled={busy}
            onChange={(event) => change(setWorkerId, event.target.value)}
            slotProps={{ select: { native: true } }}>
            <option value="">Selecciona un trabajador</option>
            {workers.map((worker) => (
              <option key={worker.id} value={worker.id}>{workerLabel(worker)}</option>
            ))}
          </TextField>
          <TextField required type="date" label="Fecha de vencimiento" value={dueOn} disabled={busy}
            onChange={(event) => change(setDueOn, event.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            helperText="Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria." />
          {load === 'ready' && versions.length === 0 && (
            <Typography>No hay versiones publicadas todavía.</Typography>
          )}
          {load === 'ready' && workers.length === 0 && (
            <Typography>No hay trabajadores disponibles.</Typography>
          )}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <Button type="submit" variant="contained" disabled={!canSubmit}>
              {submitting ? 'Asignando…' : 'Asignar checklist'}
            </Button>
            <Button variant="outlined" onClick={() => void refresh()} disabled={busy}>Actualizar opciones</Button>
          </Stack>
          <Typography variant="body2" color="text.secondary">
            Solo se asignan versiones publicadas. Una publicación nueva aparece al usar Actualizar opciones.
          </Typography>
        </Stack>
      </Box>
      {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}
    </Stack>
  )
}
