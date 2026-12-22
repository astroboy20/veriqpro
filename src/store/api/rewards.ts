/**
 * rewardsApi — consumer rewards endpoints.
 *
 * - `getMyRewards` — GET /rewards/me (consumer session).
 * - `getLeaderboard` — GET /rewards/leaderboard, polled at most every 60 s
 *   (Req 5.7) using RTK Query's `pollingInterval`, never hand-rolled timers.
 * - `recyclingCheckIn` — POST /recycling/check-in with geo attestation;
 *   grouped here because it returns the same award-outcome payload.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type {
  LeaderboardEntry,
  RecyclingCheckInRequest,
  RecyclingCheckInResponse,
  RewardsSummary,
} from "@/lib/core/types";
import { baseQuery } from "./base";

/** Leaderboard poll cadence: at most once per 60 s (Requirement 5.7). */
export const LEADERBOARD_POLLING_INTERVAL_MS = 60_000;

export const rewardsApi = createApi({
  reducerPath: "rewardsApi",
  baseQuery,
  tagTypes: ["Rewards", "Leaderboard"],
  endpoints: (builder) => ({
    getMyRewards: builder.query<RewardsSummary, void>({
      query: () => "/rewards/me",
      providesTags: ["Rewards"],
    }),
    getLeaderboard: builder.query<LeaderboardEntry[], void>({
      query: () => "/rewards/leaderboard",
      providesTags: ["Leaderboard"],
      keepUnusedDataFor: LEADERBOARD_POLLING_INTERVAL_MS / 1000,
      pollingInterval: LEADERBOARD_POLLING_INTERVAL_MS,
    }),
    recyclingCheckIn: builder.mutation<
      RecyclingCheckInResponse,
      RecyclingCheckInRequest
    >({
      query: (body) => ({ url: "/recycling/check-in", method: "POST", body }),
      invalidatesTags: ["Rewards"],
    }),
  }),
});

export const {
  useGetMyRewardsQuery,
  useGetLeaderboardQuery,
  useRecyclingCheckInMutation,
} = rewardsApi;
