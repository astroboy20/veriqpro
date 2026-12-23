"use client";

import React, { useState } from "react";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/ui/query-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Spinner } from "@/components/ui/spinner";
import { useGetProductLinesQuery } from "@/store/api/product-lines";
import {
  useGenerateCodeMutation,
  useGenerateBulkCodesMutation,
} from "@/store/api/codes";
import type { CodeDto } from "@/lib/core/types";

interface StepOneProps {
  onGenerated: (code: CodeDto) => void;
}

const StepOne = ({ onGenerated }: StepOneProps) => {
  const { data: productLines, isLoading, isError, error, refetch } =
    useGetProductLinesQuery();
  const [generateCode, { isLoading: isGenerating, error: generateError }] =
    useGenerateCodeMutation();
  const [
    generateBulkCodes,
    { isLoading: isBulkGenerating, error: bulkError, data: bulkResult, reset: resetBulk },
  ] = useGenerateBulkCodesMutation();

  // Single generation form state
  const [productLineId, setProductLineId] = useState("");
  const [batch, setBatch] = useState("");
  const [manufacturedOn, setManufacturedOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);

  // Bulk generation state
  const [quantity, setQuantity] = useState(1);
  const [bulkSuccess, setBulkSuccess] = useState<number | null>(null);

  const validateDates = (): boolean => {
    if (expiresOn && manufacturedOn && expiresOn < manufacturedOn) {
      setDateError("Expiry date must be on or after the manufacturing date.");
      return false;
    }
    setDateError(null);
    return true;
  };

  const handleGenerate = async () => {
    if (!productLineId || !batch || !manufacturedOn || !expiresOn) return;
    if (!validateDates()) return;
    try {
      const result = await generateCode({
        productLineId,
        batch,
        manufacturedOn,
        expiresOn,
      }).unwrap();
      onGenerated(result);
    } catch {
      // error rendered via generateError below
    }
  };

  const handleBulkGenerate = async () => {
    if (!productLineId || !batch || !manufacturedOn || !expiresOn) return;
    if (!validateDates()) return;
    setBulkSuccess(null);
    try {
      const results = await generateBulkCodes({
        productLineId,
        batch,
        manufacturedOn,
        expiresOn,
        quantity,
      }).unwrap();
      setBulkSuccess(results.length);
    } catch {
      // error rendered via bulkError below
    }
  };

  const isFormIncomplete = !productLineId || !batch || !manufacturedOn || !expiresOn;

  return (
    <div className="flex flex-col gap-6">
      {/* Product line selector */}
      <QueryState
        isLoading={isLoading}
        isError={isError}
        error={error ?? undefined}
        isEmpty={Array.isArray(productLines) && productLines.length === 0}
        onRetry={() => refetch()}
        skeletonVariant="card"
        emptyTitle="No product lines yet"
        emptyDescription="Create a product line first before generating codes."
        data={productLines}
      >
        {(lines) => (
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">Product line</label>
            <Select value={productLineId} onValueChange={setProductLineId}>
              <SelectTrigger className="w-full rounded-lg border-border">
                <SelectValue placeholder="Select a product line" />
              </SelectTrigger>
              <SelectContent>
                {lines.map((line) => (
                  <SelectItem key={line.id} value={line.id}>
                    {line.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </QueryState>

      {/* Single generation form */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
        <h2 className="text-base font-semibold">Generate a single code</h2>

        {generateError && <ErrorBanner error={generateError} />}

        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium" htmlFor="batch">
            Batch number
          </label>
          <Input
            id="batch"
            placeholder="e.g. BATCH-2026-001"
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium" htmlFor="manufacturedOn">
            Manufacturing date
          </label>
          <Input
            id="manufacturedOn"
            type="date"
            value={manufacturedOn}
            onChange={(e) => {
              setManufacturedOn(e.target.value);
              setDateError(null);
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium" htmlFor="expiresOn">
            Expiry date
          </label>
          <Input
            id="expiresOn"
            type="date"
            value={expiresOn}
            onChange={(e) => {
              setExpiresOn(e.target.value);
              setDateError(null);
            }}
          />
          {dateError && (
            <p role="alert" className="text-sm text-destructive">
              {dateError}
            </p>
          )}
        </div>

        <Button
          className="rounded-full"
          disabled={isGenerating || isFormIncomplete}
          onClick={handleGenerate}
        >
          {isGenerating ? (
            <span className="flex items-center gap-2">
              <Spinner size="sm" label="Generating" />
              Generating…
            </span>
          ) : (
            "Generate"
          )}
        </Button>
      </div>

      {/* Bulk generation card */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
        <h2 className="text-base font-semibold">Generate bulk codes</h2>

        {bulkError && <ErrorBanner error={bulkError} />}

        {bulkSuccess !== null && (
          <div
            role="status"
            className="flex flex-col gap-1 rounded-xl border border-green-200 bg-green-50 p-3 dark:border-green-800 dark:bg-green-950"
          >
            <p className="text-sm font-medium text-green-800 dark:text-green-200">
              {bulkSuccess} code{bulkSuccess === 1 ? "" : "s"} generated
              successfully.
            </p>
            <a
              href="/dashboard/view-code"
              className="text-sm font-semibold text-green-700 underline underline-offset-2 dark:text-green-300"
            >
              View codes →
            </a>
          </div>
        )}

        {isBulkGenerating ? (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-3">
            <Spinner size="sm" label="Generating bulk codes" />
            <span className="text-sm text-muted-foreground">
              Generating {quantity} code{quantity === 1 ? "" : "s"}…
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium" htmlFor="quantity">
              Quantity (1–1000)
            </label>
            <Input
              id="quantity"
              type="number"
              min={1}
              max={1000}
              value={quantity}
              onChange={(e) => {
                const val = Math.max(1, Math.min(1000, Number(e.target.value)));
                setQuantity(val);
                setBulkSuccess(null);
              }}
            />
          </div>
        )}

        <Button
          variant="outline"
          className="rounded-full"
          disabled={isBulkGenerating || isFormIncomplete}
          onClick={handleBulkGenerate}
        >
          {isBulkGenerating ? (
            <span className="flex items-center gap-2">
              <Spinner size="sm" label="Generating" />
              Generating…
            </span>
          ) : (
            "Generate Bulk Codes"
          )}
        </Button>
      </div>
    </div>
  );
};

export { StepOne };
