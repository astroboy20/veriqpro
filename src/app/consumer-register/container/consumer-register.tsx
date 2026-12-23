"use client";

/**
 * ConsumerRegisterContainer — consumer registration form.
 *
 * Minimal form: email input, optional display name.
 * On success redirects to /profile?tierChanged=false.
 * Shows an ErrorBanner on failure (e.g. duplicate email).
 *
 * Requirements: 4.6, 5.1
 */

import { type ChangeEvent, type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useConsumerRegisterMutation } from "@/store/api/consumer-auth";
import { ErrorBanner } from "@/components/ui/error-banner";
import type { ApiClientError } from "@/store/api/base";

export function ConsumerRegisterContainer() {
  const router = useRouter();
  const [consumerRegister, { isLoading }] = useConsumerRegisterMutation();

  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ApiClientError | null>(null);

  const isValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setClientError(null);
    setApiError(null);

    if (!isValid) {
      setClientError("Please enter a valid email address.");
      return;
    }

    const body: { email: string; displayName?: string } = {
      email: email.trim(),
    };
    const trimmedName = displayName.trim();
    if (trimmedName.length > 0) {
      body.displayName = trimmedName;
    }

    const result = await consumerRegister(body);

    if ("error" in result) {
      setApiError(result.error as ApiClientError);
      return;
    }

    // Success — redirect to profile.
    router.push("/profile?tierChanged=false");
  }

  const displayError: ApiClientError | null = apiError
    ? apiError
    : clientError
    ? { status: 0, code: "VALIDATION_ERROR", message: clientError }
    : null;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      {/* Error banner */}
      {displayError && (
        <ErrorBanner
          error={displayError}
          message={
            displayError.code === "CONSUMER_EMAIL_CONFLICT"
              ? "An account with this email already exists. Try logging in instead."
              : undefined
          }
        />
      )}

      {/* Email */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-sm font-medium text-foreground">
          Email address <span aria-hidden="true" className="text-destructive">*</span>
        </label>
        <input
          id="email"
          type="email"
          name="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
          className="w-full rounded-xl border border-input bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          disabled={isLoading}
        />
      </div>

      {/* Display name (optional) */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="displayName" className="text-sm font-medium text-foreground">
          Display name{" "}
          <span className="text-muted-foreground font-normal">(optional)</span>
        </label>
        <input
          id="displayName"
          type="text"
          name="displayName"
          autoComplete="nickname"
          placeholder="How you appear on the leaderboard"
          value={displayName}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setDisplayName(e.target.value)}
          maxLength={80}
          className="w-full rounded-xl border border-input bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          disabled={isLoading}
        />
      </div>

      {/* Submit */}
      <button
        type="submit"
        disabled={isLoading || !isValid}
        className="mt-2 flex h-12 w-full items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary/80 px-6 text-sm font-semibold text-white transition-colors hover:from-primary/90 hover:to-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isLoading ? "Creating account…" : "Sign up free"}
      </button>

      {/* Back to scan */}
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/scan"
          className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Back to scan
        </Link>
      </p>
    </form>
  );
}

export default ConsumerRegisterContainer;
