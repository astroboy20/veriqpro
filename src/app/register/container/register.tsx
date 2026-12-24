"use client";
import { ArrowLeft, ArrowUp } from "lucide-react";
import React, { ChangeEvent, useMemo, useState } from "react";
import { InputContainer } from "../../components/input-container";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Spinner } from "@/components/ui/spinner";
import { useRegisterMutation, useUpdateProfileMutation } from "@/store/api/auth";
import { useUploadProductImageMutation } from "@/store/api/product-lines";
import { useRouter } from "next/navigation";

const COUNTRIES = [
  "Nigeria",
  "United Kingdom",
  "United States",
  "Kenya",
  "Ghana",
  "South Africa",
];

const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-1000", "Above 1000"];

/** Selectable years from the current year back to 1900 (most recent first). */
function yearOptions(): string[] {
  const current = new Date().getFullYear();
  return Array.from({ length: current - 1899 }, (_, i) =>
    String(current - i),
  );
}

/** Client-side mirror of the server password policy (Requirement 1.7). */
function passwordIssues(pw: string): string[] {
  const issues: string[] = [];
  if (pw.length < 8) issues.push("at least 8 characters");
  if (!/[A-Z]/.test(pw)) issues.push("an uppercase letter");
  if (!/[a-z]/.test(pw)) issues.push("a lowercase letter");
  if (!/\d/.test(pw)) issues.push("a digit");
  if (!/[^A-Za-z0-9]/.test(pw)) issues.push("a special character");
  return issues;
}

const Register = () => {
  const router = useRouter();
  const [register, { isLoading: isRegistering, error: registerError }] =
    useRegisterMutation();
  const [uploadProductImage, { isLoading: isUploadingLogo }] =
    useUploadProductImageMutation();
  const [updateProfile, { isLoading: isUpdatingProfile }] =
    useUpdateProfileMutation();
  // Registration, logo upload, and profile save run back-to-back after
  // submit — keep the button in its busy state across the whole sequence.
  const isBusy = isRegistering || isUploadingLogo || isUpdatingProfile;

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

  const [logoName, setLogoName] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [step, setStep] = useState<1 | 2>(1);

  const passwordProblems = useMemo(
    () => passwordIssues(form.password),
    [form.password],
  );

  /** Fields required before advancing from step 1 to step 2. */
  const stepOneComplete =
    form.holderName.trim() !== "" &&
    form.holderEmail.trim() !== "" &&
    form.password.length > 0 &&
    passwordProblems.length === 0;

  const stepTwoComplete =
    form.companyName.trim() !== "" &&
    form.companyEmail.trim() !== "" &&
    form.address.trim() !== "" &&
    form.city.trim() !== "" &&
    form.country !== "" &&
    form.industryType.trim() !== "" &&
    form.companySize !== "" &&
    form.yearEstablished !== "";

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  /** Selects report their value directly (no DOM event object). */
  const handleSelect = (name: string, value: string) => {
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleLogo = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setLogoName(file ? file.name : null);
    setLogoFile(file ?? null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stepTwoComplete) return;
    try {
      await register({
        holderName: form.holderName.trim(),
        holderEmail: form.holderEmail.trim(),
        password: form.password,
        companyName: form.companyName.trim(),
        companyEmail: form.companyEmail.trim(),
        address: form.address.trim(),
        city: form.city.trim(),
        country: form.country,
        industryType: form.industryType.trim(),
        companySize: form.companySize,
        yearEstablished: Number(form.yearEstablished),
        website: form.website.trim() || null,
        description: form.description.trim() || null,
        logoUrl: null,
      }).unwrap();
      // The logo upload endpoint needs an authenticated session, which the
      // register response has just established: upload now, then persist the
      // storage path on the manufacturer profile. A logo failure must not
      // block entry — the account exists either way.
      if (logoFile) {
        try {
          const uploaded = await uploadProductImage({
            file: logoFile,
            target: "logo",
          }).unwrap();
          await updateProfile({ logoUrl: uploaded.storagePath }).unwrap();
        } catch {
          // Logo stays unset; the manufacturer can re-upload later.
        }
      }
      // Registration activates the account and establishes the session in
      // one step — go straight to the dashboard.
      router.push("/dashboard");
    } catch {
      // failure surfaced via registerError below
    }
  };

  return (
    <div>
      <div className="relative h-[220px] w-full bg-[url('/images/scan.svg')] bg-cover bg-no-repeat">
        <button
          type="button"
          aria-label="Go back"
          onClick={() => {
            if (step === 2) setStep(1);
            else router.push("/");
          }}
          className="absolute left-[5%] top-[12%] cursor-pointer rounded-full bg-background/80 p-2 text-foreground backdrop-blur transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft />
        </button>
      </div>
      <div className="p-6">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-2 text-center">
            <h1 className="text-2xl font-semibold leading-tight">
              {step === 1
                ? "Create your account"
                : "Tell us about your company"}
            </h1>
            <p className="text-sm text-muted-foreground">
              Step {step} of 2 —{" "}
              {step === 1
                ? "account holder details"
                : "company profile and branding"}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            {registerError && <ErrorBanner error={registerError} />}
            {step === 1 && (
              <div className="flex flex-col gap-6">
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
                <div className="flex flex-col gap-2">
                  <InputContainer
                    label="Password"
                    value={form.password}
                    variant="password"
                    name="password"
                    placeholder="****************"
                    onChange={handleChange}
                  />
                  <div aria-live="polite" className="text-sm">
                    {form.password.length === 0 ? (
                      <p className="text-muted-foreground">
                        At least 8 characters with uppercase, lowercase, a digit
                        and a special character.
                      </p>
                    ) : passwordProblems.length > 0 ? (
                      <p className="text-destructive" role="alert">
                        Password needs {passwordProblems.join(", ")}.
                      </p>
                    ) : (
                      <p className="text-emerald-600">
                        Password meets all requirements.
                      </p>
                    )}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="brand"
                  disabled={!stepOneComplete}
                  className="h-[55px] w-full rounded-full text-lg font-medium"
                  onClick={() => setStep(2)}
                >
                  Continue
                </Button>
              </div>
            )}

            {step === 2 && (
              <div className="flex flex-col gap-6">
                <InputContainer
                  label="Company's name"
                  variant="text"
                  value={form.companyName}
                  name="companyName"
                  placeholder="Mizar Amazing Foods"
                  onChange={handleChange}
                />
                <InputContainer
                  label="Company's email address"
                  variant="email"
                  value={form.companyEmail}
                  name="companyEmail"
                  placeholder="info@mizareridanus.com"
                  onChange={handleChange}
                />
                <InputContainer
                  label="Address"
                  variant="text"
                  value={form.address}
                  name="address"
                  placeholder="5 Ajayi Street, Yaba"
                  onChange={handleChange}
                />
                <InputContainer
                  label="City"
                  variant="text"
                  value={form.city}
                  name="city"
                  placeholder="Lagos"
                  onChange={handleChange}
                />
                <InputContainer
                  label="Country"
                  variant="select"
                  value={form.country}
                  name="country"
                  placeholder="Select country"
                  options={COUNTRIES}
                  onSelect={(value) => handleSelect("country", value)}
                />
                <InputContainer
                  label="Industry Type"
                  variant="text"
                  value={form.industryType}
                  name="industryType"
                  placeholder="Food & beverage manufacturing"
                  onChange={handleChange}
                />
                <InputContainer
                  label="Company size"
                  variant="select"
                  value={form.companySize}
                  name="companySize"
                  placeholder="Select company size"
                  options={COMPANY_SIZES}
                  onSelect={(value) => handleSelect("companySize", value)}
                />
                <InputContainer
                  label="Year established"
                  variant="select"
                  value={form.yearEstablished}
                  name="yearEstablished"
                  placeholder="Select year"
                  options={yearOptions()}
                  onSelect={(value) => handleSelect("yearEstablished", value)}
                />
                <InputContainer
                  label="Website"
                  variant="text"
                  value={form.website}
                  name="website"
                  placeholder="mizareridanusfoodandbeverages.com"
                  onChange={handleChange}
                />
                <InputContainer
                  label="Company description"
                  variant="text-area"
                  value={form.description}
                  name="description"
                  placeholder="Mizar Amazing Foods produces rice, oils and spices for households across Nigeria and Africa..."
                  onChange={handleChange}
                />
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium">Company logo</span>
                  <label
                    htmlFor="upload"
                    className="flex w-fit cursor-pointer items-center gap-3 rounded-lg border border-input p-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <input
                      type="file"
                      id="upload"
                      className="hidden"
                      accept="image/*"
                      onChange={handleLogo}
                    />
                    <ArrowUp /> {logoName ?? "Upload logo"}
                  </label>
                  <p className="text-sm text-muted-foreground">
                    By confirming registration, you agree to our terms and
                    conditions.
                  </p>
                </div>
                <div>
                  <Button
                    type="submit"
                    variant="brand"
                    disabled={!stepTwoComplete || isBusy}
                    className="h-[55px] w-full rounded-full text-lg font-medium"
                  >
                    {isBusy ? (
                      <span className="flex items-center justify-center gap-2">
                        <Spinner size="sm" label="Creating account" />
                        Creating account…
                      </span>
                    ) : (
                      "Confirm Registration"
                    )}
                  </Button>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};

export { Register };
