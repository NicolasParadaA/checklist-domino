import { Navigate, Route, Routes, useParams } from 'react-router'
import {
  VersionedAssignmentInbox,
  VersionedAssignmentsPanel,
} from '../features/assignments'
import type { ActiveSessionState } from '../features/auth'
import {
  VersionedInspectionHistoryDetail,
  VersionedInspectionHistoryPanel,
  VersionedInspectionHome,
} from '../features/inspections'
import {
  CHECKLIST_CREATION_PATH,
  VersionedTemplateCreation,
  VersionedTemplatesPanel,
} from '../features/templates'
import type { AppServices } from './services/appServices'
import { SECTION_PATHS } from './shell/connectedSections'

type AuthenticatedSession = Extract<ActiveSessionState, { status: 'authenticated' }>

function VersionedInspectionHistoryDetailRoute({ client }: {
  client: AppServices['versionedInspections']['history']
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
          <Route path={SECTION_PATHS.inicio} element={
            <VersionedInspectionHome
              key={`versioned-inspection-home:${state.userId}`}
              client={versionedInspections.history}
            />
          } />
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
          <Route path={SECTION_PATHS.asignaciones} element={
            <section aria-label="Asignaciones de checklists">
              <VersionedAssignmentsPanel
                key={`versioned-assignments:${state.userId}`}
                client={versionedAdministration.assignments}
              />
            </section>
          } />
          <Route path={SECTION_PATHS.inspecciones} element={
            <section aria-label="Historial administrativo">
              <VersionedInspectionHistoryPanel
                key={state.userId}
                client={versionedInspections.history}
              />
            </section>
          } />
          <Route path={`${SECTION_PATHS.inspecciones}/:attemptId`} element={
            <VersionedInspectionHistoryDetailRoute
              key={`inspection-history-detail:${state.userId}`}
              client={versionedInspections.history}
            />
          } />
        </>
      ) : (
        <>
          <Route path={SECTION_PATHS.inicio} element={<Navigate to={SECTION_PATHS.bandeja} replace />} />
          <Route path={SECTION_PATHS.bandeja} element={
            <section aria-label="Bandeja del trabajador">
              <VersionedAssignmentInbox
                key={state.userId}
                client={versionedInspections.worker}
                inspections={services.inspections}
                scopeKey={`${state.userId}:bandeja`}
              />
            </section>
          } />
        </>
      )}
      <Route path="*" element={<Navigate to={SECTION_PATHS.inicio} replace />} />
    </Routes>
  )
}
