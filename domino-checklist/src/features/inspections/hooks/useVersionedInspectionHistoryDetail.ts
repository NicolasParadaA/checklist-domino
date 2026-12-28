import { useCallback, useEffect, useState } from 'react'
import type {
  VersionedInspectionHistoryDetailClient,
  VersionedInspectionHistoryDetailResult,
} from '../api/versionedInspectionHistoryClient'
import { isInspectionAttemptId } from '../model/inspectionHistoryNavigation'

const MISSING: VersionedInspectionHistoryDetailResult = { ok: false, reason: 'missing' }
const UNAVAILABLE: VersionedInspectionHistoryDetailResult = { ok: false, reason: 'unavailable' }

type Request = {
  readonly client: VersionedInspectionHistoryDetailClient
  readonly attemptId: string
}

type Read = {
  request: Request
  result: VersionedInspectionHistoryDetailResult
}

/**
 * Reads one exact dual-lane attempt for the current client and attempt id.
 * Each semantic transition and retry creates a fresh immutable request
 * identity, and a stored response is only exposed while it belongs to the
 * current request, so revisiting an earlier client, id or retry version never
 * resurfaces a previous result. Malformed ids never reach the client, and an
 * explicit unsupported capability stays distinguishable for the presentation.
 */
export function useVersionedInspectionHistoryDetail(
  client: VersionedInspectionHistoryDetailClient,
  attemptId: string,
) {
  const [request, setRequest] = useState<Request>(() => ({ client, attemptId }))
  const [read, setRead] = useState<Read | null>(null)
  const retry = useCallback(() => setRequest((current) => ({ ...current })), [])

  useEffect(() => {
    if (!isInspectionAttemptId(request.attemptId)) return
    let active = true
    async function load() {
      let response: VersionedInspectionHistoryDetailResult
      try {
        response = await request.client.read(request.attemptId)
      } catch {
        response = UNAVAILABLE
      }
      if (!active) return
      setRead({ request, result: response })
    }
    void load()
    return () => { active = false }
  }, [request])

  if (request.client !== client || request.attemptId !== attemptId) {
    // React retries this render before committing. Do not expose the old read meanwhile.
    setRequest({ client, attemptId })
    return { result: undefined, retry }
  }
  if (!isInspectionAttemptId(attemptId)) return { result: MISSING, retry }
  return { result: read?.request === request ? read.result : undefined, retry }
}
