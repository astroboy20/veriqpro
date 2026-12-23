"use client";

import { ArrowLeft, Menu } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useState } from "react";

import type { ProductLineDetail } from "@/lib/core/types";

import { StepOne } from "./step-one";
import { StepTwo } from "./step-two";

const ViewCode = () => {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [selectedProductLine, setSelectedProductLine] =
    useState<ProductLineDetail | null>(null);

  const handleSelect = (line: ProductLineDetail) => {
    setSelectedProductLine(line);
    setStep(2);
  };

  const handlePrev = () => {
    if (step === 1) {
      router.push("/dashboard");
    } else {
      setStep(1);
    }
  };

  return (
    <main className="px-4 py-5 sm:px-6">
      <header className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Go back"
          onClick={handlePrev}
          className="rounded-full p-2 text-foreground transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-xl font-semibold sm:text-2xl">
          View Generated Code
        </h1>
        <Menu className="h-5 w-5 text-foreground" />
      </header>

      <section className="mt-6 flex flex-col gap-4 lg:mt-10">
        {step === 1 && <StepOne handleNext={handleSelect} />}
        {step === 2 && selectedProductLine && (
          <StepTwo
            productLine={selectedProductLine}
            onBack={() => setStep(1)}
          />
        )}
      </section>
    </main>
  );
};

export { ViewCode };
