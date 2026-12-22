"use client";
import { ArrowLeft, ArrowUp } from "lucide-react";
import React, { ChangeEvent, useState } from "react";
import { InputContainer } from "../../components/input-container";
import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";

const Register = () => {
  const router = useRouter();

  const [form, setForm] = useState({
    holderName: "",
    holderEmail: "",
    password: "",
    companyName: "",
    companyEmail: "",
    address: "",
    city: "",
    country: "",
    industryType: "",
    companySize: "",
    yearEstablished: "",
    website: "",
    description: "",
  });

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // TODO: replace with real API call
    router.push("/otp");
  };

  return (
    <div>
      <div className="w-full h-[400px] bg-[url('/images/scan.svg')] bg-cover bg-no-repeat relative">
        <div
          className="absolute top-[12%] left-[5%] cursor-pointer"
          onClick={() => router.push("/")}
        >
          <ArrowLeft />
        </div>
      </div>
      <div className="p-6">
        <div className="flex flex-col gap-8">
          <h1 className="text-[24px] font-[600] text-center">
            Welcome to Veriqpro
          </h1>
          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            <InputContainer
              label="Holder's name"
              value={form.holderName}
              variant="text"
              name="holderName"
              placeholder="Patricia Wilson"
              onChange={handleChange}
            />
            <InputContainer
              label="Holder's email address"
              value={form.holderEmail}
              variant="email"
              name="holderEmail"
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
            <InputContainer
              label="Company's name"
              value={form.companyName}
              variant="text"
              name="companyName"
              placeholder="Diageo"
              onChange={handleChange}
            />
            <InputContainer
              label="Company's email address"
              value={form.companyEmail}
              variant="email"
              name="companyEmail"
              placeholder="Diageobrands@yahoo.com"
              onChange={handleChange}
            />
            <InputContainer
              label="Address"
              value={form.address}
              variant="text"
              name="address"
              placeholder="Southampton road"
              onChange={handleChange}
            />
            <InputContainer
              label="City"
              value={form.city}
              variant="text"
              name="city"
              placeholder="Lagos"
              onChange={handleChange}
            />
            <InputContainer
              label="Country"
              value={form.country}
              variant="select"
              name="country"
              placeholder="Country"
            />
            <InputContainer
              label="Industry Type"
              value={form.industryType}
              variant="text"
              name="industryType"
              placeholder="Alcohol beverage company"
              onChange={handleChange}
            />
            <InputContainer
              label="Company size"
              value={form.companySize}
              variant="select"
              name="companySize"
              placeholder="Above 3000"
            />
            <InputContainer
              label="Year established"
              value={form.yearEstablished}
              variant="select"
              name="yearEstablished"
              placeholder="2000"
            />
            <InputContainer
              label="Website"
              value={form.website}
              variant="text"
              name="website"
              placeholder="diageo.com"
              onChange={handleChange}
            />
            <InputContainer
              label="Company description"
              value={form.description}
              variant="text-area"
              name="description"
              placeholder="Diageo plc is a British multinational alcoholic beverage company..."
            />
            <div className="flex flex-col gap-2">
              <span className="text-[14px] font-[500]">Company logo</span>
              <label
                htmlFor="upload"
                className="flex items-center gap-3 rounded-[4px] w-fit p-3 border border-[#00000033] text-[14px] font-[500] cursor-pointer"
              >
                <input type="file" id="upload" className="hidden" accept="image/*" />
                <ArrowUp /> Upload logo
              </label>
              <p className="text-[12px] font-[400]">
                By confirming registration, you agree to our terms and
                conditions.
              </p>
            </div>
            <div>
              <Button
                type="submit"
                className="w-full rounded-full h-[55px] bg-[#0A2629] text-white hover:bg-[#0A2629] text-[18px] font-[400]"
              >
                Confirm Registration
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export { Register };
