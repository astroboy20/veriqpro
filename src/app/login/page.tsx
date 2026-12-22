"use client";
import { Button } from "@/components/ui/button";
import { InputContainer } from "../components/input-container";
import { useRouter } from "next/navigation";
import { useState, ChangeEvent } from "react";

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "" });

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // TODO: replace with real authApi.login dispatch (task 6 wiring)
    router.push("/dashboard");
  };

  return (
    <div>
      <div className="h-[300px] w-full bg-[url('/images/scan.svg')] bg-cover bg-no-repeat" />
      <div className="p-6">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-2 text-center">
            <h1 className="text-2xl font-semibold leading-tight">
              Welcome back
            </h1>
            <p className="text-sm font-normal text-muted-foreground">
              Sign in to your Veriqpro account
            </p>
          </div>
          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            <InputContainer
              label="Email address"
              value={form.email}
              variant="email"
              name="email"
              placeholder="Patriciawilson28@gmail.com"
              onChange={handleChange}
            />
            <InputContainer
              label="Password"
              value={form.password}
              variant="password"
              name="password"
              placeholder="****************"
              onChange={handleChange}
            />
            <Button
              type="submit"
              variant="brand"
              className="h-[55px] w-full rounded-full text-lg font-medium"
            >
              Sign In
            </Button>
            <p className="text-center text-base">
              Don&apos;t have an account?{" "}
              <button
                type="button"
                className="cursor-pointer font-semibold underline transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => router.push("/register")}
              >
                Register
              </button>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
