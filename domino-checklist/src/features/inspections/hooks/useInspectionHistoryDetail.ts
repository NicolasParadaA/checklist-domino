import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  InspectionHistoryDetailClient,
  InspectionHistoryDetailResult,
} from '../api/inspectionHistoryClient'
import { isInspectionAttemptId } from '../model/inspectionHistoryNavigation'

const MISSING: InspectionHistoryDetailResult = { ok: false, reason: 'missing' }
const UNAVAILABLE: InspectionHistoryDetailResult = { ok: false, reason: 'unavailable' }

type Request = {
  client: InspectionHistoryDetailClient
  attemptId: string
  version: number
}

type Read = {
  request: Request
  result: InspectionHistoryDetailResult
}

/**
 * Reads one exact attempt for the current client and attempt id. Each semantic
 * transition and retry creates a fresh immutable request identity, and a stored
 * response is only exposed while it belongs to the current request, so revisiting
 * an earlier client, id or retry version never resurfaces a previous result.
 */
export function useInspectionHistoryDetail(
  client: InspectionHistoryDetailClient,
  attemptId: string,
) {
  const [version, setVersion] = useState(0)
  const [read, setRead] = useState<Read | null>(null)
  const retry = useCallback(() => setVersion((value) => value + 1), [])
  const valid = isInspectionAttemptId(attemptId)
  const request = useMemo<Request | null>(
    () => (valid ? { client, attemptId, version } : null),
    [attemptId, client, valid, version],
  )

  useEffect(() => {
    if (!request) return
    const currentRequest = request
    let active = true
    async function load() {
      let response: InspectionHistoryDetailResult
      try {
        response = await currentRequest.client.read(currentRequest.attemptId)
      } catch {
        response = UNAVAILABLE
      }
      if (!active) return
      setRead({ request: currentRequest, result: response })
    }
    void load()
    return () => { active = false }
  }, [request])

  if (!request) return { result: MISSING, retry }
  const current = read?.request === request ? read : null
  return { result: current?.result, retry }
}
