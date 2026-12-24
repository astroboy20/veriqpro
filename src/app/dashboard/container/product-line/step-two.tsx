"use client";

import React, { ChangeEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useCreateProductLineMutation,
  useUploadProductImageMutation,
} from "@/store/api/product-lines";
import type { ProductLineImageUploadResponse } from "@/lib/core/types";

/**
 * Product-line creation form (Task 7.2; Requirements 2.1, 2.4).
 *
 * Requires name, unit size, and a product image: the image first goes through
 * the authenticated multipart upload mutation (which validates type/size
 * server-side and writes to the private `product-images` bucket), and the
 * returned persistable storage value is then dispatched with the
 * `createProductLine` mutation. Duplicate names surface as the
 * `PRODUCT_LINE_DUPLICATE_NAME` banner.
 */
const StepTwo = () => {
  const [productLine, setProductLine] = useState("");
  const [productType, setProductType] = useState("");
  const [uploadPath, setUploadPath] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [failure, setFailure] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [created, setCreated] = useState(false);

  const [uploadProductImage, { isLoading: isUploading }] =
    useUploadProductImageMutation();
  const [createProductLine, { isLoading: isCreating }] =
    useCreateProductLineMutation();

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    setPreviewUrl(selected ? URL.createObjectURL(selected) : null);
    setFailure(null);
  };

  /** Upload first so the create request can persist the storage-backed value. */
  const uploadImage = async (): Promise<ProductLineImageUploadResponse | null> => {
    if (!file) return null;
    try {
      const uploaded = await uploadProductImage({
        file,
        target: "image",
      }).unwrap();
      setUploadPath(uploaded.storagePath);
      return uploaded;
    } catch (uploadFailure) {
      // RTK errors arrive flat ({code, message}) after baseQuery normalization.
      const typed = uploadFailure as {
        code?: string;
        message?: string;
        data?: { code?: string; message?: string };
      };
      setFailure({
        code: typed.code ?? typed.data?.code ?? "UPLOAD_REJECTED",
        message: typed.message ?? typed.data?.message ?? "That file could not be uploaded.",
      });
      return null;
    }
  };

  const handleSave = async () => {
    setFailure(null);
    if (!productLine.trim() || !productType.trim() || !file) {
      setFailure({
        code: "VALIDATION_ERROR",
        message: "Product name, unit size, and an image are all required.",
      });
      return;
    }
    const uploaded = await uploadImage();
    if (!uploaded) return;
    try {
      await createProductLine({
        name: productLine.trim(),
        unitSize: productType.trim(),
        imageUrl: uploaded.storagePath,
      }).unwrap();
      setCreated(true);
      setProductLine("");
      setProductType("");
      setFile(null);
      setPreviewUrl(null);
      setUploadPath("");
    } catch (createFailure) {
      const typed = createFailure as {
        code?: string;
        message?: string;
        data?: { code?: string; message?: string };
      };
      setFailure({
        code: typed.code ?? typed.data?.code ?? "UNKNOWN_ERROR",
        message: typed.message ?? typed.data?.message ?? "The product line could not be created.",
      });
    }
  };

  return (
    <section className="flex flex-col gap-6">
      {failure && <ErrorBanner error={failure} />}

      <div className="flex h-64 w-full max-w-[420px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-white/70 p-4 text-center shadow-md backdrop-blur dark:bg-slate-900/70">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Selected product"
            className="h-full w-full rounded-xl object-contain"
          />
        ) : (
          <>
            <label htmlFor="upload-image" className="text-sm">
              Add or browse product image
            </label>
            <input
              type="file"
              hidden
              id="upload-image"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={handleFileChange}
            />
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() =>
                document.getElementById("upload-image")?.click()
              }
            >
              Browse image
            </Button>
            <p className="text-xs text-muted-foreground">
              PNG, JPEG, WebP, or SVG up to 5 MB.
            </p>
          </>
        )}
      </div>

      <div className="flex flex-col gap-8">
        <div>
          <label htmlFor="product-line-name" className="text-sm font-medium">
            Product Line
          </label>
          <Input
            id="product-line-name"
            value={productLine}
            onChange={(event) => setProductLine(event.target.value)}
            placeholder="e.g. Mizar Amazing Rice"
            className="mt-2 rounded-lg border border-input"
          />
        </div>
        <div>
          <label htmlFor="product-type" className="text-sm font-medium">
            Unit Size
          </label>
          <Input
            id="product-type"
            value={productType}
            onChange={(event) => setProductType(event.target.value)}
            placeholder="e.g. 5 kg"
            className="mt-2 rounded-lg border border-input"
          />
        </div>
        <div>
          <label htmlFor="product-image-path" className="text-sm font-medium">
            Stored image
          </label>
          <Input
            id="product-image-path"
            value={uploadPath}
            readOnly
            placeholder="Uploaded automatically with the product image"
            className="mt-2 rounded-lg border border-input bg-muted/40 text-xs"
          />
        </div>
        <div className="w-full">
          <Dialog open={created} onOpenChange={setCreated}>
              <Button
                onClick={handleSave}
                disabled={isUploading || isCreating}
                className="h-12 w-full rounded-full text-base"
              >
                {isUploading || isCreating ? (
                  <>
                    <Spinner size="sm" /> Saving…
                  </>
                ) : (
                  "Add"
                )}
              </Button>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Product line added</DialogTitle>
                <DialogDescription>
                  The product has been successfully added to your product line.
                </DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </section>
  );
};

export { StepTwo };
