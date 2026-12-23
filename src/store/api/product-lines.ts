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
  ProductLineImageUploadResponse,
  ULID,
  UpdateProductLineRequest,
} from "@/lib/core/types";
import { baseQuery } from "./base";

const productLineTag = (id: ULID) => ({ type: "ProductLine" as const, id });

/** Multipart image upload carried through RTK Query's FormData body support. */
export interface UploadProductImageArg {
  file: File;
  /** `image` targets `product_lines.image_url`; `logo` targets `manufacturers.logo_url`. */
  target?: "image" | "logo";
}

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
    /**
     * Authenticated multipart upload to `/api/v1/uploads/product-image`.
     * Returns the persistable storage value plus a short-lived signed URL the
     * caller can preview while composing the create/update request.
     */
    uploadProductImage: builder.mutation<
      ProductLineImageUploadResponse,
      UploadProductImageArg
    >({
      query: ({ file, target = "image" }) => {
        const body = new FormData();
        body.append("file", file);
        body.append("target", target);
        return {
          url: "/uploads/product-image",
          method: "POST",
          body,
          // Let the browser set the multipart boundary; force of the JSON
          // content type would break the upload route's parsing.
          headers: { Accept: "application/json" },
        };
      },
    }),
  }),
});

export const {
  useGetProductLinesQuery,
  useGetProductLineQuery,
  useCreateProductLineMutation,
  useUpdateProductLineMutation,
  useSoftDeleteProductLineMutation,
  useUploadProductImageMutation,
} = productLinesApi;
