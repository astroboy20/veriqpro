/**
 * analyticsApi — dashboard metrics and counterfeit alerts.
 *
 * - `getAnalytics` — GET /analytics, polled at most every 30 s for the
 *   near-real-time refresh cadence (Req 6.8).
 * - `getAlerts` — GET /analytics/alerts.
 * - `resolveAlert` — POST /analytics/alerts/:id/resolve (path choice from the
 *   design's "alert resolve action").
 * - `updateThreshold` — per-product-line counterfeit threshold configuration,
 *   modelled as PATCH on the owning product line (min 2, default 5; Req 6.7);
 *   it also invalidates `ProductLines` and `ProductLine(id)` so cached line
 *   lists/details (threshold chips in analytics) refresh alongside `Analytics`.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type {
  AlertDto,
  AnalyticsResponse,
  ULID,
  UpdateThresholdRequest,
} from "@/lib/core/types";
import { productLinesApi } from "./product-lines";
import { baseQuery } from "./base";

/** Dashboard refresh cadence: at most once per 30 s (Requirement 6.8). */
export const ANALYTICS_POLLING_INTERVAL_MS = 30_000;

export const analyticsApi = createApi({
  reducerPath: "analyticsApi",
  baseQuery,
  tagTypes: ["Analytics", "Alerts", "ProductLines", "ProductLine"],
  endpoints: (builder) => ({
    getAnalytics: builder.query<AnalyticsResponse, void>({
      query: () => "/analytics",
      providesTags: ["Analytics"],
      keepUnusedDataFor: ANALYTICS_POLLING_INTERVAL_MS / 1000,
    }),
    getAlerts: builder.query<AlertDto[], void>({
      query: () => "/analytics/alerts",
      providesTags: ["Alerts"],
    }),
    resolveAlert: builder.mutation<AlertDto, ULID>({
      query: (id) => ({
        url: `/analytics/alerts/${encodeURIComponent(id)}/resolve`,
        method: "POST",
      }),
      invalidatesTags: ["Alerts", "Analytics"],
    }),
    updateThreshold: builder.mutation<
      void,
      { productLineId: ULID } & UpdateThresholdRequest
    >({
      query: ({ productLineId, ...body }) => ({
        url: `/product-lines/${encodeURIComponent(productLineId)}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_result, _error, { productLineId }) => [
        "Analytics",
        "Alerts",
        "ProductLines",
        { type: "ProductLine" as const, id: productLineId },
      ],
      // The threshold PATCH lands on /product-lines/:id server-side, so the
      // productLinesApi caches must refresh too (tags are slice-scoped).
      onQueryStarted: async (
        { productLineId },
        { dispatch, queryFulfilled },
      ) => {
        dispatch(
          productLinesApi.util.invalidateTags([
            { type: "ProductLines" as const },
            { type: "ProductLine" as const, id: productLineId },
          ]),
        );
        await queryFulfilled;
      },
    }),
  }),
});

export const {
  useGetAnalyticsQuery,
  useGetAlertsQuery,
  useResolveAlertMutation,
  useUpdateThresholdMutation,
} = analyticsApi;

/**
 * Centralized analytics hook: applies the Requirement 6.8 polling cadence
 * (<= 30 s) plus focus refetch so consuming screens never hand-roll timers.
 */
export const useAnalyticsQuery = (): ReturnType<
  typeof useGetAnalyticsQuery
> =>
  useGetAnalyticsQuery(undefined, {
    pollingInterval: ANALYTICS_POLLING_INTERVAL_MS,
    refetchOnFocus: true,
  });
