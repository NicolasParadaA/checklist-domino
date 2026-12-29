import { Navigate, Route, Routes, useParams } from 'react-router'
import {
  AssignmentForm,
  AssignmentInbox,
  VersionedAssignmentInbox,
  VersionedAssignmentsPanel,
} from '../features/assignments'
import type { ActiveSessionState } from '../features/auth'
import {
  InspectionHistoryDetail, InspectionHistoryPanel, InspectionHome,
  VersionedInspectionHistoryDetail, VersionedInspectionHistoryPanel,
  VersionedInspectionHome,
} from '../features/inspections'
import {
  CHECKLIST_CREATION_PATH,
  TemplatesPanel,
  VersionedTemplateCreation,
  VersionedTemplatesPanel,
} from '../features/templates'
import type { AppServices } from './services/appServices'
import { SECTION_PATHS } from './shell/connectedSections'

type AuthenticatedSession = Extract<ActiveSessionState, { status: 'authenticated' }>

function InspectionHistoryDetailRoute({ client }: {
  client: NonNullable<AppServices['inspectionHistory']>
}) {
  const { attemptId = '' } = useParams()
  return (
    <section aria-label="Detalle de inspección">
      <InspectionHistoryDetail key={attemptId} client={client} attemptId={attemptId} />
    </section>
  )
}

function VersionedInspectionHistoryDetailRoute({ client }: {
  client: NonNullable<AppServices['versionedInspections']>['history']
}) {
  const { attemptId = '' } = useParams()
  return (
    <section aria-label="Detalle de inspección">
      <VersionedInspectionHistoryDetail key={attemptId} client={client} attemptId={attemptId} />
    </section>
  )
}

export function AppRoutes({ state, services }: {
  state: AuthenticatedSession
  services: AppServices
}) {
  const versionedInspections = services.versionedInspections
  const versionedAdministration = services.versionedAdministration
  return (
    <Routes>
      {state.role === 'admin' ? (
        <>
          <Route path={SECTION_PATHS.inicio} element={services.inspectionHistory ? (
            versionedInspections ? (
              <VersionedInspectionHome
                key={`versioned-inspection-home:${state.userId}`}
                client={versionedInspections.history}
              />
            ) : (
              <InspectionHome key={`inspection-home:${state.userId}`} client={services.inspectionHistory} />
            )
          ) : <></>} />
          {versionedAdministration ? (
            <>
              <Route path={SECTION_PATHS.checklists} element={
                <section aria-label="Biblioteca de checklists">
                  <VersionedTemplatesPanel
                    key={`versioned-templates:${state.userId}`}
                    client={versionedAdministration.templates}
                  />
                </section>
              } />
              <Route path={CHECKLIST_CREATION_PATH} element={
                <section aria-label="Creación de checklist">
                  <VersionedTemplateCreation
                    key={`versioned-template-creation:${state.userId}`}
                    client={versionedAdministration.templates}
                  />
                </section>
              } />
            </>
          ) : (
            <>
              {services.templates ? (
                <Route path={SECTION_PATHS.checklists} element={
                  <section aria-label="Biblioteca de checklists">
                    <TemplatesPanel key={`templates:${state.userId}`} client={services.templates} />
                  </section>
                } />
              ) : null}
              <Route
                path={CHECKLIST_CREATION_PATH}
                element={<Navigate to={SECTION_PATHS.checklists} replace />}
              />
            </>
          )}
          {versionedAdministration ? (
            <Route path={SECTION_PATHS.asignaciones} element={
              <section aria-label="Asignaciones de checklists">
                <VersionedAssignmentsPanel
                  key={`versioned-assignments:${state.userId}`}
                  client={versionedAdministration.assignments}
                />
              </section>
            } />
          ) : services.assignments ? (
            <Route path={SECTION_PATHS.asignaciones} element={
              <section aria-label="Asignaciones de checklists">
                <AssignmentForm key={`assignment-form:${state.userId}`} client={services.assignments} />
              </section>
            } />
          ) : null}
          {services.inspectionHistory ? (
            <>
              <Route path={SECTION_PATHS.inspecciones} element={
                <section aria-label="Historial administrativo">
                  {versionedInspections ? (
                    <VersionedInspectionHistoryPanel
                      key={state.userId}
                      client={versionedInspections.history}
                    />
                  ) : (
                    <InspectionHistoryPanel key={state.userId} client={services.inspectionHistory} />
                  )}
                </section>
              } />
              <Route path={`${SECTION_PATHS.inspecciones}/:attemptId`} element={
                versionedInspections ? (
                  <VersionedInspectionHistoryDetailRoute
                    key={`inspection-history-detail:${state.userId}`}
                    client={versionedInspections.history}
                  />
                ) : (
                  <InspectionHistoryDetailRoute
                    key={`inspection-history-detail:${state.userId}`}
                    client={services.inspectionHistory}
                  />
                )
              } />
            </>
          ) : null}
        </>
      ) : (
        <>
          <Route path={SECTION_PATHS.inicio} element={services.assignments
            ? <Navigate to={SECTION_PATHS.bandeja} replace />
            : <></>} />
          {services.assignments ? (
            <Route path={SECTION_PATHS.bandeja} element={
              <section aria-label="Bandeja del trabajador">
                {versionedInspections ? (
                  <VersionedAssignmentInbox
                    key={state.userId}
                    client={versionedInspections.worker}
                    inspections={services.inspections}
                    scopeKey={`${state.userId}:bandeja`}
                  />
                ) : (
                  <AssignmentInbox key={state.userId} client={services.assignments} inspections={services.inspections} />
                )}
              </section>
            } />
          ) : null}
        </>
      )}
      <Route path="*" element={<Navigate to={SECTION_PATHS.inicio} replace />} />
    </Routes>
  )
}
