"use client";

/**
 * ConsumerLoginContainer — returning-consumer sign-in form.
 *
 * Email + password verified by `POST /api/v1/consumer/login`; on success the
 * session cookie is set and we redirect to the rewards profile. Failures show
 * the server's generic invalid-credentials banner (no account-existence leak).
 *
 * Requirements: 4.6, 5.1
 */

import { type ChangeEvent, type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useConsumerLoginMutation } from "@/store/api/consumer-auth";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Spinner } from "@/components/ui/spinner";
import type { ApiClientError } from "@/store/api/base";

export function ConsumerLoginContainer() {
  const router = useRouter();
  const [consumerLogin, { isLoading }] = useConsumerLoginMutation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ApiClientError | null>(null);

  const isValid =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && password.length > 0;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setClientError(null);
    setApiError(null);

    if (!isValid) {
      setClientError("Please enter a valid email address and your password.");
      return;
    }

    const result = await consumerLogin({ email: email.trim(), password });

    if ("error" in result) {
      setApiError(result.error as ApiClientError);
      return;
    }

    // Success — session cookie set by the response; go to the profile.
    router.push("/profile?tierChanged=false");
  }

  const displayError: ApiClientError | null = apiError
    ? apiError
    : clientError
    ? { status: 0, code: "VALIDATION_ERROR", message: clientError }
    : null;

  const inputClass =
    "w-full rounded-xl border border-input bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      {displayError && <ErrorBanner error={displayError} />}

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
          className={inputClass}
          disabled={isLoading}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-medium text-foreground">
          Password <span aria-hidden="true" className="text-destructive">*</span>
        </label>
        <input
          id="password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          placeholder="****************"
          value={password}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            setPassword(e.target.value)
          }
          className={inputClass}
          disabled={isLoading}
        />
      </div>

      <button
        type="submit"
        disabled={isLoading || !isValid}
        className="mt-2 flex h-12 w-full items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary/80 px-6 text-sm font-semibold text-white transition-colors hover:from-primary/90 hover:to-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isLoading ? (
          <>
            <Spinner size="sm" label="Signing in" />
            Signing in…
          </>
        ) : (
          "Sign in"
        )}
      </button>

      <p className="text-center text-sm text-muted-foreground">
        New to VeriQPro?{" "}
        <Link
          href="/consumer-register"
          className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Create a free account
        </Link>
      </p>
    </form>
  );
}

export default ConsumerLoginContainer;
