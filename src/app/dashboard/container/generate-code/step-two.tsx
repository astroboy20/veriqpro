"use client";

import React, { useRef, useState } from "react";
import QRCode from "react-qr-code";
import { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { CodeDto } from "@/lib/core/types";

/** Format an ISO date string to e.g. "10 Jan 2026". */
function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

/** Download the QR SVG rendered as a PNG via an offscreen canvas. */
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

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    URL.revokeObjectURL(url);
    return;
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 256, 256);
  ctx.drawImage(img, 0, 0, 256, 256);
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

interface StepTwoProps {
  code: CodeDto;
  router: AppRouterInstance;
}

const StepTwo = ({ code, router }: StepTwoProps) => {
  const qrContainerRef = useRef<HTMLDivElement>(null);

  // Encode the public verify URL so any phone camera can open the result
  // page directly; bare tokens only work through the in-app scanner.
  const qrValue = code.token
    ? `${window.location.origin}/verify/${encodeURIComponent(code.token)}`
    : code.serial;
  const displaySerial =
    code.serial.length > 12 ? `${code.serial.slice(0, 12)}…` : code.serial;
  const filename = `vqp-${code.serial.slice(0, 8)}.png`;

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

  return (
    <div className="flex flex-col gap-6">
      {/* QR card */}
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-white/70 p-6 shadow-md backdrop-blur dark:bg-slate-900/70">
        <div
          ref={qrContainerRef}
          className="rounded-xl border border-dashed border-border bg-white p-4"
        >
          <QRCode
            size={200}
            style={{ height: "auto", maxWidth: "100%", width: "100%" }}
            value={qrValue}
            viewBox="0 0 256 256"
          />
        </div>

        {/* Metadata */}
        <div className="w-full divide-y divide-border rounded-xl border border-border bg-background">
          <div className="flex justify-between px-4 py-2.5 text-sm">
            <span className="font-medium text-muted-foreground">Serial</span>
            <span className="font-mono">{displaySerial}</span>
          </div>
          <div className="flex justify-between px-4 py-2.5 text-sm">
            <span className="font-medium text-muted-foreground">Batch</span>
            <span>{code.batch}</span>
          </div>
          <div className="flex justify-between px-4 py-2.5 text-sm">
            <span className="font-medium text-muted-foreground">Manufactured</span>
            <span>{formatDate(code.manufacturedOn)}</span>
          </div>
          <div className="flex justify-between px-4 py-2.5 text-sm">
            <span className="font-medium text-muted-foreground">Expires</span>
            <span>{formatDate(code.expiresOn)}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex w-full flex-col gap-3">
          <Button
            className="rounded-full"
            onClick={handleDownload}
            disabled={downloading}
          >
            {downloading ? (
              <>
                <Spinner size="sm" label="Preparing PNG" />
                Preparing…
              </>
            ) : (
              "Download PNG"
            )}
          </Button>
          <Button
            variant="outline"
            className="rounded-full"
            onClick={() => router.push("/dashboard/view-code")}
          >
            View generated codes
          </Button>
        </div>
      </div>

      {/* Footer */}
      <div className="rounded-xl border border-border bg-white p-3 shadow-sm dark:bg-slate-900">
        <p className="text-sm font-semibold">Powered by veriqpro</p>
        <p className="text-sm font-normal text-muted-foreground">
          Generating secure and unique product codes for your brand.
        </p>
      </div>
    </div>
  );
};

export { StepTwo };
