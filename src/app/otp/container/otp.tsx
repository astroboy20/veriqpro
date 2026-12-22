"use client";
import { ArrowLeft } from "lucide-react";
import React, { ChangeEvent, useState } from "react";
import { InputContainer } from "../../components/input-container";
import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";

const OTP = () => {
  const router = useRouter();
  const [code, setCode] = useState("");

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    // Keep the six-digit challenge numeric and length-capped.
    const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) return;
    // TODO: replace with real authApi.verifyOtp dispatch (task 6 wiring)
    router.push("/success");
  };

  return (
    <div>
      <div className="relative h-[400px] w-full bg-[url('/images/scan.svg')] bg-cover bg-no-repeat">
        <button
          type="button"
          aria-label="Go back to registration"
          onClick={() => router.push("/register")}
          className="absolute left-[5%] top-[12%] cursor-pointer rounded-full p-2 text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft />
        </button>
      </div>
      <div className="p-6">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-2 text-center">
            <h1 className="text-2xl font-semibold leading-tight">
              Welcome to Veriqpro
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Enter the 6-digit code we sent to your registered email address.
            </p>
          </div>
          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            <InputContainer
              label="Enter code"
              value={code}
              variant="text"
              name="otp"
              placeholder="123456"
              onChange={handleChange}
            />

            <div>
              <Button
                type="submit"
                variant="brand"
                disabled={code.length !== 6}
                className="h-[55px] w-full rounded-full text-lg font-medium"
              >
                Signup
              </Button>
            </div>
            <p className="text-center text-sm">
              Didn&apos;t receive a code?{" "}
              <button
                type="button"
                className="cursor-pointer font-semibold underline transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                // TODO: wire resend-otp mutation with cooldown (task 6)
                onClick={() => {}}
              >
                Resend
              </button>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
};

export { OTP };
