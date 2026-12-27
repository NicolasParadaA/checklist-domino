import { createAssignmentsClient, type AssignmentsClient } from '../../features/assignments'
import { createAuthClient, type AuthClient } from '../../features/auth'
import {
  createInspectionHistoryClient,
  createInspectionsClient,
  type InspectionHistoryClient,
  type InspectionHistoryDetailClient,
  type InspectionsClient,
} from '../../features/inspections'
import { createTemplatesClient, type TemplatesClient } from '../../features/templates'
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
}

export type CreateAppServices = (config: SupabaseConfig) => AppServices

/**
 * Composition root for the browser adapters. One Supabase client (and its
 * authenticated session) is shared by every feature on the page.
 */
export function createAppServices(
  config: SupabaseConfig,
  createClient?: SupabaseClientFactory,
): AppServices {
  const client = createSupabaseClient(config, createClient)
  return {
    auth: createAuthClient(client),
    templates: createTemplatesClient(client),
    assignments: createAssignmentsClient(client),
    inspections: createInspectionsClient(client),
    inspectionHistory: createInspectionHistoryClient(client),
  }
}
