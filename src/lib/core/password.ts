/**
 * Password policy (Requirement 1.7).
 *
 * Minimum 8 characters with at least one uppercase letter, one lowercase
 * letter, one digit, and one special character. Mirrors the server-side Zod
 * schema used at the API boundary and the client-side register form check.
 */

export interface PasswordValidation {
  ok: boolean;
  reason?: string;
}

export const PASSWORD_POLICY_MESSAGE =
  "Password must be at least 8 characters long and include an uppercase letter, a lowercase letter, a digit, and a special character.";

const SPECIAL_CLASS_PATTERN = /[^A-Za-z0-9]/;

/** Validate a password against the strength policy; never throws. */
export function validatePassword(pw: string): PasswordValidation {
  if (typeof pw !== "string" || pw.length < 8) {
    return { ok: false, reason: PASSWORD_POLICY_MESSAGE };
  }
  if (!/[A-Z]/.test(pw)) {
    return { ok: false, reason: "Password must include at least one uppercase letter." };
  }
  if (!/[a-z]/.test(pw)) {
    return { ok: false, reason: "Password must include at least one lowercase letter." };
  }
  if (!/\d/.test(pw)) {
    return { ok: false, reason: "Password must include at least one digit." };
  }
  if (!SPECIAL_CLASS_PATTERN.test(pw)) {
    return { ok: false, reason: "Password must include at least one special character." };
  }
  return { ok: true };
}
