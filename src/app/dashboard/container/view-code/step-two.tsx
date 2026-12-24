"use client";

import React, { useRef, useState } from "react";
import QRCode from "react-qr-code";

import { Spinner } from "@/components/ui/spinner";
import { QueryState } from "@/components/ui/query-state";
import { useListCodesQuery } from "@/store/api/codes";
import type { CodeDto, ProductLineDetail } from "@/lib/core/types";

/** Format an ISO date string to e.g. "10 Jan 2026 at 16:17". */
function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    const datePart = d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const timePart = d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return `${datePart} at ${timePart}`;
  } catch {
    return iso;
  }
}

/** Download the QR SVG inside the given container element as a PNG. */
async function downloadQrPng(container: HTMLDivElement, filename: string) {
  const svgElement = container.querySelector<SVGSVGElement>("svg");
  if (!svgElement) return;

  const svgData = new XMLSerializer().serializeToString(svgElement);
  const svgBlob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.src = url;
  await new Promise<void>((resolve) => {
    img.onload = () => resolve();
  });

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    URL.revokeObjectURL(url);
    return;
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  URL.revokeObjectURL(url);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }, "image/png");
}

interface CodeRowProps {
  code: CodeDto;
}

const CodeRow = ({ code }: CodeRowProps) => {
  const qrContainerRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    if (!qrContainerRef.current || downloading) return;
    setDownloading(true);
    try {
      await downloadQrPng(qrContainerRef.current, filename);
    } finally {
      setDownloading(false);
    }
  };
  // Encode the public verify URL so any phone camera can open the result
  // page directly; bare tokens only work through the in-app scanner.
  const qrValue = code.token
    ? `${window.location.origin}/verify/${encodeURIComponent(code.token)}`
    : code.serial;
  const displaySerial =
    code.serial.length > 10 ? `${code.serial.slice(0, 10)}…` : code.serial;
  const filename = `vqp-${code.serial.slice(0, 8)}.png`;

  return (
    <div className="flex items-center gap-4 rounded-2xl border border-border bg-white/70 p-4 shadow-md backdrop-blur dark:bg-slate-900/70">
      {/* Small QR */}
      <div
        ref={qrContainerRef}
        className="shrink-0 rounded-lg border border-border bg-white p-1"
        aria-label={`QR code for ${displaySerial}`}
      >
        <QRCode
          size={40}
          style={{ height: "40px", width: "40px" }}
          value={qrValue}
          viewBox="0 0 256 256"
        />
      </div>

      {/* Info */}
      <div className="flex flex-1 flex-col gap-0.5 overflow-hidden">
        <span className="truncate font-mono text-sm font-medium">
          {displaySerial}
        </span>
        <span className="text-sm text-muted-foreground">
          {formatDateTime(code.createdAt)}
        </span>
      </div>

      {/* Download */}
      <button
        type="button"
        aria-label={`Download QR for ${displaySerial}`}
        onClick={handleDownload}
        disabled={downloading}
        className="shrink-0 rounded-lg border border-border p-2 text-muted-foreground transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {downloading ? (
          <Spinner size="sm" label="Preparing PNG" />
        ) : (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
          aria-hidden="true"
        >
          <path d="M12 15V3" />
          <path d="M6 9l6 6 6-6" />
          <path d="M3 21h18" />
        </svg>
        )}
      </button>
    </div>
  );
};

interface StepTwoProps {
  productLine: ProductLineDetail;
  onBack?: () => void;
}

const StepTwo = ({ productLine, onBack }: StepTwoProps) => {
  const { data, isLoading, isError, error, refetch } = useListCodesQuery({
    productLineId: productLine.id,
  });

  const codes = data?.codes ?? [];

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold">{productLine.name}</h2>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="text-sm text-primary underline underline-offset-2 hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            (change)
          </button>
        )}
      </div>

      <QueryState
        isLoading={isLoading}
        isError={isError}
        error={error ?? undefined}
        isEmpty={!isLoading && !isError && codes.length === 0}
        onRetry={() => refetch()}
        skeletonVariant="list"
        emptyTitle="No codes yet"
        emptyDescription="No codes generated for this product line yet."
        data={codes}
      >
        {(codeList) => (
          <div className="flex flex-col gap-3">
            {codeList.map((code) => (
              <CodeRow key={code.id} code={code} />
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
};

export { StepTwo };
