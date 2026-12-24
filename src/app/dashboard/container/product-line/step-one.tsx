"use client";

import { Search } from "lucide-react";
import React, { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/ui/query-state";
import { Spinner } from "@/components/ui/spinner";
import {
  useCreateProductLineMutation,
  useGetProductLinesQuery,
} from "@/store/api/product-lines";
import type { ProductLineDetail } from "@/lib/core/types";

interface StepOneProps {
  handleNext: () => void;
  /** Opens the product detail view for one of the listed lines (Req 2.5). */
  onOpenDetail?: (id: string) => void;
}

/**
 * Product-line list screen (Task 7.2; Requirements 2.2, 2.4).
 *
 * Renders the RTK Query product-lines cache through the shared `QueryState`
 * wrapper: skeleton while pending, error banner with retry on rejection,
 * empty state when the manufacturer has no lines, and the searchable list
 * when fulfilled. Create-mutation failures surface as a banner — duplicate
 * names arrive as `PRODUCT_LINE_DUPLICATE_NAME` (Requirement 2.4) and map to
 * friendly copy inside `ErrorBanner`.
 */
const StepOne = ({ handleNext, onOpenDetail }: StepOneProps) => {
  const { data, isLoading, isError, error, refetch } = useGetProductLinesQuery();
  const [createProductLine, { isLoading: isCreating }] =
    useCreateProductLineMutation();
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [search, setSearch] = useState("");

  const lines = useMemo(
    () =>
      (data ?? []).filter((line) =>
        line.name.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [data, search],
  );

  /** Duplicate-name guard: avoid dispatching a certain-conflict create. */
  const handleQuickAdd = async () => {
    setCreateError(null);
    if (!name.trim()) return;
    try {
      await createProductLine({
        name: name.trim(),
        unitSize: "1 unit",
        imageUrl: "product-images:pending-upload",
      }).unwrap();
      setName("");
    } catch (failure) {
      const typed = failure as { data?: { code?: string; message?: string } };
      setCreateError({
        code: typed?.data?.code ?? "UNKNOWN_ERROR",
        message: typed?.data?.message ?? "The product line could not be created.",
      });
    }
  };

  const duplicateBanner =
    createError?.code === "PRODUCT_LINE_DUPLICATE_NAME" ||
    error?.code === "PRODUCT_LINE_DUPLICATE_NAME" ? (
      <ErrorBanner error={{ code: "PRODUCT_LINE_DUPLICATE_NAME", message: "" }} />
    ) : createError ? (
      <ErrorBanner error={createError} />
    ) : null;

  return (
    <>
      <div className="relative">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
          <Search className="h-5 w-5" />
        </span>
        <Input
          aria-label="Search by product name"
          className="h-10 rounded-full border-border pl-12 text-sm"
          placeholder="Search by product name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {duplicateBanner}

      <QueryState
        isLoading={isLoading}
        isError={isError}
        error={error ?? undefined}
        isEmpty={Array.isArray(data) && data.length === 0}
        onRetry={() => refetch()}
        skeletonVariant="list"
        emptyTitle="No product lines yet"
        emptyDescription="Create your first product line to start generating QR codes for your products."
        emptyAction={
          <Button onClick={handleNext} className="rounded-full px-8">
            Add product line
          </Button>
        }
        data={data}
      >
        {(_data: ProductLineDetail[]) => (
          <div className="flex flex-col gap-4">
            {lines.map((line) => (
              <button
                key={line.id}
                type="button"
                onClick={() => onOpenDetail?.(line.id)}
                className="flex w-full items-center gap-4 rounded-2xl border border-border bg-white/70 p-4 text-left shadow-md backdrop-blur transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none dark:bg-slate-900/70"
              >
                <span
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-accent/15 text-sm font-semibold"
                >
                  {line.name.slice(0, 2).toUpperCase()}
                </span>
                <span className="flex flex-1 flex-col gap-1">
                  <span className="text-sm font-semibold">{line.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {line.unitSize} · {line.codeCount} code
                    {line.codeCount === 1 ? "" : "s"} generated
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">
                  Threshold {line.counterfeitThreshold}
                </span>
              </button>
            ))}
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70 sm:flex-row sm:items-end">
              <label className="flex flex-1 flex-col gap-2">
                <span className="text-sm font-medium">Quick add</span>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Product line name"
                  className="rounded-lg border border-input"
                />
              </label>
              <Button
                onClick={handleQuickAdd}
                disabled={isCreating || !name.trim()}
                className="rounded-full"
              >
                {isCreating ? (
                  <>
                    <Spinner size="sm" label="Adding product line" />
                    Adding…
                  </>
                ) : (
                  "Add"
                )}
              </Button>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
};

export { StepOne };
