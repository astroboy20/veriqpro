"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: "default" | "success" | "error";
}

/**
 * Shared transient notification surface (tier-change congratulations,
 * issuance notices, etc.). Purely presentational: callers own the message list
 * and dismissal; auto-dismiss runs only while a toast is mounted.
 */
export function Toast({
  toast,
  onDismiss,
  durationMs = 5000,
}: {
  toast: ToastMessage;
  onDismiss?: (id: string) => void;
  durationMs?: number;
}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVisible(false);
      onDismiss?.(toast.id);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, durationMs, onDismiss]);

  return (
    <div
      role="status"
      className={cn(
        "pointer-events-auto flex w-full max-w-sm flex-col gap-1 rounded-2xl border bg-white/70 p-4 text-foreground shadow-lg backdrop-blur transition-opacity duration-300 motion-reduce:transition-none dark:bg-slate-900/70",
        toast.variant === "success" && "border-emerald-400/40",
        toast.variant === "error" && "border-destructive/40",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-foreground">{toast.title}</p>
        {onDismiss && (
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => {
              setVisible(false);
              onDismiss(toast.id);
            }}
            className="rounded-md px-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            ✕
          </button>
        )}
      </div>
      {toast.description && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {toast.description}
        </p>
      )}
    </div>
  );
}

/** Bottom-right toast stack wrapper. */
export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss?: (id: string) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-3 sm:inset-x-auto sm:right-6 sm:bottom-6"
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

export default Toast;
