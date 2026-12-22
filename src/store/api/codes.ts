/**
 * codesApi — QR generation endpoints under `/api/v1/codes`.
 *
 * Tags: `Codes` plus `ProductLine(id)` — generating codes changes each line's
 * cached code count (view-code StepOne consumes those counts), so every
 * mutation invalidates both.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type {
  CodeDto,
  GenerateBulkCodesRequest,
  GenerateCodeRequest,
  ULID,
} from "@/lib/core/types";
import { baseQuery } from "./base";

const productLineTag = (id: ULID) => ({ type: "ProductLine" as const, id });

export const codesApi = createApi({
  reducerPath: "codesApi",
  baseQuery,
  tagTypes: ["Codes", "ProductLine"],
  endpoints: (builder) => ({
    generateCode: builder.mutation<CodeDto, GenerateCodeRequest>({
      query: (body) => ({ url: "/codes", method: "POST", body }),
      invalidatesTags: (_result, _error, { productLineId }) => [
        "Codes",
        productLineTag(productLineId),
      ],
    }),
    generateBulkCodes: builder.mutation<
      CodeDto[],
      GenerateBulkCodesRequest
    >({
      query: (body) => ({ url: "/codes/bulk", method: "POST", body }),
      invalidatesTags: (_result, _error, { productLineId }) => [
        "Codes",
        productLineTag(productLineId),
      ],
    }),
    listCodes: builder.query<CodeDto[], ULID>({
      query: (productLineId) =>
        `/codes?productLineId=${encodeURIComponent(productLineId)}`,
      providesTags: (_result, _error, productLineId) => [
        "Codes",
        productLineTag(productLineId),
      ],
    }),
  }),
});

export const {
  useGenerateCodeMutation,
  useGenerateBulkCodesMutation,
  useListCodesQuery,
} = codesApi;
