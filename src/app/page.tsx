"use client";
import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();
  return (
    <main className="flex min-h-[100dvh] flex-col">
      <div className="flex flex-1 flex-col">
        <div className="h-[45vh] bg-[url('/images/scan.svg')] bg-cover bg-no-repeat" />
        <div className="flex flex-1 flex-col items-center justify-between gap-10 px-6 pb-10 pt-8 text-center">
          <div className="flex flex-col gap-4">
            <span className="mx-auto w-fit rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
              Product authentication
            </span>
            <h1 className="text-3xl font-semibold leading-tight">
              Welcome to Veriqpro
            </h1>
            <p className="text-lg leading-relaxed text-muted-foreground">
              Take a few minutes to complete the account authentication
              process and start protecting your brand.
            </p>
          </div>

          <div className="flex w-full max-w-md flex-col gap-3">
            <Button
              variant="brand"
              size="lg"
              className="h-[55px] w-full rounded-full text-lg font-medium"
              onClick={() => router.push("/register")}
            >
              Proceed
            </Button>
            <p className="text-base">
              Already have an account?{" "}
              <button
                type="button"
                className="cursor-pointer font-semibold text-primary underline transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => router.push("/login")}
              >
                Sign in
              </button>
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
