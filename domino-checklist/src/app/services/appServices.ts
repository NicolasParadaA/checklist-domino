import {
  createVersionedAssignmentsClient,
  type VersionedAssignmentsClient,
} from '../../features/assignments'
import { createAuthClient, type AuthClient } from '../../features/auth'
import {
  createInspectionsClient,
  createVersionedInspectionHistoryClient,
  createVersionedInspectionsClient,
  type InspectionsClient,
  type VersionedInspectionHistoryClient,
  type VersionedInspectionHistoryDetailClient,
  type VersionedInspectionsClient,
} from '../../features/inspections'
import {
  createVersionedTemplatesClient,
  type VersionedTemplatesClient,
} from '../../features/templates'
import type { SupabaseConfig } from '../../shared/config/supabaseConfig'
import {
  createSupabaseClient,
  type SupabaseClientFactory,
} from '../../shared/infrastructure/supabaseClient'

export type AppServices = {
  readonly auth: AuthClient
  readonly inspections: InspectionsClient
  readonly versionedInspections: {
    readonly worker: VersionedInspectionsClient
    readonly history: VersionedInspectionHistoryClient & VersionedInspectionHistoryDetailClient
  }
  readonly versionedAdministration: {
    readonly templates: VersionedTemplatesClient
    readonly assignments: VersionedAssignmentsClient
  }
}

export type CreateAppServices = (config: SupabaseConfig) => AppServices

/**
 * Composition root for the browser adapters. One Supabase client (and its
 * authenticated session) is shared by every feature on the page. Both
 * versioned lanes are always composed; schema-1 inspection open/submit keeps
 * sharing the same client for legacy assignment compatibility.
 */
export function createAppServices(
  config: SupabaseConfig,
  createClient?: SupabaseClientFactory,
): AppServices {
  const client = createSupabaseClient(config, createClient)
  return {
    auth: createAuthClient(client),
    inspections: createInspectionsClient(client),
    versionedInspections: {
      worker: createVersionedInspectionsClient(client),
      history: createVersionedInspectionHistoryClient(client),
    },
    versionedAdministration: {
      templates: createVersionedTemplatesClient(client),
      assignments: createVersionedAssignmentsClient(client),
    },
  }
}
