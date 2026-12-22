/**
 * apiKeysApi — manufacturer API key listing/issuance under `/api/v1/api-keys`.
 *
 * Tags: `ApiKeys`. Issuing a key invalidates the listing so the panel shows
 * the new prefix immediately; the plaintext key is rendered once from the
 * issuance response (`ApiKeyIssuance.plaintext`) and never retrievable after.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type { ApiKeyDto, ApiKeyIssuance } from "@/lib/core/types";
import { baseQuery } from "./base";

export const apiKeysApi = createApi({
  reducerPath: "apiKeysApi",
  baseQuery,
  tagTypes: ["ApiKeys"],
  endpoints: (builder) => ({
    listApiKeys: builder.query<ApiKeyDto[], void>({
      query: () => "/api-keys",
      providesTags: ["ApiKeys"],
    }),
    issueApiKey: builder.mutation<ApiKeyIssuance, void>({
      query: () => ({ url: "/api-keys", method: "POST" }),
      invalidatesTags: ["ApiKeys"],
    }),
  }),
});

export const { useListApiKeysQuery, useIssueApiKeyMutation } = apiKeysApi;
