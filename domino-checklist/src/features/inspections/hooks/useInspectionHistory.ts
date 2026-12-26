import { useCallback, useEffect, useState } from 'react'
import type {
  InspectionHistoryClient, InspectionHistoryFilter, InspectionHistoryResult,
} from '../api/inspectionHistoryClient'

const UNAVAILABLE = {
  ok: false, reason: 'unavailable', message: 'No se pudo cargar el historial.',
} as const
const ALL: InspectionHistoryFilter = {}

type Read = {
  client: InspectionHistoryClient
  filter: InspectionHistoryFilter
  attempt: number
  result: InspectionHistoryResult
  workerIds: readonly string[]
}

export function useInspectionHistory(
  client: InspectionHistoryClient,
  filter: InspectionHistoryFilter = ALL,
  onUnauthorized?: () => void,
) {
  const [attempt, setAttempt] = useState(0)
  const [read, setRead] = useState<Read | null>(null)
  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      let response: InspectionHistoryResult
      try {
        response = await client.list(filter)
      } catch {
        response = UNAVAILABLE
      }
      if (!active) return
      const next = response
      setRead((previous) => {
        const unfiltered = Object.keys(filter).length === 0
        let workerIds = previous?.client === client ? previous.workerIds : []
        if (next.ok && unfiltered) workerIds = [...new Set(next.data.map((entry) => entry.workerId))]
        if (!next.ok && next.reason === 'unauthorized') workerIds = []
        return { client, filter, attempt, result: next, workerIds }
      })
      if (!next.ok && next.reason === 'unauthorized') onUnauthorized?.()
    }
    void load()
    return () => { active = false }
  }, [attempt, client, filter, onUnauthorized])

  const ownRead = read?.client === client ? read : null
  const current = ownRead?.filter === filter && ownRead.attempt === attempt ? ownRead : null
  return { result: current?.result, workerIds: ownRead?.workerIds ?? [], retry }
}
