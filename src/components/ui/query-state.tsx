"use client";

import type { ReactNode } from "react";

import { ApiClientError } from "@/store/api/base";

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
  /** Typed error from the shared base query normalization. */
  error?: ApiClientError | null;
  /** True when the query fulfilled with an empty result (list/array/0 rows). */
  isEmpty?: boolean;
  /** Retry callback wired to refetch/re-dispatch. */
  onRetry?: () => void;
  /** Skeleton shape that mirrors the screen layout being stood in for. */
  skeletonVariant?: SkeletonVariant;
  /** Optional class applied to the pending skeleton. */
  skeletonClassName?: string;
  /** Optional empty-state copy overrides. */
  emptyTitle?: string;
  emptyDescription?: string;
  /** Optional node rendered inside the empty state (e.g. a CTA button). */
  emptyAction?: ReactNode;
  /** Optional render prop for the rejected state (defaults to ErrorBanner). */
  renderError?: (error: ApiClientError, retry?: () => void) => ReactNode;
  /** Render prop receiving the typed fulfilled data. */
  children: (data: T) => ReactNode;
}

export function QueryState<T>({
  isLoading,
  error,
  isEmpty = false,
  onRetry,
  skeletonVariant = "list",
  skeletonClassName,
  emptyTitle = "Nothing here yet",
  emptyDescription,
  emptyAction,
  renderError,
  children,
  data,
}: QueryStateProps<T> & { data: T | undefined }): ReactNode {
  if (isLoading) {
    return (
      <Skeleton variant={skeletonVariant} className={skeletonClassName} />
    );
  }
  if (error) {
    return renderError ? (
      renderError(error, onRetry)
    ) : (
      <ErrorBanner error={error} onRetry={onRetry} />
    );
  }
  if (isEmpty) {
    return (
      <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
    );
  }
  return children(data as T);
}

export default QueryState;
