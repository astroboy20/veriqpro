/**
 * productLinesApi — `/api/v1/product-lines` CRUD.
 *
 * Tags: `ProductLines` (list cache) and `ProductLine(id)` (detail cache).
 * Mutations invalidate the list and the affected detail so screens refresh
 * without manual refetch code. The PATCH body carries threshold updates,
 * recycling toggles, and `rotateKey` key rotation.
 */
import { createApi } from "@reduxjs/toolkit/query/react";

import type {
  CreateProductLineRequest,
  ProductLineDetail,
  ProductLineDto,
  ULID,
  UpdateProductLineRequest,
} from "@/lib/core/types";
import { baseQuery } from "./base";

const productLineTag = (id: ULID) => ({ type: "ProductLine" as const, id });

export const productLinesApi = createApi({
  reducerPath: "productLinesApi",
  baseQuery,
  tagTypes: ["ProductLines", "ProductLine"],
  endpoints: (builder) => ({
    getProductLines: builder.query<ProductLineDetail[], void>({
      query: () => "/product-lines",
      providesTags: (result) =>
        result
          ? [
              ...result.map((line) => productLineTag(line.id)),
              { type: "ProductLines" as const },
            ]
          : [{ type: "ProductLines" as const }],
    }),
    getProductLine: builder.query<ProductLineDetail, ULID>({
      query: (id) => `/product-lines/${id}`,
      providesTags: (_result, _error, id) => [productLineTag(id)],
    }),
    createProductLine: builder.mutation<
      ProductLineDto,
      CreateProductLineRequest
    >({
      query: (body) => ({ url: "/product-lines", method: "POST", body }),
      invalidatesTags: ["ProductLines"],
    }),
    updateProductLine: builder.mutation<
      ProductLineDto,
      { id: ULID } & UpdateProductLineRequest
    >({
      query: ({ id, ...body }) => ({
        url: `/product-lines/${id}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_result, _error, { id }) => [
        "ProductLines",
        productLineTag(id),
      ],
    }),
    softDeleteProductLine: builder.mutation<void, ULID>({
      query: (id) => ({ url: `/product-lines/${id}`, method: "DELETE" }),
      invalidatesTags: (_result, _error, id) => [
        "ProductLines",
        productLineTag(id),
      ],
    }),
  }),
});

export const {
  useGetProductLinesQuery,
  useGetProductLineQuery,
  useCreateProductLineMutation,
  useUpdateProductLineMutation,
  useSoftDeleteProductLineMutation,
} = productLinesApi;
