import { useEffect, useRef, useState } from 'react'
import type {
  AssignmentWorker,
  AssignmentsClient,
  PublishedAssignmentVersion,
} from '../api/assignmentsClient'

export type AssignmentFormNotice =
  | {
      readonly kind: 'created'
      readonly version: PublishedAssignmentVersion
      readonly worker: AssignmentWorker
      readonly dueOn: string
    }
  | {
      readonly kind: 'failure'
      readonly reason: 'unconfirmed' | 'stale' | 'unauthorized' | 'invalid'
    }

export function useAssignmentForm(client: AssignmentsClient) {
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
  const [notice, setNotice] = useState<AssignmentFormNotice | null>(null)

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

  function changeVersion(value: string) {
    setVersionId(value)
    setNotice(null)
  }

  function changeWorker(value: string) {
    setWorkerId(value)
    setNotice(null)
  }

  function changeDueOn(value: string) {
    setDueOn(value)
    setNotice(null)
  }

  async function submit() {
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
      setNotice({ kind: 'created', version, worker, dueOn })
      setVersionId('')
      setWorkerId('')
      setDueOn('')
      return
    }
    if (result.reason === 'unconfirmed') {
      setAmbiguous(true)
      setNotice({ kind: 'failure', reason: 'unconfirmed' })
      return
    }
    if (result.reason === 'stale') {
      setNeedsRefresh(true)
      setNotice({ kind: 'failure', reason: 'stale' })
      return
    }
    setNotice({ kind: 'failure', reason: result.reason === 'unauthorized' ? 'unauthorized' : 'invalid' })
  }

  return {
    versions,
    workers,
    load,
    versionId,
    workerId,
    dueOn,
    submitting,
    ambiguous,
    needsRefresh,
    busy,
    canSubmit,
    notice,
    changeVersion,
    changeWorker,
    changeDueOn,
    refresh,
    submit,
  }
}
