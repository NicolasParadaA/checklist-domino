import { Navigate, Route, Routes } from 'react-router'
import { AssignmentForm, AssignmentInbox } from '../features/assignments'
import type { ActiveSessionState } from '../features/auth'
import { InspectionHistoryPanel, InspectionHome } from '../features/inspections'
import { TemplatesPanel } from '../features/templates'
import type { AppServices } from './services/appServices'
import { SECTION_PATHS } from './shell/connectedSections'

type AuthenticatedSession = Extract<ActiveSessionState, { status: 'authenticated' }>

export function AppRoutes({ state, services }: {
  state: AuthenticatedSession
  services: AppServices
}) {
  return (
    <Routes>
      {state.role === 'admin' ? (
        <>
          <Route path={SECTION_PATHS.inicio} element={services.inspectionHistory ? (
            <InspectionHome key={`inspection-home:${state.userId}`} client={services.inspectionHistory} />
          ) : <></>} />
          {services.templates ? (
            <Route path={SECTION_PATHS.checklists} element={
              <section aria-label="Biblioteca de checklists">
                <TemplatesPanel key={`templates:${state.userId}`} client={services.templates} />
              </section>
            } />
          ) : null}
          {services.assignments ? (
            <Route path={SECTION_PATHS.asignaciones} element={
              <section aria-label="Asignaciones de checklists">
                <AssignmentForm key={`assignment-form:${state.userId}`} client={services.assignments} />
              </section>
            } />
          ) : null}
          {services.inspectionHistory ? (
            <Route path={SECTION_PATHS.inspecciones} element={
              <section aria-label="Historial administrativo">
                <InspectionHistoryPanel key={state.userId} client={services.inspectionHistory} />
              </section>
            } />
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
                <AssignmentInbox key={state.userId} client={services.assignments} inspections={services.inspections} />
              </section>
            } />
          ) : null}
        </>
      )}
      <Route path="*" element={<Navigate to={SECTION_PATHS.inicio} replace />} />
    </Routes>
  )
}
