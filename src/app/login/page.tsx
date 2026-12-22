"use client";
import { Button } from "@/components/ui/button";
import { InputContainer } from "../components/input-container";
import { useRouter } from "next/navigation";
import { useState, ChangeEvent } from "react";
import Image from "next/image";

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "" });

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // TODO: replace with real auth call
    router.push("/dashboard");
  };

  return (
    <div>
      <div className="w-full h-[300px] bg-[url('/images/scan.svg')] bg-cover bg-no-repeat" />
      <div className="p-6">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-2 text-center">
            <h1 className="text-[24px] font-[600]">Welcome back</h1>
            <p className="text-[14px] font-[400] text-[#00000066]">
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
              className="w-full rounded-full h-[55px] bg-[#0A2629] text-white hover:bg-[#0A2629] text-[18px] font-[400]"
            >
              Sign In
            </Button>
            <p className="text-center text-[14px] font-[400]">
              Don&apos;t have an account?{" "}
              <span
                className="underline font-[600] cursor-pointer"
                onClick={() => router.push("/register")}
              >
                Register
              </span>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}