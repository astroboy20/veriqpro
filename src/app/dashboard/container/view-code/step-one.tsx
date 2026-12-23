"use client";

import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/ui/query-state";
import { useGetProductLinesQuery } from "@/store/api/product-lines";
import type { ProductLineDetail } from "@/lib/core/types";

interface StepOneProps {
  handleNext: (line: ProductLineDetail) => void;
}

const PLACEHOLDER_IMAGE = "/images/qr.png";

const StepOne = ({ handleNext }: StepOneProps) => {
  const { data, isLoading, isError, error, refetch } = useGetProductLinesQuery();
  const [search, setSearch] = useState("");

  const lines = useMemo(
    () =>
      (data ?? []).filter((line) =>
        line.name.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [data, search],
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Search */}
      <div className="relative">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
          <Search className="h-5 w-5" />
        </span>
        <Input
          aria-label="Search by product name"
          className="h-10 rounded-full border-border pl-12 text-sm"
          placeholder="Search by product name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <QueryState
        isLoading={isLoading}
        isError={isError}
        error={error ?? undefined}
        isEmpty={Array.isArray(data) && data.length === 0}
        onRetry={() => refetch()}
        skeletonVariant="list"
        emptyTitle="No product lines yet"
        emptyDescription="No product lines yet. Create one to get started."
        data={lines}
      >
        {(filteredLines) => (
          <div className="flex flex-col gap-4">
            {filteredLines.length === 0 && search.trim() ? (
              <p className="text-center text-sm text-muted-foreground">
                No product lines match &ldquo;{search}&rdquo;.
              </p>
            ) : (
              filteredLines.map((line) => (
                <button
                  key={line.id}
                  type="button"
                  onClick={() => handleNext(line)}
                  className="flex w-full items-center gap-4 rounded-2xl border border-border bg-white/70 p-4 text-left shadow-md backdrop-blur transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none dark:bg-slate-900/70"
                >
                  {/* Product image */}
                  <img
                    src={line.imageUrl || PLACEHOLDER_IMAGE}
                    alt={line.name}
                    width={56}
                    height={56}
                    className="h-14 w-14 shrink-0 rounded-xl object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src =
                        PLACEHOLDER_IMAGE;
                    }}
                  />

                  {/* Info */}
                  <span className="flex flex-1 flex-col gap-1">
                    <span className="text-sm font-semibold">{line.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {line.unitSize}
                    </span>
                    <span className="text-sm font-medium">
                      Codes generated: {line.codeCount}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </QueryState>
    </div>
  );
};

export { StepOne };
