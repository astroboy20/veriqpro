/**
 * Manufacturer repository (Task 3.4; Requirements 2.3, 8.3, 8.5).
 *
 * Owns the manufacturers + otp_challenges + sessions row mappings. All
 * queries apply explicit identity filters alongside RLS (defence-in-depth);
 * ULIDs are generated here, server-side. Password/OTP hashing stays in the
 * auth layer — repositories persist the caller-supplied hashes only.
 */

import type { Manufacturer, SessionRole } from "@/lib/core/types";
import { validationError } from "@/lib/core/errors";
import {
  type DbClient,
  type DbRow,
  firstRow,
  newRecordId,
  numberOrThrow,
  textOrNull,
  throwOnError,
  toIso,
  translatePostgresError,
} from "@/lib/server/repositories/shared";

export interface NewManufacturerInput {
  holderName: string;
  holderEmail: string;
  passwordHash: string;
  companyName: string;
  companyEmail: string;
  address: string;
  city: string;
  country: string;
  industryType: string;
  companySize: string;
  yearEstablished: number;
  website?: string | null;
  description?: string | null;
  logoUrl?: string | null;
}

export interface ManufacturerUpdateInput {
  holderName?: string;
  companyName?: string;
  companyEmail?: string;
  address?: string;
  city?: string;
  country?: string;
  industryType?: string;
  companySize?: string;
  yearEstablished?: number;
  website?: string | null;
  description?: string | null;
  logoUrl?: string | null;
}

export interface OtpChallengeInput {
  manufacturerId: string;
  codeHash: string;
  expiresAt: string;
  resendCooldownUntil?: string | null;
}

export interface OtpChallengeUpdate {
  codeHash?: string;
  expiresAt?: string;
  attempts?: number;
  resendCooldownUntil?: string | null;
}

export interface PersistedOtpChallenge {
  id: string;
  manufacturerId: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  resendCooldownUntil: string | null;
  createdAt: string;
}

export interface NewSessionInput {
  manufacturerId?: string | null;
  consumerId?: string | null;
  role: SessionRole;
  expiresAt: string;
}

export interface PersistedSession {
  id: string;
  manufacturerId: string | null;
  consumerId: string | null;
  role: SessionRole;
  expiresAt: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Row mapping                                                         */
/* ------------------------------------------------------------------ */

function rowToManufacturer(row: DbRow): Manufacturer {
  return {
    id: String(row.id),
    holderName: String(row.holder_name),
    holderEmail: String(row.holder_email),
    passwordHash: String(row.password_hash),
    companyName: String(row.company_name),
    companyEmail: String(row.company_email),
    address: String(row.address),
    city: String(row.city),
    country: String(row.country),
    industryType: String(row.industry_type),
    companySize: String(row.company_size),
    yearEstablished: numberOrThrow(row.year_established, "year_established"),
    website: textOrNull(row.website),
    description: textOrNull(row.description),
    logoUrl: textOrNull(row.logo_url),
    status: String(row.status) as Manufacturer["status"],
    createdAt: toIso(row.created_at),
  };
}

function manufacturerInsertRow(input: NewManufacturerInput): DbRow {
  return {
    id: newRecordId(),
    holder_name: input.holderName,
    holder_email: input.holderEmail,
    password_hash: input.passwordHash,
    company_name: input.companyName,
    company_email: input.companyEmail,
    address: input.address,
    city: input.city,
    country: input.country,
    industry_type: input.industryType,
    company_size: input.companySize,
    year_established: input.yearEstablished,
    website: input.website ?? null,
    description: input.description ?? null,
    logo_url: input.logoUrl ?? null,
    status: "PENDING",
  };
}

function manufacturerUpdateRow(input: ManufacturerUpdateInput): DbRow {
  const row: DbRow = {};
  const assign = (column: string, value: unknown, present: boolean) => {
    if (present) row[column] = value;
  };
  assign("holder_name", input.holderName, input.holderName !== undefined);
  assign("company_name", input.companyName, input.companyName !== undefined);
  assign("company_email", input.companyEmail, input.companyEmail !== undefined);
  assign("address", input.address, input.address !== undefined);
  assign("city", input.city, input.city !== undefined);
  assign("country", input.country, input.country !== undefined);
  assign("industry_type", input.industryType, input.industryType !== undefined);
  assign("company_size", input.companySize, input.companySize !== undefined);
  assign("year_established", input.yearEstablished, input.yearEstablished !== undefined);
  assign("website", input.website ?? null, input.website !== undefined);
  assign("description", input.description ?? null, input.description !== undefined);
  assign("logo_url", input.logoUrl ?? null, input.logoUrl !== undefined);
  return row;
}

function rowToOtp(row: DbRow): PersistedOtpChallenge {
  return {
    id: String(row.id),
    manufacturerId: String(row.manufacturer_id),
    codeHash: String(row.code_hash),
    expiresAt: toIso(row.expires_at),
    attempts: numberOrThrow(row.attempts, "attempts"),
    resendCooldownUntil: textOrNull(row.resend_cooldown_until),
    createdAt: toIso(row.created_at),
  };
}

function rowToSession(row: DbRow): PersistedSession {
  return {
    id: String(row.id),
    manufacturerId: textOrNull(row.manufacturer_id),
    consumerId: textOrNull(row.consumer_id),
    role: String(row.role) as SessionRole,
    expiresAt: toIso(row.expires_at),
    createdAt: toIso(row.created_at),
  };
}

/* ------------------------------------------------------------------ */
/* Repository                                                          */
/* ------------------------------------------------------------------ */

export class ManufacturerRepository {
  constructor(private readonly db: DbClient) {}

  async create(input: NewManufacturerInput): Promise<Manufacturer> {
    const { data, error } = await this.db
      .from("manufacturers")
      .insert(manufacturerInsertRow(input))
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToManufacturer(firstRow(data) as DbRow);
  }

  async findById(id: string): Promise<Manufacturer | null> {
    const { data, error } = await this.db
      .from("manufacturers")
      .select()
      .eq("id", id)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToManufacturer(row) : null;
  }

  async findByHolderEmail(email: string): Promise<Manufacturer | null> {
    const { data, error } = await this.db
      .from("manufacturers")
      .select()
      .eq("holder_email", email)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToManufacturer(row) : null;
  }

  async update(id: string, input: ManufacturerUpdateInput): Promise<Manufacturer> {
    const row = manufacturerUpdateRow(input);
    if (Object.keys(row).length === 0) {
      const existing = await this.findById(id);
      if (!existing) throw validationError("Manufacturer not found for update.");
      return existing;
    }
    const { data, error } = await this.db
      .from("manufacturers")
      .update(row)
      .eq("id", id)
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToManufacturer(firstRow(data) as DbRow);
  }

  async activate(id: string): Promise<Manufacturer> {
    const { data, error } = await this.db
      .from("manufacturers")
      .update({ status: "ACTIVE" })
      .eq("id", id)
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToManufacturer(firstRow(data) as DbRow);
  }

  /* ---------------------------- OTP challenges --------------------------- */

  async upsertOtpChallenge(input: OtpChallengeInput): Promise<PersistedOtpChallenge> {
    const { data, error } = await this.db
      .from("otp_challenges")
      .upsert(
        {
          id: newRecordId(),
          manufacturer_id: input.manufacturerId,
          code_hash: input.codeHash,
          expires_at: input.expiresAt,
          resend_cooldown_until: input.resendCooldownUntil ?? null,
        },
        { onConflict: "manufacturer_id" },
      )
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToOtp(firstRow(data) as DbRow);
  }

  async findOtpChallenge(manufacturerId: string): Promise<PersistedOtpChallenge | null> {
    const { data, error } = await this.db
      .from("otp_challenges")
      .select()
      .eq("manufacturer_id", manufacturerId)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToOtp(row) : null;
  }

  async updateOtpChallenge(id: string, input: OtpChallengeUpdate): Promise<void> {
    const row: DbRow = {};
    if (input.codeHash !== undefined) row.code_hash = input.codeHash;
    if (input.expiresAt !== undefined) row.expires_at = input.expiresAt;
    if (input.attempts !== undefined) row.attempts = input.attempts;
    if (input.resendCooldownUntil !== undefined) {
      row.resend_cooldown_until = input.resendCooldownUntil ?? null;
    }
    if (Object.keys(row).length === 0) return;
    const { error } = await this.db.from("otp_challenges").update(row).eq("id", id);
    throwOnError(error);
  }

  async deleteOtpChallenge(manufacturerId: string): Promise<void> {
    const { error } = await this.db
      .from("otp_challenges")
      .delete()
      .eq("manufacturer_id", manufacturerId);
    throwOnError(error);
  }

  /* ------------------------------- sessions ------------------------------ */

  async createSession(input: NewSessionInput): Promise<PersistedSession> {
    const { data, error } = await this.db
      .from("sessions")
      .insert({
        id: newRecordId(),
        manufacturer_id: input.manufacturerId ?? null,
        consumer_id: input.consumerId ?? null,
        role: input.role,
        expires_at: input.expiresAt,
      })
      .select()
      .single();
    if (error) throw translatePostgresError(error);
    return rowToSession(firstRow(data) as DbRow);
  }

  async findSession(id: string): Promise<PersistedSession | null> {
    const { data, error } = await this.db
      .from("sessions")
      .select()
      .eq("id", id)
      .maybeSingle();
    if (error) throw translatePostgresError(error);
    const row = firstRow(data) as DbRow | null;
    return row ? rowToSession(row) : null;
  }

  /** Slide the 24 h expiry window; returns false when the session is gone. */
  async touchSession(id: string, expiresAt: string): Promise<boolean> {
    const { data, error } = await this.db
      .from("sessions")
      .update({ expires_at: expiresAt })
      .eq("id", id)
      .select("id");
    if (error) throw translatePostgresError(error);
    return Array.isArray(data) && data.length > 0;
  }

  async deleteSession(id: string): Promise<void> {
    const { error } = await this.db.from("sessions").delete().eq("id", id);
    throwOnError(error);
  }
}
