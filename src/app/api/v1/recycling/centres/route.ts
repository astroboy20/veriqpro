/**
 * Recycling centres (Task 11.1; Requirement 7.4).
 *
 * `GET` — public list of registered centres (id, name, address, lat, lng).
 * `POST` — register a new centre (manufacturer session or API key), so the
 * list can be maintained without direct database access.
 */

import { z } from "zod";

import { parseJsonBody, withApi } from "@/lib/server/api/with-api";
import { requireManufacturerRequest } from "@/lib/server/api/request-auth";
import { createSupabaseServerClient } from "@/lib/server/supabase/server";
import { createRepositories } from "@/lib/server/repositories";
import type { RecyclingCentreDto } from "@/lib/core/types";

export const runtime = "nodejs";

const createCentreSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(400),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const GET = withApi(async (): Promise<RecyclingCentreDto[]> => {
  const db = createSupabaseServerClient();
  const repositories = createRepositories(db);
  return repositories.recyclingCentres.list();
});

export const POST = withApi(async (request: Request) => {
  await requireManufacturerRequest(request);
  const body = await parseJsonBody(request, createCentreSchema);

  const db = createSupabaseServerClient();
  const repositories = createRepositories(db);
  const centre = await repositories.recyclingCentres.create(body);
  return new Response(JSON.stringify({ data: centre }), {
    status: 201,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
});
