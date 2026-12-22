/**
 * verifyApi — public consumer verification `/api/v1/verify/:token`.
 *
 * Deliberately has NO tags and NO caching: every scan must hit the server so a
 * Scan_Event is recorded and duplicate-window/reward/alert logic runs
 * (Req 4.4). `refetchOnMountOrArgChange: true` plus `keepUnusedDataFor: 0`
 * ensure re-visiting the same token re-verifies instead of replaying cache.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type { VerifyResult } from "@/lib/core/types";
import { baseQuery } from "./base";

export const verifyApi = createApi({
  reducerPath: "verifyApi",
  baseQuery,
  tagTypes: [],
  keepUnusedDataFor: 0,
  endpoints: (builder) => ({
    verifyToken: builder.query<VerifyResult, string>({
      query: (token) => `/verify/${encodeURIComponent(token)}`,
    }),
  }),
});

export const { useVerifyTokenQuery } = verifyApi;

/**
 * Centralized verification hook: forces a fresh request on every mount even
 * for a repeat scan of the same token, so a Scan_Event is always recorded
 * (Req 4.4). Pairs with the slice-level `keepUnusedDataFor: 0`.
 */
export const useVerifyScan = (
  token: string,
): ReturnType<typeof useVerifyTokenQuery> =>
  useVerifyTokenQuery(token, { refetchOnMountOrArgChange: true });
