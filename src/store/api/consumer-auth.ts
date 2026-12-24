/**
 * consumerAuthApi — consumer authentication endpoints.
 *
 * - `consumerRegister` mutation: POST /consumer/register
 * - `consumerLogin` mutation: POST /consumer/login
 * - `getConsumerSession` query: GET /consumer/session
 *
 * Requirements: 4.6, 5.1
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type { Consumer, SessionRole } from "@/lib/core/types";
import { baseQuery } from "./base";

/* ------------------------------------------------------------------ */
/* Request / Response types                                            */
/* ------------------------------------------------------------------ */

export interface ConsumerRegisterRequest {
  email: string;
  password: string;
  displayName?: string;
}

export interface ConsumerRegisterResponse {
  consumerId: string;
  sessionInfo: {
    authenticated: boolean;
    role: SessionRole;
    consumer: Consumer;
  };
  csrfToken: string;
}

export interface ConsumerLoginRequest {
  email: string;
  password: string;
}

export interface ConsumerLoginResponse {
  authenticated: boolean;
  role: SessionRole;
  consumer: Consumer;
  csrfToken: string;
}

export interface ConsumerSessionResponse {
  authenticated: boolean;
  role?: SessionRole;
  consumer?: Consumer;
}

/* ------------------------------------------------------------------ */
/* API slice                                                           */
/* ------------------------------------------------------------------ */

export const consumerAuthApi = createApi({
  reducerPath: "consumerAuthApi",
  baseQuery,
  tagTypes: ["ConsumerSession"],
  endpoints: (builder) => ({
    consumerRegister: builder.mutation<
      ConsumerRegisterResponse,
      ConsumerRegisterRequest
    >({
      query: (body) => ({
        url: "/consumer/register",
        method: "POST",
        body,
      }),
      invalidatesTags: ["ConsumerSession"],
    }),

    consumerLogin: builder.mutation<
      ConsumerLoginResponse,
      ConsumerLoginRequest
    >({
      query: (body) => ({
        url: "/consumer/login",
        method: "POST",
        body,
      }),
      invalidatesTags: ["ConsumerSession"],
    }),

    getConsumerSession: builder.query<ConsumerSessionResponse, void>({
      query: () => "/consumer/session",
      providesTags: ["ConsumerSession"],
    }),
  }),
});

export const {
  useConsumerRegisterMutation,
  useConsumerLoginMutation,
  useGetConsumerSessionQuery,
} = consumerAuthApi;
