import { Alert, Button, Stack, TextField, Typography } from '@mui/material'
import { useEffect, useState, type FormEvent } from 'react'
import { AREA_LABELS } from '../assignments/assignmentsClient'
import { TEMPLATE_AREAS } from '../templates/templatesClient'
import { formatSantiagoDateTime, historyDateBounds } from './historyCalendar'
import type {
  InspectionHistoryClient, InspectionHistoryFilter, InspectionHistoryResult,
} from './inspectionHistoryClient'

const EMPTY = { area: '', workerId: '', from: '', to: '' }
const UNAVAILABLE = {
  ok: false, reason: 'unavailable', message: 'No se pudo cargar el historial.',
} as const

type Query = { filter: InspectionHistoryFilter }
type Read = {
  client: InspectionHistoryClient
  query: Query
  result: InspectionHistoryResult
  workerIds: readonly string[]
}

export function InspectionHistoryPanel({ client }: { client: InspectionHistoryClient }) {
  const [draft, setDraft] = useState(EMPTY)
  const [query, setQuery] = useState<Query>({ filter: {} })
  const [read, setRead] = useState<Read | null>(null)
  const [validation, setValidation] = useState('')
  const ownRead = read?.client === client ? read : null
  const result = ownRead?.query === query ? ownRead.result : undefined

  useEffect(() => {
    let active = true
    async function load() {
      let response: InspectionHistoryResult
      try {
        response = await client.list(query.filter)
      } catch {
        response = UNAVAILABLE
      }
      if (!active) return
      const next = response
      setRead((previous) => {
        const unfiltered = Object.keys(query.filter).length === 0
        let workerIds = previous?.client === client ? previous.workerIds : []
        if (next.ok && unfiltered) workerIds = [...new Set(next.data.map((entry) => entry.workerId))]
        if (!next.ok && next.reason === 'unauthorized') workerIds = []
        return { client, query, result: next, workerIds }
      })
      if (!next.ok && next.reason === 'unauthorized') {
        setDraft((current) => ({ ...current, workerId: '' }))
      }
    }
    void load()
    return () => { active = false }
  }, [client, query])

  function update(key: keyof typeof EMPTY, value: string) {
    setDraft((current) => ({ ...current, [key]: value }))
    setValidation('')
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const dates = historyDateBounds(draft.from, draft.to)
    if (!dates.ok) {
      setValidation(dates.message)
      return
    }
    const area = TEMPLATE_AREAS.find((candidate) => candidate === draft.area)
    setValidation('')
    setQuery({ filter: {
      ...(area ? { area } : {}),
      ...(draft.workerId ? { workerId: draft.workerId } : {}),
      ...(dates.from ? { from: dates.from } : {}),
      ...(dates.to ? { to: dates.to } : {}),
    } })
  }

  function reset() {
    setDraft(EMPTY)
    setValidation('')
    setQuery({ filter: {} })
  }

  return (
    <Stack component="section" aria-labelledby="inspection-history-heading" spacing={2}>
      <Typography id="inspection-history-heading" component="h2" variant="h5">
        Historial de inspecciones
      </Typography>
      <Stack component="form" onSubmit={apply} spacing={1.5}>
        <TextField select label="Área" value={draft.area}
          onChange={(event) => update('area', event.target.value)}
          slotProps={{ select: { native: true } }}>
          <option value="">Todas las áreas</option>
          {TEMPLATE_AREAS.map((area) => <option key={area} value={area}>{AREA_LABELS[area]}</option>)}
        </TextField>
        <TextField label="Desde (fecha de Santiago)" type="date" value={draft.from}
          onChange={(event) => update('from', event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }} />
        <TextField label="Hasta (fecha de Santiago)" type="date" value={draft.to}
          onChange={(event) => update('to', event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }} helperText="Incluye todo el día seleccionado." />
        <TextField select label="Trabajador" value={draft.workerId}
          onChange={(event) => update('workerId', event.target.value)}
          slotProps={{ select: { native: true } }}>
          <option value="">Todos los trabajadores</option>
          {ownRead?.workerIds.map((id) => <option key={id} value={id}>{id}</option>)}
        </TextField>
        {validation && <Alert severity="error">{validation}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button type="submit" variant="contained" disabled={!result}>Aplicar filtros</Button>
          <Button type="button" variant="outlined" onClick={reset} disabled={!result}>Restablecer</Button>
        </Stack>
      </Stack>
      {!result && <Typography role="status">Cargando historial…</Typography>}
      {result?.ok === false && (result.reason === 'unauthorized'
        ? <Alert severity="error">No tienes permiso para consultar este historial.</Alert>
        : <Stack spacing={1}>
            <Alert severity="error">No se pudo cargar el historial.</Alert>
            <Button onClick={() => setQuery({ filter: query.filter })}>Reintentar</Button>
          </Stack>)}
      {result?.ok && result.data.length === 0 && (
        <Typography role="status">No hay inspecciones para los filtros seleccionados.</Typography>
      )}
      {result?.ok && result.data.map((attempt) => (
        <Stack key={attempt.attemptId} component="article" spacing={0.75}
          sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, overflowWrap: 'anywhere' }}>
          <Typography component="h3" variant="subtitle1">
            {attempt.title} · {AREA_LABELS[attempt.area]} · intento {attempt.attemptNo}
          </Typography>
          <Typography>Versión de la plantilla: v{attempt.version}</Typography>
          <Typography>Autor: {attempt.workerId}</Typography>
          <Typography>Enviada: {formatSantiagoDateTime(attempt.submittedAt)} (Santiago)</Typography>
          {attempt.answers.map((answer, index) => (
            <Stack key={index} spacing={0.25}>
              <Typography>{attempt.items[index]}: {answer.result === 'conforme' ? 'Conforme' : 'No conforme'}</Typography>
              {answer.observation && <Typography>Observación: {answer.observation}</Typography>}
            </Stack>
          ))}
        </Stack>
      ))}
    </Stack>
  )
}
