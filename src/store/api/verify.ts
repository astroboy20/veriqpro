/**
 * verifyApi — public consumer verification `/api/v1/verify/:token`.
 *
 * Deliberately has NO tags and NO caching: every scan must hit the server so a
 * Scan_Event is recorded and duplicate-window/reward/alert logic runs
 * (Req 4.4). `refetchOnMountOrArgChange: true` plus `keepUnusedDataFor: 0`
 * ensure re-visiting the same token re-verifies instead of replaying cache.
 *
 * Optional browser coordinates are forwarded as `?lat=&lng=` so the server
 * can store truncated geo on the scan event (Req 6.4/8.8) even without CDN
 * geo headers.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type { VerifyResult } from "@/lib/core/types";
import { baseQuery } from "./base";

export interface VerifyTokenArg {
  token: string;
  lat?: number;
  lng?: number;
}

export const verifyApi = createApi({
  reducerPath: "verifyApi",
  baseQuery,
  tagTypes: [],
  keepUnusedDataFor: 0,
  endpoints: (builder) => ({
    verifyToken: builder.query<VerifyResult, VerifyTokenArg>({
      query: ({ token, lat, lng }) => {
        const params = new URLSearchParams();
        if (lat !== undefined && lng !== undefined) {
          params.set("lat", String(lat));
          params.set("lng", String(lng));
        }
        const qs = params.toString();
        return `/verify/${encodeURIComponent(token)}${qs ? `?${qs}` : ""}`;
      },
    }),
  }),
});

export const { useVerifyTokenQuery } = verifyApi;

/**
 * Centralized verification hook: forces a fresh request on every mount even
 * for a repeat scan of the same token, so a Scan_Event is always recorded
 * (Req 4.4). Pairs with the slice-level `keepUnusedDataFor: 0`. Pass
 * `skip` while best-effort geolocation is still settling so exactly one
 * scan event (with coordinates when available) is recorded.
 */
export const useVerifyScan = (
  token: string,
  geo?: { lat: number; lng: number },
  skip = false,
): ReturnType<typeof useVerifyTokenQuery> =>
  useVerifyTokenQuery(
    { token, lat: geo?.lat, lng: geo?.lng },
    { refetchOnMountOrArgChange: true, skip },
  );
