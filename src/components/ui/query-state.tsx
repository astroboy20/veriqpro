"use client";

import type { ReactNode } from "react";

import type { SerializedError } from "@reduxjs/toolkit";

import type { ApiClientError } from "@/store/api/base";

import { EmptyState } from "./empty-state";
import { ErrorBanner } from "./error-banner";
import { Skeleton, type SkeletonVariant } from "./skeleton";

/**
 * Shared async-state wrapper (Requirements 10.6 / 11.1 loading-state
 * revision).
 *
 * Every async-driven screen routes its RTK Query state through this component
 * so pending/empty/rejected/fulfilled presentation is consistent app-wide:
 *
 * - pending   → `Skeleton` (variant mirrors the standing layout)
 * - rejected → `ErrorBanner` with a retry callback (re-dispatch / refetch)
 * - fulfilled + empty → `EmptyState` card
 * - fulfilled → children render prop with the typed data
 *
 * The component itself never fetches; callers pass RTK Query state in and
 * keep components free of direct `fetch` calls.
 */
export interface QueryStateProps<T> {
  /** RTK Query `isLoading`/`isFetching`-driven pending flag. */
  isLoading: boolean;
  /** True when the query rejected (takes precedence over `error` when set). */
  isError?: boolean;
  /**
   * Error from RTK Query — may be `ApiClientError`, `SerializedError`, or
   * null/undefined. Normalized to `ApiClientError` internally before display.
   */
  error?: ApiClientError | SerializedError | null;
  /** True when the query fulfilled with an empty result (list/array/0 rows). */
  isEmpty?: boolean;
  /** Retry callback wired to refetch/re-dispatch. */
  onRetry?: () => void;
  /** Skeleton shape that mirrors the screen layout being stood in for. */
  skeletonVariant?: SkeletonVariant;
  /** Optional class applied to the pending skeleton. */
  skeletonClassName?: string;
  /** Optional pending-state override (defaults to the Skeleton variant). */
  renderPending?: () => ReactNode;
  /** Optional empty-state copy overrides. */
  emptyTitle?: string;
  emptyDescription?: string;
  /** Optional node rendered inside the empty state (e.g. a CTA button). */
  emptyAction?: ReactNode;
  /** Optional render prop for the empty state (defaults to EmptyState). */
  renderEmpty?: () => ReactNode;
  /** Optional render prop for the rejected state (defaults to ErrorBanner). */
  renderError?: (error: ApiClientError, retry?: () => void) => ReactNode;
  /** Render prop receiving the typed fulfilled data. */
  children: (data: T) => ReactNode;
}

/** Coerce any RTK Query error shape into the display-safe `ApiClientError`. */
function toApiClientError(
  err: ApiClientError | SerializedError | null | undefined,
): ApiClientError {
  if (!err) {
    return { status: 0, code: "UNKNOWN_ERROR", message: "The request could not be completed." };
  }
  // ApiClientError always has `status` as a number field.
  if ("status" in err && typeof (err as ApiClientError).status === "number") {
    return err as ApiClientError;
  }
  // SerializedError has `message` and optionally `name`/`code` as strings.
  const se = err as SerializedError;
  return {
    status: 0,
    code: se.code ?? "UNKNOWN_ERROR",
    message: se.message ?? "The request could not be completed.",
  };
}

export function QueryState<T>({
  isLoading,
  isError = false,
  error = null,
  isEmpty = false,
  onRetry,
  skeletonVariant = "list",
  skeletonClassName,
  renderPending,
  emptyTitle = "Nothing here yet",
  emptyDescription,
  emptyAction,
  renderEmpty,
  renderError,
  children,
  data,
}: QueryStateProps<T> & { data: T | undefined }): ReactNode {
  if (isLoading) {
    return renderPending ? (
      renderPending()
    ) : (
      <Skeleton variant={skeletonVariant} className={skeletonClassName} />
    );
  }
  if (isError || error) {
    const failure = toApiClientError(error);
    return renderError ? (
      renderError(failure, onRetry)
    ) : (
      <ErrorBanner error={failure} onRetry={onRetry} />
    );
  }
  if (isEmpty) {
    return renderEmpty ? (
      renderEmpty()
    ) : (
      <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
    );
  }
  return children(data as T);
}

export default QueryState;
