/**
 * Recycling centres repository (Task 3.4; Requirements 7.4, 7.6).
 *
 * Reference data CRUD: centres are registered server-side; the check-in flow
 * (geo attestation against these rows) lives in the reward engine / route
 * layer which owns the 500 m haversine predicate (core/geo).
 */

import type { RecyclingCentre } from "@/lib/core/types";
import {
  type DbClient,
  type DbRow,
  firstRow,
  newRecordId,
  numberOrThrow,
  throwOnError,
  toIso,
  translatePostgresError,
} from "@/lib/server/repositories/shared";
import { notFound } from "@/lib/core/errors";

export interface NewRecyclingCentreInput {
  name: string;
  address: string;
  lat: number;
  lng: number;
}

export interface RecyclingCentreUpdateInput {
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
}

function rowToCentre(row: DbRow): RecyclingCentre {
  return {
    id: String(row.id),
    name: String(row.name),
    address: String(row.address),
    lat: numberOrThrow(row.lat, "lat"),
    lng: numberOrThrow(row.lng, "lng"),
    createdAt: toIso(row.created_at),
  };
}

export class RecyclingCentreRepository {
  constructor(private readonly db: DbClient) {}

  async create(input: NewRecyclingCentreInput): Promise<RecyclingCentre> {
    const { data, error } = await this.db
      .from("recycling_centres")
      .insert({
        id: newRecordId(),
        name: input.name,
        address: input.address,
        lat: input.lat,
        lng: input.lng,
      })
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToCentre(firstRow(data) as DbRow);
  }

  async findById(id: string): Promise<RecyclingCentre | null> {
    const { data, error } = await this.db
      .from("recycling_centres")
      .select()
      .eq("id", id)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToCentre(row) : null;
  }

  async list(): Promise<RecyclingCentre[]> {
    const { data, error } = await this.db
      .from("recycling_centres")
      .select()
      .order("created_at", { ascending: true });
    if (error) throw translatePostgresError(error);
    const rows = (Array.isArray(data) ? data : []) as DbRow[];
    return rows.map(rowToCentre);
  }

  async update(id: string, input: RecyclingCentreUpdateInput): Promise<RecyclingCentre> {
    const row: DbRow = {};
    if (input.name !== undefined) row.name = input.name;
    if (input.address !== undefined) row.address = input.address;
    if (input.lat !== undefined) row.lat = input.lat;
    if (input.lng !== undefined) row.lng = input.lng;
    if (Object.keys(row).length === 0) {
      const existing = await this.findById(id);
      if (!existing) throw notFound("Recycling centre not found.");
      return existing;
    }
    const { data, error } = await this.db
      .from("recycling_centres")
      .update(row)
      .eq("id", id)
      .select()
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const updated = firstRow(data) as DbRow | null;
    if (!updated) throw notFound("Recycling centre not found.");
    return rowToCentre(updated);
  }

  async delete(id: string): Promise<void> {
    const { data, error } = await this.db
      .from("recycling_centres")
      .delete()
      .eq("id", id)
      .select("id");
    if (error) throw translatePostgresError(error);
    if (!Array.isArray(data) || data.length === 0) {
      throw notFound("Recycling centre not found.");
    }
  }
}
