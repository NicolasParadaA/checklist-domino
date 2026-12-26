import { Button } from 'primereact/button'
import { Message } from 'primereact/message'
import { AREA_LABELS } from '../../../shared/kernel/workAreas'
import { InspectionDetail } from '../../inspections'
import {
  useAssignmentInbox,
  type AssignmentInboxClient,
  type InboxInspectionsClient,
} from '../hooks/useAssignmentInbox'
import { deadlineStatus, type DeadlineStatus } from '../model/assignmentDeadline'

export type { AssignmentInboxClient, InboxInspectionsClient }

const DEADLINE_LABELS: Record<DeadlineStatus, string> = {
  overdue: 'Vencida', 'due-soon': 'Vence pronto', pending: 'Pendiente',
}

const OPEN_ERROR = 'No pudimos abrir este checklist. Inténtalo de nuevo.'

export function AssignmentInbox({
  client,
  inspections,
  now,
}: {
  client: AssignmentInboxClient
  /** Present for the signed-in worker: its pending RPC is then the only feed. */
  inspections?: InboxInspectionsClient
  now?: () => Date
}) {
  const {
    assignments,
    load,
    selected,
    openState,
    activeOpened,
    submission,
    verification,
    today,
    refresh,
    openInspection,
    back,
    onConfirmed,
  } = useAssignmentInbox({ client, inspections, now })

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
                    {inspections ? (
                      <div className="mt-auto flex flex-col gap-2 pt-1 sm:flex-row">
                        <Button type="button" label="Abrir" icon="pi pi-arrow-right" iconPos="right"
                          aria-label={`Abrir ${assignment.title}`} onClick={() => void openInspection(assignment.id)} />
                      </div>
                    ) : null}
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
          {openState === 'ready' && activeOpened ? (
            <InspectionDetail
              inspection={activeOpened.data}
              submission={submission}
              verification={verification}
              recovering={activeOpened.recovering}
              onConfirmed={onConfirmed}
            />
          ) : null}
          <Button type="button" label="Volver a la bandeja" outlined onClick={back} />
        </div>
      ) : null}
    </>
  )
}
