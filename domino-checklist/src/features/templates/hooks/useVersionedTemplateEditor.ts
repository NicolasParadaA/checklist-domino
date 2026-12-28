import { useLayoutEffect, useRef, useState } from 'react'
import type { AnswerOutcome } from '../../../shared/kernel/answerOptions'
import type { TemplateArea } from '../../../shared/kernel/workAreas'
import type {
  CreateVersionedTemplateDraftInput,
  SaveVersionedTemplateDraftInput,
  VersionedTemplateVersion,
  VersionedTemplatesClient,
  VersionedTemplatesFailureReason,
  VersionedTemplatesResult,
} from '../api/versionedTemplatesClient'
import {
  addOption as addOptionRule,
  addQuestion as addQuestionRule,
  buildVersionedDraftInput,
  changeArea as changeAreaRule,
  changeAuditEnabled as changeAuditEnabledRule,
  changeAuditPercent as changeAuditPercentRule,
  changeOptionOutcome as changeOptionOutcomeRule,
  changeQuestionOptionMode as changeQuestionOptionModeRule,
  changeQuestionPrompt as changeQuestionPromptRule,
  changeQuestionWeight as changeQuestionWeightRule,
  changeTitle as changeTitleRule,
  definitionFromVersionedEditorForm,
  initialVersionedEditorForm,
  moveQuestion as moveQuestionRule,
  removeOption as removeOptionRule,
  removeQuestion as removeQuestionRule,
  setInformativeCredit as setInformativeCreditRule,
  updateOptionLabel as updateOptionLabelRule,
  updateQuestionOptions,
  versionedEditorFormFromVersion,
  type VersionedEditorForm,
  type VersionedTemplateEditorInitial,
} from '../model/versionedTemplateEditor'

export type VersionedEditorNotice =
  | { readonly kind: 'saved'; readonly version: number }
  | { readonly kind: 'recovered'; readonly version: number }
  | {
      readonly kind: 'failure'
      readonly reason:
        | 'unauthorized'
        | 'invalid'
        | 'unsupported'
        | 'read-failed'
        | 'read-missing'
        | 'invalid-source'
    }

export type VersionedTemplateEditorBlock = 'create' | 'update' | null

export type UseVersionedTemplateEditorOptions = {
  readonly client: VersionedTemplatesClient
  readonly initial: VersionedTemplateEditorInitial
  readonly sourceKey?: string
  readonly locked?: boolean
  readonly onVersionUpdated?: (version: VersionedTemplateVersion) => void
}

type EditorState = {
  readonly form: VersionedEditorForm | null
  readonly version: VersionedTemplateVersion | null
  readonly creationKey: string | null
  readonly pendingCreate: CreateVersionedTemplateDraftInput | null
  readonly blockedUpdate: boolean
  readonly writing: boolean
  readonly reading: boolean
  readonly dirty: boolean
  readonly notice: VersionedEditorNotice | null
}

function newId(): string {
  return crypto.randomUUID()
}

function sourceIdentity(initial: VersionedTemplateEditorInitial, sourceKey: string | undefined): string {
  const prefix = sourceKey === undefined ? '' : `key:${sourceKey}|`
  if (initial.kind === 'new') return `${prefix}new:${initial.area ?? ''}`
  const version = initial.version
  return `${prefix}${initial.kind}:${version.id}:${version.templateId}:${version.version}:${version.publishedAt ?? ''}:${version.draftRevision ?? ''}`
}

function createEditorState(initial: VersionedTemplateEditorInitial): EditorState {
  const form = initialVersionedEditorForm(initial, newId)
  if (form === null) {
    return {
      form: null,
      version: null,
      creationKey: null,
      pendingCreate: null,
      blockedUpdate: false,
      writing: false,
      reading: false,
      dirty: false,
      notice: { kind: 'failure', reason: 'invalid-source' },
    }
  }
  return {
    form,
    version: initial.kind === 'new' ? null : initial.version,
    creationKey: initial.kind === 'new' ? newId() : null,
    pendingCreate: null,
    blockedUpdate: false,
    writing: false,
    reading: false,
    dirty: false,
    notice: null,
  }
}

function failureReason(reason: VersionedTemplatesFailureReason): 'unauthorized' | 'invalid' | 'unsupported' {
  if (reason === 'unauthorized') return 'unauthorized'
  if (reason === 'unsupported') return 'unsupported'
  return 'invalid'
}

export function useVersionedTemplateEditor({
  client,
  initial,
  sourceKey,
  locked = false,
  onVersionUpdated,
}: UseVersionedTemplateEditorOptions) {
  const identity = sourceIdentity(initial, sourceKey)
  const [state, setState] = useState<EditorState>(() => createEditorState(initial))
  const source = useRef({ identity, client })
  const session = useRef(0)
  const lock = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (source.current.identity === identity && source.current.client === client) return
    source.current = { identity, client }
    // A different user/source invalidates pending responses and any partial edit state.
    session.current += 1
    lock.current = null
    setState(createEditorState(initial))
  }, [client, identity, initial])

  useLayoutEffect(() => () => {
    // Unmount abandons pending reads and writes without updating a disposed view.
    session.current += 1
    lock.current = null
  }, [])

  const editable = state.form !== null && !locked && !state.writing && !state.reading &&
    state.pendingCreate === null && !state.blockedUpdate
  const canSave = editable && state.form !== null && definitionFromVersionedEditorForm(state.form).ok
  const publishReady = state.form !== null && state.version !== null && !locked && !state.dirty &&
    state.version.publishedAt === null && state.version.draftRevision !== null &&
    !state.writing && !state.reading && state.pendingCreate === null && !state.blockedUpdate
  const blocked: VersionedTemplateEditorBlock = state.pendingCreate !== null
    ? 'create'
    : state.blockedUpdate ? 'update' : null
  const canReadAuthoritative = state.blockedUpdate && state.version !== null && state.version.publishedAt === null

  function acquire(): number | null {
    if (lock.current !== null) return null
    const token = session.current
    lock.current = token
    return token
  }

  function release(token: number): boolean {
    if (session.current !== token) return false
    lock.current = null
    return true
  }

  function updateForm(change: (form: VersionedEditorForm) => VersionedEditorForm) {
    setState((current) => {
      if (current.form === null || locked || current.writing || current.reading ||
        current.pendingCreate !== null || current.blockedUpdate) return current
      return { ...current, form: change(current.form), dirty: true, notice: null }
    })
  }

  async function saveRequest(request: SaveVersionedTemplateDraftInput, replay: boolean) {
    const token = acquire()
    if (token === null) return
    const createRequest: CreateVersionedTemplateDraftInput | null =
      request.templateId === null ? request : null
    setState((current) => ({ ...current, writing: true, notice: null }))
    let result: VersionedTemplatesResult<VersionedTemplateVersion>
    try {
      result = await client.saveDraft(request)
    } catch {
      result = { ok: false, reason: 'unconfirmed' }
    }
    if (!release(token)) return
    if (result.ok) {
      const saved = result.data
      setState((current) => ({
        ...current,
        version: saved,
        creationKey: null,
        pendingCreate: null,
        blockedUpdate: false,
        writing: false,
        reading: false,
        dirty: false,
        notice: { kind: 'saved', version: saved.version },
      }))
      onVersionUpdated?.(saved)
      return
    }
    if (createRequest !== null) {
      if (result.reason === 'unconfirmed' || result.reason === 'stale') {
        // Keep the exact request object so a manual retry is the same idempotent create.
        setState((current) => ({ ...current, writing: false, pendingCreate: createRequest, notice: null }))
        return
      }
      if (result.reason === 'invalid') {
        // A definitive 22023/55000 rejection cannot leave a completed creation
        // receipt for this exact request; unlock editing and reuse the key.
        setState((current) => ({
          ...current,
          pendingCreate: null,
          writing: false,
          notice: { kind: 'failure', reason: 'invalid' },
        }))
        return
      }
      // On an uncertain replay, unauthorized/unsupported can still coexist with
      // a previous receipt, so the frozen request must stay pending.
      setState((current) => ({
        ...current,
        pendingCreate: replay ? current.pendingCreate : null,
        writing: false,
        notice: { kind: 'failure', reason: failureReason(result.reason) },
      }))
      return
    }
    if (result.reason === 'stale' || result.reason === 'unconfirmed') {
      setState((current) => ({ ...current, writing: false, blockedUpdate: true, notice: null }))
      return
    }
    setState((current) => ({
      ...current,
      writing: false,
      notice: { kind: 'failure', reason: failureReason(result.reason) },
    }))
  }

  async function saveDraft() {
    if (locked || state.form === null || state.writing || state.reading ||
      state.pendingCreate !== null || state.blockedUpdate) return
    const input = buildVersionedDraftInput(state.form, state.version, state.creationKey)
    if (input === null) return
    await saveRequest(input, false)
  }

  async function retryCreate() {
    const request = state.pendingCreate
    if (locked || request === null || state.writing || state.reading) return
    await saveRequest(request, true)
  }

  async function readAuthoritative() {
    if (locked || !state.blockedUpdate || state.version === null || state.version.publishedAt !== null ||
      state.writing || state.reading) return
    const target = state.version
    const token = acquire()
    if (token === null) return
    setState((current) => ({ ...current, reading: true, notice: null }))
    let result: VersionedTemplatesResult<VersionedTemplateVersion | null>
    try {
      result = await client.read(target.id)
    } catch {
      result = { ok: false, reason: 'unconfirmed' }
    }
    if (!release(token)) return
    if (!result.ok) {
      setState((current) => ({ ...current, reading: false, notice: { kind: 'failure', reason: 'read-failed' } }))
      return
    }
    const latest = result.data
    if (latest === null || latest.id !== target.id || latest.templateId !== target.templateId) {
      setState((current) => ({ ...current, reading: false, notice: { kind: 'failure', reason: 'read-missing' } }))
      return
    }
    const form = versionedEditorFormFromVersion(latest)
    setState((current) => ({
      ...current,
      form,
      version: latest,
      creationKey: null,
      pendingCreate: null,
      blockedUpdate: false,
      writing: false,
      reading: false,
      dirty: false,
      notice: { kind: 'recovered', version: latest.version },
    }))
    onVersionUpdated?.(latest)
  }

  return {
    form: state.form,
    version: state.version,
    dirty: state.dirty,
    editable,
    canSave,
    publishReady,
    writing: state.writing,
    reading: state.reading,
    blocked,
    canReadAuthoritative,
    notice: state.notice,
    saveDraft,
    retryCreate,
    readAuthoritative,
    changeTitle: (value: string) => updateForm((form) => changeTitleRule(form, value)),
    changeArea: (value: TemplateArea) => updateForm((form) => changeAreaRule(form, value)),
    changeAuditEnabled: (enabled: boolean) => updateForm((form) => changeAuditEnabledRule(form, enabled)),
    changeAuditPercent: (value: string) => updateForm((form) => changeAuditPercentRule(form, value)),
    addQuestion: () => updateForm((form) => ({
      ...form, questions: addQuestionRule(form.questions, newId()),
    })),
    removeQuestion: (id: string) => updateForm((form) => ({
      ...form, questions: removeQuestionRule(form.questions, id),
    })),
    moveQuestion: (index: number, offset: number) => updateForm((form) => {
      const questions = moveQuestionRule(form.questions, index, offset)
      return questions === null ? form : { ...form, questions }
    }),
    changeQuestionPrompt: (id: string, value: string) => updateForm((form) => ({
      ...form, questions: changeQuestionPromptRule(form.questions, id, value),
    })),
    changeQuestionWeight: (id: string, value: string) => updateForm((form) => ({
      ...form, questions: changeQuestionWeightRule(form.questions, id, value),
    })),
    changeQuestionOptionsMode: (id: string, mode: 'inherit' | 'custom') => updateForm((form) => ({
      ...form, questions: changeQuestionOptionModeRule(form.questions, id, mode, form.defaultOptions),
    })),
    addDefaultOption: () => updateForm((form) => ({
      ...form, defaultOptions: addOptionRule(form.defaultOptions, newId()),
    })),
    removeDefaultOption: (id: string) => updateForm((form) => ({
      ...form, defaultOptions: removeOptionRule(form.defaultOptions, id),
    })),
    changeDefaultOptionLabel: (id: string, value: string) => updateForm((form) => ({
      ...form, defaultOptions: updateOptionLabelRule(form.defaultOptions, id, value),
    })),
    changeDefaultOptionOutcome: (id: string, outcome: AnswerOutcome) => updateForm((form) => ({
      ...form, defaultOptions: changeOptionOutcomeRule(form.defaultOptions, id, outcome),
    })),
    changeDefaultOptionFullCredit: (id: string, full: boolean) => updateForm((form) => ({
      ...form, defaultOptions: setInformativeCreditRule(form.defaultOptions, id, full),
    })),
    changeQuestionOptionLabel: (questionId: string, optionId: string, value: string) => updateForm((form) => ({
      ...form,
      questions: updateQuestionOptions(
        form.questions,
        questionId,
        (options) => updateOptionLabelRule(options, optionId, value),
      ),
    })),
    changeQuestionOptionOutcome: (questionId: string, optionId: string, outcome: AnswerOutcome) => updateForm((form) => ({
      ...form,
      questions: updateQuestionOptions(
        form.questions,
        questionId,
        (options) => changeOptionOutcomeRule(options, optionId, outcome),
      ),
    })),
    changeQuestionOptionFullCredit: (questionId: string, optionId: string, full: boolean) => updateForm((form) => ({
      ...form,
      questions: updateQuestionOptions(
        form.questions,
        questionId,
        (options) => setInformativeCreditRule(options, optionId, full),
      ),
    })),
    addQuestionOption: (questionId: string) => updateForm((form) => ({
      ...form,
      questions: updateQuestionOptions(
        form.questions,
        questionId,
        (options) => addOptionRule(options, newId()),
      ),
    })),
    removeQuestionOption: (questionId: string, optionId: string) => updateForm((form) => ({
      ...form,
      questions: updateQuestionOptions(
        form.questions,
        questionId,
        (options) => removeOptionRule(options, optionId),
      ),
    })),
  }
}
