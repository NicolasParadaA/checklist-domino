import { useCallback, useEffect, useState } from 'react'
import type { InspectionHistoryFilter } from '../api/inspectionHistoryClient'
import type {
  VersionedInspectionHistoryClient,
  VersionedInspectionHistoryResult,
} from '../api/versionedInspectionHistoryClient'

const UNAVAILABLE = {
  ok: false,
  reason: 'unavailable',
  message: 'No se pudo cargar el historial.',
} as const
const ALL: InspectionHistoryFilter = {}

type Read = {
  client: VersionedInspectionHistoryClient
  filter: InspectionHistoryFilter
  attempt: number
  result: VersionedInspectionHistoryResult
  workerIds: readonly string[]
}

/**
 * Loads the explicit dual-lane inspection history for one client and filter.
 * `filter` and `onUnauthorized` must keep a stable identity across renders:
 * both are effect dependencies and `filter` identity matches the stored read.
 * A response from a previous client, filter or retry attempt stays hidden.
 */
export function useVersionedInspectionHistory(
  client: VersionedInspectionHistoryClient,
  filter: InspectionHistoryFilter = ALL,
  onUnauthorized?: () => void,
) {
  const [attempt, setAttempt] = useState(0)
  const [read, setRead] = useState<Read | null>(null)
  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      let response: VersionedInspectionHistoryResult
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
