/**
 * codesApi — QR generation endpoints under `/api/v1/codes`.
 *
 * Tags: `Codes` plus `ProductLine(id)` — generating codes changes each line's
 * cached code count (view-code StepOne and product-line detail consume those
 * counts), so every mutation invalidates both, and the product-lines slice
 * caches are invalidated cross-slice so counts/detail views refresh too.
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

/** Paginated listing arguments (`GET /codes?productLineId=&page=&pageSize=`). */
export interface ListCodesArgs {
  productLineId: ULID;
  page?: number;
  pageSize?: number;
}

/** Listing envelope served by the codes route: rows plus the exact total. */
export interface ListCodesResponse {
  codes: CodeDto[];
  total: number;
}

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
    listCodes: builder.query<ListCodesResponse, ListCodesArgs>({
      query: ({ productLineId, page, pageSize }) => {
        const params = new URLSearchParams({
          productLineId: encodeURIComponent(productLineId),
        });
        if (page) params.set("page", String(page));
        if (pageSize) params.set("pageSize", String(pageSize));
        return `/codes?${params.toString()}`;
      },
      // The `Codes` tag makes single/bulk generation invalidate every cached
      // listing so the view-code screens refresh without manual refetches.
      providesTags: (_result, _error, { productLineId }) => [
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
