"use client";
import React from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";

const Success = () => {
  const router = useRouter();
  return (
    <div className="flex h-[100dvh] flex-col">
      <div className="flex flex-1 flex-col items-center justify-center">
        <div className="flex flex-col gap-5 p-6 text-center">
          <div className="flex flex-col gap-2">
            <h1 className="text-center text-4xl font-semibold leading-tight">
              Welcome to Veriqpro
            </h1>
            <p className="text-lg font-normal leading-relaxed">
              Authenticate your product and ensure its authenticity with our
              advanced VQ code system.
            </p>
          </div>
          <div>
            <Button
              variant="brand"
              onClick={() => router.push("/dashboard")}
              className="h-[55px] w-full rounded-full text-lg font-medium"
            >
              Proceed
            </Button>
          </div>
        </div>
      </div>
      <div className="flex w-fit flex-col gap-1 rounded-lg border border-input p-3 text-sm">
        <p className="font-semibold">Powered by veriqpro</p>
        <p className="font-normal text-muted-foreground">
          Generating secure and unique product codes for your brand.
        </p>
      </div>
    </div>
  );
};

export { Success };
