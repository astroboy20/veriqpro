"use client";

/**
 * ApiKeysPanel — dashboard API key management (Task 13.1; Requirements 9.1,
 * 9.2, 9.4, 9.5, 9.6).
 *
 * Lists the manufacturer's API keys, allows issuing a new key (plaintext
 * revealed exactly once at issuance), and revoking active keys.
 */

import { ArrowLeft, Copy, Eye, EyeOff, KeyRound, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useState } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { QueryState } from "@/components/ui/query-state";
import { Spinner } from "@/components/ui/spinner";
import type { ApiClientError } from "@/store/api/base";
import type { ApiKeyDto, ApiKeyIssuance, ULID } from "@/lib/core/types";
import {
  useIssueApiKeyMutation,
  useListApiKeysQuery,
  useRevokeApiKeyMutation,
} from "@/store/api/api-keys";

/* ------------------------------------------------------------------ */
/* One-time plaintext reveal banner                                     */
/* ------------------------------------------------------------------ */

function PlaintextReveal({
  issuance,
  onDismiss,
}: {
  issuance: ApiKeyIssuance;
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [visible, setVisible] = useState(true);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issuance.plaintext);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard unavailable — user can copy manually */
    }
  };

  return (
    <div
      role="alert"
      className="rounded-2xl border border-amber-300/60 bg-amber-50/80 p-4 shadow-md backdrop-blur dark:border-amber-600/40 dark:bg-amber-900/20"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
            Save this key — it will not be shown again.
          </p>
          <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">
            Copy and store it securely before closing this panel.
          </p>
        </div>
        <button
          type="button"
          aria-label={visible ? "Hide key" : "Show key"}
          onClick={() => setVisible((v) => !v)}
          className="shrink-0 rounded-lg p-1 transition-colors hover:bg-amber-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-amber-800/40"
        >
          {visible ? (
            <EyeOff className="h-4 w-4 text-amber-700 dark:text-amber-400" />
          ) : (
            <Eye className="h-4 w-4 text-amber-700 dark:text-amber-400" />
          )}
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <code
          aria-label="API key plaintext"
          className="flex-1 overflow-x-auto rounded-lg border border-amber-300/40 bg-white/70 px-3 py-2 font-mono text-sm leading-relaxed tracking-wide text-amber-900 dark:bg-slate-900/60 dark:text-amber-200"
          style={{ wordBreak: "break-all" }}
        >
          {visible ? issuance.plaintext : "•".repeat(issuance.plaintext.length)}
        </code>
        <button
          type="button"
          onClick={copy}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-300/60 bg-amber-100/80 px-3 py-2 text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-amber-600/40 dark:bg-amber-900/30 dark:text-amber-300 dark:hover:bg-amber-800/50"
        >
          <Copy className="h-4 w-4" />
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs text-amber-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-400"
        >
          I have saved this key — dismiss
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Key row                                                              */
/* ------------------------------------------------------------------ */

function KeyRow({
  apiKey,
  onRevoke,
  revoking,
}: {
  apiKey: ApiKeyDto;
  onRevoke: (id: ULID) => void;
  revoking: boolean;
}) {
  const isRevoked = Boolean(apiKey.revokedAt);

  const fmt = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—";

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border/40 bg-white/70 p-4 shadow-sm backdrop-blur dark:bg-slate-900/70 sm:flex-row sm:items-center sm:gap-4">
      {/* Icon */}
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-accent/15"
      >
        <KeyRound className="h-5 w-5 text-primary" />
      </span>

      {/* Info */}
      <div className="flex flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <code className="font-mono text-[15px] font-semibold tracking-wide">
            {apiKey.prefix}…
          </code>
          {isRevoked && (
            <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-xs font-semibold text-destructive">
              Revoked
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Created {fmt(apiKey.createdAt)}
          {apiKey.lastUsedAt && ` · Last used ${fmt(apiKey.lastUsedAt)}`}
          {isRevoked && ` · Revoked ${fmt(apiKey.revokedAt)}`}
        </p>
      </div>

      {/* Revoke button */}
      {!isRevoked && (
        <button
          type="button"
          aria-label={`Revoke key ${apiKey.prefix}`}
          disabled={revoking}
          onClick={() => onRevoke(apiKey.id)}
          className="flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-destructive/30 px-3 py-1.5 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:self-auto"
        >
          {revoking ? (
            <Spinner size="sm" className="text-destructive" label="Revoking…" />
          ) : (
            <Trash2 className="h-4 w-4" />
          )}
          {revoking ? "Revoking…" : "Revoke"}
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main panel                                                           */
/* ------------------------------------------------------------------ */

export function ApiKeysPanel() {
  const router = useRouter();

  /* Queries */
  const { data, isLoading, isError, error, refetch } = useListApiKeysQuery();

  /* Mutations */
  const [issueApiKey, { isLoading: isIssuing, error: issueError }] =
    useIssueApiKeyMutation();
  const [revokeApiKey] = useRevokeApiKeyMutation();

  /* Local state */
  const [pendingIssuance, setPendingIssuance] = useState<ApiKeyIssuance | null>(
    null,
  );
  const [revokingIds, setRevokingIds] = useState<Set<ULID>>(new Set());
  const [revokeErrors, setRevokeErrors] = useState<Map<ULID, ApiClientError>>(
    new Map(),
  );

  /* Handlers */
  const handleIssue = async () => {
    setPendingIssuance(null);
    try {
      const result = await issueApiKey().unwrap();
      setPendingIssuance(result);
    } catch {
      /* error surfaced via issueError from RTK */
    }
  };

  const handleRevoke = async (id: ULID) => {
    if (
      !window.confirm(
        "Revoke this API key? Any integrations using it will stop working immediately.",
      )
    ) {
      return;
    }
    setRevokingIds((prev) => new Set(prev).add(id));
    setRevokeErrors((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
    try {
      await revokeApiKey(id).unwrap();
    } catch (err) {
      const typed = err as { data?: ApiClientError };
      setRevokeErrors((prev) =>
        new Map(prev).set(id, typed?.data ?? {
          status: 0,
          code: "UNKNOWN_ERROR",
          message: "The key could not be revoked. Please try again.",
        }),
      );
    } finally {
      setRevokingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const issueErr = issueError as { data?: ApiClientError } | undefined;
  const issueClientError: ApiClientError | null = issueErr?.data ?? null;

  return (
    <main className="px-4 py-5 sm:px-6 lg:py-8">
      {/* Header */}
      <header className="mb-6 flex items-center gap-3">
        <button
          type="button"
          aria-label="Go back"
          onClick={() => router.push("/dashboard")}
          className="rounded-full p-2 text-foreground transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-xl font-semibold sm:text-2xl">API Keys</h1>
      </header>

      <section className="flex flex-col gap-5">
        {/* Issue button + description */}
        <div className="flex flex-col gap-3 rounded-2xl border border-border/40 bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[15px] font-semibold">Issue a new API key</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Keys authenticate your ERP or inventory system against the
              VeriQPro API (500 requests/min).
            </p>
          </div>
          <button
            type="button"
            disabled={isIssuing}
            onClick={handleIssue}
            className="flex shrink-0 items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-5 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {isIssuing ? (
              <>
                <Spinner size="sm" className="text-primary" label="Issuing…" />
                Issuing…
              </>
            ) : (
              <>
                <KeyRound className="h-4 w-4" />
                Issue key
              </>
            )}
          </button>
        </div>

        {/* Issue error */}
        {issueClientError && (
          <ErrorBanner error={issueClientError} />
        )}

        {/* One-time plaintext reveal */}
        {pendingIssuance && (
          <PlaintextReveal
            issuance={pendingIssuance}
            onDismiss={() => setPendingIssuance(null)}
          />
        )}

        {/* Per-key revoke errors */}
        {revokeErrors.size > 0 &&
          Array.from(revokeErrors.entries()).map(([id, err]) => (
            <ErrorBanner key={id} error={err} />
          ))}

        {/* Key listing */}
        <QueryState
          isLoading={isLoading}
          isError={isError}
          error={error ?? null}
          isEmpty={Array.isArray(data) && data.length === 0}
          onRetry={refetch}
          skeletonVariant="list"
          emptyTitle="No API keys yet"
          emptyDescription="Issue a key to integrate with your ERP or inventory system."
          data={data}
        >
          {(keys: ApiKeyDto[]) => (
            <div className="flex flex-col gap-3">
              {keys.map((key) => (
                <KeyRow
                  key={key.id}
                  apiKey={key}
                  onRevoke={handleRevoke}
                  revoking={revokingIds.has(key.id)}
                />
              ))}
            </div>
          )}
        </QueryState>
      </section>
    </main>
  );
}
