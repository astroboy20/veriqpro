"use client";

import { ArrowLeft, Menu } from "lucide-react";
import React, { useState } from "react";
import { StepOne } from "./step-one";
import { StepTwo } from "./step-two";
import { ProductLineDetail } from "./product-line-detail";
import { useRouter } from "next/navigation";
import type { ULID } from "@/lib/core/types";

const ProductLine = () => {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [detailId, setDetailId] = useState<ULID | null>(null);

  const handleNext = () => {
    setStep((prevStep) => prevStep + 1);
  };

  const handlePrev = () => {
    if (step === 1) {
      router.push("/dashboard");
      return;
    }
    if (step === 3) {
      setDetailId(null);
      setStep(1);
      return;
    }
    setStep((prevStep) => prevStep - 1);
  };

  /** Product detail view (name, unit size, image, exact code count; Req 2.5). */
  const openDetail = (id: ULID) => {
    setDetailId(id);
    setStep(3);
  };

  const closeDetail = () => {
    setDetailId(null);
    setStep(1);
  };

  return (
    <main className="px-4 py-5 sm:px-6 lg:py-8">
      <header className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Go back"
          onClick={handlePrev}
          className="rounded-full p-2 text-foreground transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-xl font-semibold sm:text-2xl">Product Line</h1>
        <Menu className="h-5 w-5 text-foreground" />
      </header>

      <section className="mt-6 flex flex-col gap-6 lg:mt-10">
        {step === 1 && <StepOne handleNext={handleNext} onOpenDetail={openDetail} />}
        {step === 2 && <StepTwo />}
        {step === 3 && detailId && (
          <ProductLineDetail id={detailId} onClose={closeDetail} />
        )}
      </section>
    </main>
  );
};

export { ProductLine };
