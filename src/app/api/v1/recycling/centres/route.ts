/**
 * GET /api/v1/recycling/centres — public list of registered recycling centres
 * (Task 11.1; Requirement 7.4).
 *
 * Returns all registered recycling centres (id, name, address, lat, lng).
 * No authentication required — the list is public reference data.
 */

import { withApi } from "@/lib/server/api/with-api";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import type { RecyclingCentreDto } from "@/lib/core/types";

export const runtime = "nodejs";

export const GET = withApi(async (): Promise<RecyclingCentreDto[]> => {
  const db = createSupabaseServerClient();
  const repositories = createRepositories(db);
  return repositories.recyclingCentres.list();
});
