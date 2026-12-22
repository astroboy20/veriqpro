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
import { productLinesApi } from "./product-lines";
import { baseQuery } from "./base";

const productLineTag = (id: ULID) => ({ type: "ProductLine" as const, id });

/** Cross-slice invalidation: refresh cached product-line code counts. */
const invalidateProductLineCaches = (productLineId: ULID) => [
  { type: "ProductLines" as const },
  { type: "ProductLine" as const, id: productLineId },
];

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
      // Tags are slice-scoped, so also refresh productLinesApi caches whose
      // cached code counts and detail views depend on the new code row.
      onQueryStarted: async ({ productLineId }, { dispatch, queryFulfilled }) => {
        dispatch(
          productLinesApi.util.invalidateTags(
            invalidateProductLineCaches(productLineId),
          ),
        );
        await queryFulfilled;
      },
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
      onQueryStarted: async ({ productLineId }, { dispatch, queryFulfilled }) => {
        dispatch(
          productLinesApi.util.invalidateTags(
            invalidateProductLineCaches(productLineId),
          ),
        );
        await queryFulfilled;
      },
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
