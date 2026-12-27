import { useCallback, useEffect, useState } from 'react'
import type {
  InspectionHistoryDetailClient,
  InspectionHistoryDetailResult,
} from '../api/inspectionHistoryClient'
import { isInspectionAttemptId } from '../model/inspectionHistoryNavigation'

const MISSING: InspectionHistoryDetailResult = { ok: false, reason: 'missing' }
const UNAVAILABLE: InspectionHistoryDetailResult = { ok: false, reason: 'unavailable' }

type Read = {
  client: InspectionHistoryDetailClient
  attemptId: string
  version: number
  result: InspectionHistoryDetailResult
}

/**
 * Reads one exact attempt for the current client and attempt id. The stored
 * response is only exposed while it matches the requested client, id and retry
 * version, so navigation and service changes never show a previous attempt.
 */
export function useInspectionHistoryDetail(
  client: InspectionHistoryDetailClient,
  attemptId: string,
) {
  const [version, setVersion] = useState(0)
  const [read, setRead] = useState<Read | null>(null)
  const retry = useCallback(() => setVersion((value) => value + 1), [])
  const valid = isInspectionAttemptId(attemptId)

  useEffect(() => {
    if (!valid) return
    let active = true
    async function load() {
      let response: InspectionHistoryDetailResult
      try {
        response = await client.read(attemptId)
      } catch {
        response = UNAVAILABLE
      }
      if (!active) return
      setRead({ client, attemptId, version, result: response })
    }
    void load()
    return () => { active = false }
  }, [attemptId, client, valid, version])

  if (!valid) return { result: MISSING, retry }
  const current = read?.client === client && read.attemptId === attemptId && read.version === version
    ? read
    : null
  return { result: current?.result, retry }
}
