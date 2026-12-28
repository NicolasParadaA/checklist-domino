import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import {
  InspectionDetail,
  VersionedWorkerInspectionDetail,
  type OpenedInspection,
  type VersionedOpenedInspection,
  type VersionedOpenedInspectionV1,
} from '../../inspections'
import {
  useVersionedAssignmentInbox,
  type LegacyInboxInspectionsClient,
  type VersionedAssignmentInboxClient,
} from '../hooks/useVersionedAssignmentInbox'
import { deadlineStatus, type DeadlineStatus } from '../model/assignmentDeadline'

const DEADLINE_LABELS: Record<DeadlineStatus, string> = {
  overdue: 'Vencida',
  'due-soon': 'Vence pronto',
  pending: 'Pendiente',
}

const OPEN_ERROR = 'No pudimos abrir este checklist. Inténtalo de nuevo.'
const RECOVERY_MESSAGE = 'No sabemos si el envío quedó registrado. Comprueba el envío antes de continuar: no se reenviará solo.'

function pinnedKey(scopeKey: string, opened: VersionedOpenedInspection): string {
  return JSON.stringify([
    scopeKey,
    opened.answerSchema,
    opened.id,
    opened.version,
    opened.templateVersionId,
    opened.attemptId ?? '',
    opened.submittedAt ?? '',
  ])
}

function legacyOpened(data: VersionedOpenedInspectionV1): OpenedInspection {
  return {
    id: data.id,
    title: data.title,
    area: data.area,
    version: data.version,
    dueOn: data.dueOn,
    templateVersionId: data.templateVersionId,
    items: data.items,
    attemptId: data.attemptId,
    submittedAt: data.submittedAt,
  }
}

export function VersionedAssignmentInbox({
  client,
  inspections,
  scopeKey,
  now,
}: {
  /** Explicit dual-lane worker client; its pending/open feed is the only feed. */
  readonly client: VersionedAssignmentInboxClient
  /** Legacy v1 transport, used only by the schema 1 detail submit/read-back path. */
  readonly inspections?: LegacyInboxInspectionsClient
  /** Caller-owned scope for the signed-in user, session and source view. */
  readonly scopeKey: string
  readonly now?: () => Date
}) {
  const {
    assignments,
    load,
    selected,
    openState,
    activeOpened,
    recovery,
    submission,
    verification,
    today,
    refresh,
    openInspection,
    retryRecovery,
    back,
    onConfirmed,
  } = useVersionedAssignmentInbox({ client, inspections, scopeKey, now })
  const openedData = activeOpened?.data ?? null

  return (
    <>
      <section
        aria-labelledby="inbox-heading"
        aria-hidden={selected === null ? undefined : true}
        className={selected === null ? 'flex flex-col gap-4' : 'hidden'}
      >
        <h2 id="inbox-heading" className="m-0 text-2xl font-semibold">Mi bandeja</h2>
        {load === 'loading' && <p role="status">Cargando asignaciones…</p>}
        {load === 'error' && <Message severity="error" text="No pudimos cargar tus asignaciones. Inténtalo de nuevo." />}
        {load === 'ready' && assignments.length === 0 && <p>No tienes asignaciones pendientes.</p>}
        {load === 'ready' && assignments.length > 0 && (
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
            {assignments.map((assignment) => {
              const status = deadlineStatus(assignment.dueOn, today)
              return (
                <li key={assignment.id} className="min-w-0">
                  <article aria-labelledby={`assignment-${assignment.id}-title`}
                    className="flex h-full flex-col gap-3 rounded-2xl border border-solid border-slate-200 bg-white p-4 text-slate-900 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 id={`assignment-${assignment.id}-title`} className="m-0 min-w-0 text-lg font-semibold wrap-anywhere">{assignment.title}</h3>
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${status === 'overdue' ? 'bg-red-100 text-red-800' : status === 'due-soon' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'}`}>
                        {DEADLINE_LABELS[status]}
                      </span>
                    </div>
                    <p className="m-0 text-sm text-slate-600">
                      {`${AREA_LABELS[assignment.area]} · v${assignment.version} · Vence el ${assignment.dueOn}`}
                    </p>
                    <div className="mt-auto flex flex-col gap-2 pt-1 sm:flex-row">
                      <Button type="button" label="Abrir" icon="pi pi-arrow-right" iconPos="right"
                        aria-label={`Abrir ${assignment.title}`} onClick={() => void openInspection(assignment)} />
                    </div>
                  </article>
                </li>
              )
            })}
          </ul>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" label="Actualizar bandeja" outlined onClick={() => void refresh()} />
        </div>
        <p className="m-0 text-sm text-slate-600">
          Tus asignaciones aparecen aquí solas; la bandeja no depende de notificaciones.
        </p>
      </section>
      {selected !== null ? (
        <div className="flex flex-col gap-4">
          {openState === 'loading' ? <p role="status">Abriendo checklist…</p> : null}
          {openState === 'error' ? <Message severity="error" text={OPEN_ERROR} /> : null}
          {openState === 'ready' && recovery ? (
            <section aria-labelledby="inbox-recovery-heading" className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4 p-4">
              <h2 id="inbox-recovery-heading" className="m-0 text-xl font-bold text-slate-950 wrap-anywhere">{recovery.marker.title}</h2>
              <p className="m-0 text-sm text-slate-600">
                {`${AREA_LABELS[recovery.marker.area]} · v${recovery.marker.version} · Vence el ${recovery.marker.dueOn}`}
              </p>
              {recovery.checking ? (
                <p role="status" className="m-0 text-sm font-medium text-blue-900">Comprobando si el envío quedó registrado…</p>
              ) : null}
              <p role="alert" className="m-0 rounded-lg border border-amber-300 bg-amber-50 p-4 font-medium text-amber-950">
                {RECOVERY_MESSAGE}
              </p>
              {!recovery.checking ? (
                <button
                  type="button"
                  onClick={() => void retryRecovery()}
                  className="min-h-12 self-start rounded-lg border border-blue-800 px-5 py-3 font-semibold text-blue-900 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2"
                >Comprobar envío</button>
              ) : null}
            </section>
          ) : null}
          {openState === 'ready' && openedData ? (
            openedData.answerSchema === 1 ? (
              <InspectionDetail
                key={pinnedKey(scopeKey, openedData)}
                inspection={legacyOpened(openedData)}
                submission={submission}
                verification={verification}
                recovering={activeOpened?.recovering ?? false}
                onConfirmed={onConfirmed}
              />
            ) : activeOpened?.detailClient ? (
              <VersionedWorkerInspectionDetail
                key={pinnedKey(scopeKey, openedData)}
                assignment={openedData}
                client={activeOpened.detailClient}
                scopeKey={scopeKey}
              />
            ) : null
          ) : null}
          <Button type="button" label="Volver a la bandeja" outlined onClick={back} />
        </div>
      ) : null}
    </>
  )
}
