import {
  createAssignmentsClient,
  createVersionedAssignmentsClient,
  type AssignmentsClient,
  type VersionedAssignmentsClient,
} from '../../features/assignments'
import { createAuthClient, type AuthClient } from '../../features/auth'
import {
  createInspectionHistoryClient,
  createInspectionsClient,
  createVersionedInspectionHistoryClient,
  createVersionedInspectionsClient,
  type InspectionHistoryClient,
  type InspectionHistoryDetailClient,
  type InspectionsClient,
  type VersionedInspectionHistoryClient,
  type VersionedInspectionHistoryDetailClient,
  type VersionedInspectionsClient,
} from '../../features/inspections'
import {
  createTemplatesClient,
  createVersionedTemplatesClient,
  type TemplatesClient,
  type VersionedTemplatesClient,
} from '../../features/templates'
import type { SupabaseConfig } from '../../shared/config/supabaseConfig'
import {
  createSupabaseClient,
  type SupabaseClientFactory,
} from '../../shared/infrastructure/supabaseClient'

export type AppServices = {
  readonly auth: AuthClient
  readonly templates?: TemplatesClient
  readonly assignments?: AssignmentsClient
  readonly inspections?: InspectionsClient
  readonly inspectionHistory?: InspectionHistoryClient & InspectionHistoryDetailClient
  readonly versionedInspections?: {
    readonly worker: VersionedInspectionsClient
    readonly history: VersionedInspectionHistoryClient & VersionedInspectionHistoryDetailClient
  }
  readonly versionedAdministration?: {
    readonly templates: VersionedTemplatesClient
    readonly assignments: VersionedAssignmentsClient
  }
}

type AppServicesOptions = {
  /** Explicitly select adapters for a compatible backend; never detected by probing. */
  readonly versionedInspections?: boolean
  /** Explicitly select the versioned administration lane; never detected by probing. */
  readonly versionedAdministration?: boolean
}

export type CreateAppServices = (config: SupabaseConfig) => AppServices

export type DeployedAppServices = AppServices & {
  readonly versionedInspections: NonNullable<AppServices['versionedInspections']>
  readonly versionedAdministration: NonNullable<AppServices['versionedAdministration']>
}

/**
 * Composition root for the browser adapters. One Supabase client (and its
 * authenticated session) is shared by every feature on the page.
 */
export function createAppServices(
  config: SupabaseConfig,
  createClient?: SupabaseClientFactory,
  options: AppServicesOptions = {},
): AppServices {
  const client = createSupabaseClient(config, createClient)
  return {
    auth: createAuthClient(client),
    templates: createTemplatesClient(client),
    assignments: createAssignmentsClient(client),
    inspections: createInspectionsClient(client),
    inspectionHistory: createInspectionHistoryClient(client),
    ...(options.versionedInspections === true ? {
      versionedInspections: {
        worker: createVersionedInspectionsClient(client),
        history: createVersionedInspectionHistoryClient(client),
      },
    } : {}),
    ...(options.versionedAdministration === true ? {
      versionedAdministration: {
        templates: createVersionedTemplatesClient(client),
        assignments: createVersionedAssignmentsClient(client),
      },
    } : {}),
  }
}

/**
 * Explicit production composition for the deployed backend. Both versioned
 * lanes are selected up front; nothing is detected by probing, and every
 * adapter keeps sharing the single Supabase client created above.
 */
export function createDeployedAppServices(
  config: SupabaseConfig,
  createClient?: SupabaseClientFactory,
): DeployedAppServices {
  return createAppServices(config, createClient, {
    versionedInspections: true,
    versionedAdministration: true,
  }) as DeployedAppServices
}
