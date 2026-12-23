"use client";

import React from "react";

import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { useGetProductLineQuery } from "@/store/api/product-lines";
import type { ApiClientError } from "@/store/api/base";
import type { ProductLineDetail as ProductLineDetailDto } from "@/lib/core/types";

/**
 * Product detail view (Task 7.2; Requirement 2.5).
 *
 * Shows the full product details for a selected product line: name, unit
 * size, associated image (served through the short-lived signed URL minted by
 * the DTO serializer), and the exact number of QR codes generated for the
 * line. All async state routes through the shared `QueryState` wrapper.
 */
export function ProductLineDetail({
  id,
  onClose,
}: {
  id: string;
  onClose?: () => void;
}) {
  const { data, isLoading, isError, error, refetch } = useGetProductLineQuery(id);

  return (
    <section className="flex flex-col gap-6">
      <QueryState
        isLoading={isLoading}
        isError={isError}
        error={(error ?? undefined) as ApiClientError | undefined}
        data={data as ProductLineDetailDto | undefined}
        onRetry={() => refetch()}
        skeletonVariant="card"
        emptyTitle="Product line unavailable"
        emptyDescription="This product line could not be found."
      >
        {(line: ProductLineDetailDto) => (
          <div className="flex flex-col gap-6 rounded-2xl border border-border bg-white/70 p-6 shadow-lg backdrop-blur dark:bg-slate-900/70">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
              <div className="flex h-40 w-40 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted/40">
                {line.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={line.imageUrl}
                    alt={line.name}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-sm text-muted-foreground">
                    No image
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-3">
                <h2 className="text-lg font-semibold sm:text-xl">{line.name}</h2>
                <p className="text-sm text-muted-foreground">
                  Unit size: {line.unitSize}
                </p>
                <p className="text-sm">
                  <span className="font-semibold">{line.codeCount}</span> QR
                  code{line.codeCount === 1 ? "" : "s"} generated
                </p>
                <p className="text-xs text-muted-foreground">
                  Counterfeit threshold: {line.counterfeitThreshold} · Recycling:{" "}
                  {line.recyclingEnabled ? "enabled" : "disabled"} · Key version:{" "}
                  {line.keyVersion}
                </p>
              </div>
            </div>
            {onClose && (
              <Button variant="outline" className="self-start rounded-full" onClick={onClose}>
                Back to product lines
              </Button>
            )}
          </div>
        )}
      </QueryState>
    </section>
  );
}
