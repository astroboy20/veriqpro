"use client";

/**
 * Camera QR scan page — `/scan`
 *
 * Scanning strategy by capability: native `BarcodeDetector` where available
 * (Chrome/Android), otherwise an in-browser jsQR decode loop over video
 * frames (covers iOS Safari, which ships `getUserMedia` but no
 * `BarcodeDetector`), and a manual URL entry field as the final fallback
 * (Req 10.5) so consumers who navigate directly via a typed / pasted URL
 * still reach the verify result screen.
 *
 * Requirements: 10.1, 10.3, 10.4, 10.5, 10.6
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import jsQR from "jsqr";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ScanState =
  | { phase: "detecting" }       // checking BarcodeDetector support
  | { phase: "unsupported" }     // BarcodeDetector not available
  | { phase: "requesting" }      // waiting for camera permission
  | { phase: "denied" }          // camera permission denied
  | { phase: "scanning" }        // camera stream active, scanning frames
  | { phase: "detected"; token: string }; // QR code found, navigating

/* ------------------------------------------------------------------ */
/* BarcodeDetector feature detection                                   */
/* ------------------------------------------------------------------ */

function isBarcodeDetectorSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "BarcodeDetector" in window &&
    typeof (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector === "function"
  );
}

/**
 * Extract the verify token from a QR code raw value. The QR may encode either
 * the full URL (`https://…/verify/<token>`) or just the token string directly.
 */
function extractToken(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    // e.g. https://example.com/verify/eyJ…
    const match = url.pathname.match(/\/verify\/(.+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
  } catch {
    // rawValue is not a valid URL — treat it as a bare token
  }

  // Bare token (no slashes, no protocol)
  if (!trimmed.includes("/") && !trimmed.includes(" ")) {
    return trimmed;
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Manual URL fallback                                                 */
/* ------------------------------------------------------------------ */

function ManualFallback() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const token = extractToken(input);
    if (!token) {
      setError("Please enter a valid verify URL or token.");
      return;
    }
    router.push(`/verify/${encodeURIComponent(token)}`);
  }

  return (
    <div className="rounded-2xl bg-white/80 p-6 shadow-md dark:bg-slate-900/80">
      <p className="mb-1 text-base font-semibold text-foreground">
        Enter verify URL manually
      </p>
      <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
        Paste the full verify link or token from the product packaging.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <input
          type="url"
          inputMode="url"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="https://example.com/verify/…"
          aria-label="Verify URL"
          className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          disabled={!input.trim()}
        >
          Verify product
        </button>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Camera scanner                                                      */
/* ------------------------------------------------------------------ */

function CameraScanner({ onDetected }: { onDetected: (token: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectedRef = useRef(false);

  const stopStream = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        // Native BarcodeDetector where available; jsQR frame-decoding
        // otherwise (iOS Safari has getUserMedia but no BarcodeDetector).
        type NativeDetector = {
          detect(img: HTMLVideoElement): Promise<{ rawValue: string }[]>;
        };
        let detector: NativeDetector | null = null;
        if (isBarcodeDetectorSupported()) {
          const BarcodeDetectorClass = (
            window as unknown as {
              BarcodeDetector: new (opts: { formats: string[] }) => NativeDetector;
            }
          ).BarcodeDetector;
          detector = new BarcodeDetectorClass({ formats: ["qr_code"] });
        }
        const canvas = document.createElement("canvas");
        let lastJsQrAttemptMs = 0;

        async function scanFrame() {
          if (cancelled || detectedRef.current) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            let rawValues: string[] = [];
            try {
              if (detector) {
                const barcodes = await detector.detect(video);
                rawValues = barcodes.map((b) => b.rawValue);
              } else {
                const nowMs = performance.now();
                if (nowMs - lastJsQrAttemptMs >= 150) {
                  lastJsQrAttemptMs = nowMs;
                  const width = video.videoWidth || 640;
                  const height = video.videoHeight || 480;
                  canvas.width = width;
                  canvas.height = height;
                  const ctx = canvas.getContext("2d", {
                    willReadFrequently: true,
                  });
                  if (ctx) {
                    ctx.drawImage(video, 0, 0, width, height);
                    const imageData = ctx.getImageData(0, 0, width, height);
                    const result = jsQR(
                      imageData.data,
                      imageData.width,
                      imageData.height,
                      { inversionAttempts: "attemptBoth" },
                    );
                    if (result?.data) rawValues = [result.data];
                  }
                }
              }
            } catch {
              // Detection errors are non-fatal; continue scanning
            }
            for (const rawValue of rawValues) {
              const token = extractToken(rawValue);
              if (token && !detectedRef.current) {
                detectedRef.current = true;
                stopStream();
                onDetected(token);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        }

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch {
        // stream start failure handled by parent state
      }
    }

    start();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [onDetected, stopStream]);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black shadow-lg">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        ref={videoRef}
        playsInline
        muted
        className="h-72 w-full object-cover"
        aria-label="Camera viewfinder for QR scanning"
      />
      {/* Scan guide overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div className="h-48 w-48 rounded-2xl border-4 border-white/70 opacity-80" />
      </div>
      <p className="absolute bottom-3 left-0 right-0 text-center text-sm font-medium text-white/90">
        Point at the QR code on the product
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Permission request / denied states                                  */
/* ------------------------------------------------------------------ */

function RequestingPermission() {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl bg-white/80 p-8 text-center shadow-md dark:bg-slate-900/80">
      <span aria-hidden="true" className="text-4xl">📷</span>
      <p className="text-base font-semibold">Allow camera access</p>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Tap <strong>Allow</strong> when prompted to use your camera to scan the
        QR code.
      </p>
    </div>
  );
}

function PermissionDenied({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-6 text-center shadow-md">
        <span aria-hidden="true" className="mb-3 block text-4xl">🚫</span>
        <p className="mb-1 text-base font-semibold">Camera access denied</p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Allow camera access in your browser settings and try again, or enter
          the verify URL manually below.
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-full border border-border bg-background px-6 py-3 text-sm font-semibold transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Try camera again
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Detected / navigating state                                         */
/* ------------------------------------------------------------------ */

function Navigating({ token }: { token: string }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl bg-white/80 p-8 text-center shadow-md dark:bg-slate-900/80">
      <span
        role="status"
        aria-label="Loading"
        className="inline-block h-10 w-10 animate-spin rounded-full border-[3px] border-current border-t-transparent motion-reduce:animate-none"
      />
      <p className="text-base font-semibold">QR code detected</p>
      <p className="text-sm text-muted-foreground">Verifying product…</p>
      <code className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap rounded-lg bg-muted px-3 py-1 text-xs text-muted-foreground">
        {token.length > 40 ? `${token.slice(0, 40)}…` : token}
      </code>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main page                                                           */
/* ------------------------------------------------------------------ */

export default function ScanPage() {
  const router = useRouter();
  const [state, setState] = useState<ScanState>({ phase: "detecting" });

  useEffect(() => {
    // Camera is usable with either BarcodeDetector or the jsQR loop; only a
    // browser without getUserMedia at all (or on insecure origins) is left
    // with the manual-entry fallback.
    if (!navigator.mediaDevices?.getUserMedia) {
      setState({ phase: "unsupported" });
      return;
    }
    setState({ phase: "requesting" });
    // Kick off camera stream straight away; CameraScanner handles the
    // getUserMedia call and surfaces denied state via its own error boundary.
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        // Stop the probe stream immediately — CameraScanner will re-open it.
        stream.getTracks().forEach((t) => t.stop());
        setState({ phase: "scanning" });
      })
      .catch(() => {
        setState({ phase: "denied" });
      });
  }, []);

  const handleDetected = useCallback(
    (token: string) => {
      setState({ phase: "detected", token });
      router.push(`/verify/${encodeURIComponent(token)}`);
    },
    [router],
  );

  const retryCamera = useCallback(() => {
    setState({ phase: "requesting" });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        stream.getTracks().forEach((t) => t.stop());
        setState({ phase: "scanning" });
      })
      .catch(() => {
        setState({ phase: "denied" });
      });
  }, []);

  return (
    <main className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      {/* Branding header */}
      <header className="border-b border-border/40 bg-white/60 px-4 py-3 backdrop-blur dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-sm items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/mizar/fmcg-logo.png"
            alt="Mizar Amazing Foods"
            className="h-9 w-auto rounded-md bg-brand-deep px-1 py-0.5"
          />
          <span className="leading-tight">
            <span className="block text-base font-bold tracking-tight text-primary">
              Mizar Amazing Foods
            </span>
            <span className="block text-sm text-muted-foreground">
              Secured by VeriQPro
            </span>
          </span>
          <span className="ml-auto rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
            Scan product
          </span>
        </div>
      </header>

      <section className="flex flex-1 flex-col px-4 py-6">
        <div className="mx-auto w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-xl font-bold text-foreground">
              Scan QR code
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Point your camera at the QR code on the product to verify its
              authenticity.
            </p>
          </div>

          {/* Phase-driven UI */}
          {state.phase === "detecting" && (
            <div className="flex justify-center py-8">
              <span
                role="status"
                aria-label="Detecting camera support"
                className="inline-block h-10 w-10 animate-spin rounded-full border-[3px] border-current border-t-transparent motion-reduce:animate-none"
              />
            </div>
          )}

          {state.phase === "requesting" && <RequestingPermission />}

          {state.phase === "denied" && (
            <>
              <PermissionDenied onRetry={retryCamera} />
              <div className="relative flex items-center gap-3">
                <div className="flex-1 border-t border-border" />
                <span className="text-xs text-muted-foreground">or</span>
                <div className="flex-1 border-t border-border" />
              </div>
              <ManualFallback />
            </>
          )}

          {state.phase === "scanning" && (
            <CameraScanner onDetected={handleDetected} />
          )}

          {state.phase === "detected" && (
            <Navigating token={state.token} />
          )}

          {state.phase === "unsupported" && (
            <>
              {/* No camera API at all: manual entry is the only path (Req 10.5) */}
              <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm leading-relaxed text-amber-800 dark:text-amber-300">
                <strong className="font-semibold">Camera scanning unavailable</strong>
                <p className="mt-1 text-sm">
                  Your browser does not support camera access. Enter the
                  verify URL from the product packaging below.
                </p>
              </div>
              <ManualFallback />
            </>
          )}

          {/* Always show manual fallback when supported but we haven't
              detected yet, as a secondary option beneath the camera view */}
          {state.phase === "scanning" && (
            <>
              <div className="relative flex items-center gap-3">
                <div className="flex-1 border-t border-border" />
                <span className="text-xs text-muted-foreground">
                  Can&apos;t scan? Enter manually
                </span>
                <div className="flex-1 border-t border-border" />
              </div>
              <ManualFallback />
            </>
          )}
        </div>
      </section>
    </main>
  );
}
