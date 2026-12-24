/**
 * authApi — `/api/v1/auth/*` endpoints.
 *
 * Mutations: register (immediate activation + session), login, logout.
 * Query: getSession (session cookie read).
 * Tags: `Session`, `Manufacturer` — the session/manufacturer caches refresh
 * after every auth mutation so guarded screens re-read auth state.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type {
  AuthSuccess,
  LoginRequest,
  RegisterRequest,
  RegisterResponse,
  SessionInfo,
} from "@/lib/core/types";
import { baseQuery } from "./base";

export const authApi = createApi({
  reducerPath: "authApi",
  baseQuery,
  tagTypes: ["Session", "Manufacturer"],
  endpoints: (builder) => ({
    register: builder.mutation<RegisterResponse, RegisterRequest>({
      query: (body) => ({ url: "/auth/register", method: "POST", body }),
      invalidatesTags: ["Session", "Manufacturer"],
    }),
    login: builder.mutation<AuthSuccess, LoginRequest>({
      query: (body) => ({ url: "/auth/login", method: "POST", body }),
      invalidatesTags: ["Session", "Manufacturer"],
    }),
    updateProfile: builder.mutation<AuthSuccess, { logoUrl: string | null }>({
      query: (body) => ({ url: "/auth/profile", method: "PATCH", body }),
      invalidatesTags: ["Session", "Manufacturer"],
    }),
    logout: builder.mutation<void, void>({
      query: () => ({ url: "/auth/logout", method: "POST" }),
      invalidatesTags: ["Session", "Manufacturer"],
    }),
    getSession: builder.query<SessionInfo, void>({
      query: () => "/auth/session",
      providesTags: ["Session", "Manufacturer"],
    }),
  }),
});

export const {
  useRegisterMutation,
  useLoginMutation,
  useLogoutMutation,
  useUpdateProfileMutation,
  useGetSessionQuery,
} = authApi;
