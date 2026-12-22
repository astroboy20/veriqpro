/**
 * Constant-time credential checking (Task 5.2; Requirements 1.5, 1.6, 8.3).
 *
 * bcrypt compare at cost 12. When the account does not exist, a DUMMY compare
 * still runs so elapsed time does not reveal account existence; every failure
 * path rejects with the same generic invalid-credentials ApiError.
 */

import { compare as bcryptCompare, hash as bcryptHash } from "bcryptjs";

import { unauthenticated } from "@/lib/core/errors";
import type { Manufacturer } from "@/lib/core/types";
import type { AuthManufacturerRepository } from "@/lib/server/auth/common";

/** Enforced bcrypt cost factor (Requirement 8.3). */
export const BCRYPT_COST = 12;

/** Identical generic copy for every credential failure (Requirement 1.6). */
export const INVALID_CREDENTIALS_MESSAGE =
  "Invalid email or password. Please check your credentials and try again.";

/** Hash a password at the enforced cost (registration path). */
export async function hashPassword(plain: string): Promise<string> {
  return bcryptHash(plain, BCRYPT_COST);
}

/** A bcrypt-shaped digest used for dummy compares on missing accounts. */
const DUMMY_BCRYPT_HASH =
  "$2b$12$C6UzMDM.9n7cS4RcGcWkCeF0eJqjZQx0RxQk8uKqGqY5cQ0jZQ0Xy";

async function safeCompare(
  compare: typeof bcryptCompare,
  password: string,
  hash: string,
): Promise<boolean> {
  try {
    return await compare(password, hash);
  } catch {
    return false;
  }
}

/**
 * Constant-time credential check. Returns the manufacturer on success;
 * throws `unauthenticated()` with generic copy on any failure.
 */
export async function checkPasswordCredentials(
  holderEmail: string,
  password: string,
  repos: Pick<AuthManufacturerRepository, "findByHolderEmail">,
  options: { compare?: typeof bcryptCompare } = {},
): Promise<Manufacturer> {
  const compare = options.compare ?? bcryptCompare;
  const account = await repos.findByHolderEmail(holderEmail);
  if (!account) {
    // Dummy compare keeps failure timing constant regardless of existence.
    await safeCompare(compare, password, DUMMY_BCRYPT_HASH);
    throw unauthenticated(INVALID_CREDENTIALS_MESSAGE);
  }
  const matches = await safeCompare(compare, password, account.passwordHash);
  if (!matches) {
    throw unauthenticated(INVALID_CREDENTIALS_MESSAGE);
  }
  return account;
}
