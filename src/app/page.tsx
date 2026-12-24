"use client";

import {
  ChartLine,
  Check,
  Code,
  Recycle,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

const PRODUCTS = [
  {
    name: "Mizar Amazing Rice",
    image: "/images/mizar/amazing-rice.webp",
    blurb: "Premium Nigerian long-grain rice, cleaned and milled for clean grains and satisfying meals.",
    unit: "5 kg packs",
  },
  {
    name: "Mizar Amazing Soya Oil",
    image: "/images/mizar/amazing-soy-oil.png",
    blurb: "Refined soybean cooking oil for everyday frying, cooking, and baking.",
    unit: "Household & food-service bottles",
  },
  {
    name: "Mizar Amazing Palm Oil",
    image: "/images/mizar/amazing-palm-oil.png",
    blurb: "Natural Nigerian red palm oil from locally sourced palm fruit.",
    unit: "Preserved colour & flavour",
  },
  {
    name: "Habanero Pepper Spice",
    image: "/images/mizar/habanero-pepper-spice.webp",
    blurb: "Finely milled West African pepper for consistent heat in every pack.",
    unit: "Spice range",
  },
  {
    name: "Ginger Powder Spice",
    image: "/images/mizar/ginger-powder-spice.webp",
    blurb: "Natural aromatic ginger, carefully dried and ground.",
    unit: "Spice range",
  },
  {
    name: "Garlic Powder Spice",
    image: "/images/mizar/garlic-powder-spice.webp",
    blurb: "Organically milled garlic with the savoury flavour of fresh garlic.",
    unit: "Spice range",
  },
];

const STEPS = [
  {
    title: "Scan the code on the pack",
    text: "Point your phone camera at the VeriQPro QR code. No app install — it opens right in the browser.",
  },
  {
    title: "Get an instant verdict",
    text: "Product name, batch number, manufacturing and expiry dates — or a clear counterfeit warning if the code fails.",
  },
  {
    title: "Earn points with every genuine pack",
    text: "Verified scans add points toward Bronze, Silver, Gold, and Platinum tiers, plus bonuses at recycling centres.",
  },
];

const BRAND_FEATURES = [
  {
    icon: ChartLine,
    title: "See every scan, live",
    text: "Generation volumes, verified scans, per-product breakdowns, and where your products are being scanned.",
  },
  {
    icon: ShieldAlert,
    title: "Counterfeit alerts in near real time",
    text: "When one code is scanned too often in 24 hours, VeriQPro raises an alert you can set per product line.",
  },
  {
    icon: Code,
    title: "Generate at scale, integrate anywhere",
    text: "Single or bulk codes (up to 1,000 per request) plus a versioned API with keys for your ERP and inventory systems.",
  },
];

const SHOPPER_FEATURES = [
  {
    icon: ShieldCheck,
    title: "Know it's genuine in seconds",
    text: "Cryptographically signed codes mean a fake pack can't be dressed up with a copied label.",
  },
  {
    icon: Trophy,
    title: "Points for doing the right thing",
    text: "Every verified scan earns points toward milestone tiers — and a spot on the leaderboard.",
  },
  {
    icon: Recycle,
    title: "Recycle & Earn",
    text: "Scan at a verified recycling centre to earn a bonus on top of your verification points.",
  },
];

const FAQS = [
  {
    q: "Do shoppers need to install an app?",
    a: "No. Scanning the QR code opens the verification page in any mobile browser. Shoppers can optionally create a free account to earn points and climb tiers.",
  },
  {
    q: "How fast is verification?",
    a: "The signed code is verified on our servers as soon as the page loads — typically a second or two on a normal mobile connection. Product details appear immediately after; a failed signature shows a counterfeit warning instead.",
  },
  {
    q: "What happens if a code doesn't verify?",
    a: "The shopper sees a clear counterfeit warning, the attempt is recorded, and if the same code keeps being scanned it triggers a counterfeit alert on the brand dashboard.",
  },
  {
    q: "How do recycling points work?",
    a: "When a product line has recycling enabled, shoppers can check in at a verified recycling centre. Scans within 500 metres of a registered centre earn the standard verification points plus a recycling bonus.",
  },
];

export default function Home() {
  const router = useRouter();

  // Scroll-reveal: elements tagged `data-reveal` settle in once observed.
  useEffect(() => {
    const elements = document.querySelectorAll<HTMLElement>("[data-reveal]");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <main className="flex min-h-[100dvh] flex-col bg-white text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <span className="text-xl font-bold tracking-tight text-brand-deep">
            Veri<span className="text-brand">Q</span>Pro
          </span>
          <nav className="hidden items-center gap-7 text-sm font-medium text-muted-foreground md:flex">
            <a href="#how" className="transition-colors hover:text-foreground">
              How it works
            </a>
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#products" className="transition-colors hover:text-foreground">
              Protected products
            </a>
            <a href="#faq" className="transition-colors hover:text-foreground">
              FAQ
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => router.push("/login")}
              className="rounded-full px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => router.push("/scan")}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ScanLine className="h-4 w-4" />
              Scan a product
            </button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="px-5 py-14 sm:px-8 sm:py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
          <div>
            <span
              className="inline-block animate-slide-up rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground"
              style={{ animationDelay: "0ms" }}
            >
              Product authentication platform
            </span>
            <h1
              className="mt-5 animate-slide-up text-4xl font-bold leading-[1.08] tracking-tight text-brand-deep sm:text-5xl lg:text-6xl"
              style={{ animationDelay: "90ms" }}
            >
              Prove every product is genuine.
            </h1>
            <p
              className="mt-5 max-w-xl animate-slide-up text-lg leading-relaxed text-muted-foreground"
              style={{ animationDelay: "180ms" }}
            >
              VeriQPro gives manufacturers secure, unique QR codes for every
              pack. Shoppers verify authenticity in seconds — and brands see
              every scan, alert, and trend in real time.
            </p>
            <div
              className="mt-8 flex animate-slide-up flex-col gap-3 sm:flex-row sm:items-center"
              style={{ animationDelay: "270ms" }}
            >
              <Button
                variant="brand"
                size="lg"
                className="h-14 w-full rounded-full px-8 text-base font-semibold shadow-sm sm:w-auto"
                onClick={() => router.push("/scan")}
              >
                <ScanLine />
                Scan a product
              </Button>
              <Button
                variant="outline"
                size="lg"
                className="h-14 w-full rounded-full px-8 text-base font-semibold sm:w-auto"
                onClick={() => router.push("/register")}
              >
                For manufacturers
              </Button>
            </div>
            <ul
              className="mt-6 flex animate-slide-up flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground"
              style={{ animationDelay: "360ms" }}
            >
              {["No app install", "Works in any mobile browser", "Results in seconds"].map(
                (point) => (
                  <li key={point} className="flex items-center gap-1.5">
                    <Check className="h-4 w-4 text-brand" />
                    {point}
                  </li>
                ),
              )}
            </ul>
          </div>

          {/* Product visual */}
          <div
            className="relative mx-auto w-full max-w-md animate-slide-up lg:max-w-none"
            style={{ animationDelay: "200ms" }}
          >
            <div className="rounded-3xl border border-border bg-white p-6 shadow-lg sm:p-8">
              <div className="flex h-64 items-center justify-center sm:h-72">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/mizar/amazing-rice.webp"
                  alt="Mizar Amazing Rice pack with VeriQPro code"
                  className="max-h-full w-auto max-w-full object-contain"
                />
              </div>
              <div className="mt-4 flex items-center gap-3 border-t border-border pt-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-base font-semibold text-brand-deep">
                    Verified genuine
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Mizar Amazing Rice · Batch B-2026-001
                  </p>
                </div>
                <span className="ml-auto rounded-full bg-brand px-3 py-1 text-sm font-semibold text-white">
                  +10 pts
                </span>
              </div>
            </div>
            <div className="absolute -bottom-6 -left-2 flex animate-float items-center gap-3 rounded-2xl border border-border bg-white p-4 shadow-lg motion-reduce:animate-none sm:-left-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <Trophy className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-semibold">Silver tier reached</p>
                <p className="text-sm text-muted-foreground">500 points</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Proof strip */}
      <section className="border-y border-border bg-[#f7faf8] px-5 py-8 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-6" data-reveal>
          <p className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">
            Now protecting
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/mizar/fmcg-logo.png"
            alt="Mizar Amazing Foods"
            className="h-12 w-auto rounded-lg bg-brand-deep px-3 py-1.5"
          />
          <dl className="grid w-full max-w-3xl grid-cols-3 gap-4 text-center">
            {[
              { value: "6", label: "Product lines protected" },
              { value: "14", label: "African markets reached" },
              { value: "2013", label: "Founded in Lagos" },
            ].map((stat) => (
              <div key={stat.label}>
                <dt className="order-2 mt-1 block text-sm text-muted-foreground">
                  {stat.label}
                </dt>
                <dd className="text-2xl font-bold text-brand-deep sm:text-3xl">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Problem */}
      <section className="px-5 py-14 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="max-w-2xl text-2xl font-bold tracking-tight text-brand-deep sm:text-3xl">
            Counterfeits cost you twice — lost sales, and lost trust.
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
            A fake pack doesn&apos;t just steal a sale. It puts your name on a
            product you never made, and your customers can&apos;t tell the
            difference.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {[
              {
                title: "Copied labels pass at a glance",
                text: "Printed packaging is easy to imitate. A cryptographic signature on every unit is not.",
              },
              {
                title: "No visibility after the shelf",
                text: "Without scan data, counterfeit bursts stay invisible until customers complain.",
              },
              {
                title: "Batches can't be traced",
                text: "When something goes wrong, nobody can prove which distributor or batch is involved.",
              },
            ].map((pain, i) => (
              <div
                key={pain.title}
                data-reveal
                style={{ transitionDelay: `${i * 100}ms` }}
                className="rounded-2xl border border-border bg-white p-6"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-base font-semibold">{pain.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {pain.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="border-t border-border px-5 py-14 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-2xl font-bold tracking-tight text-brand-deep sm:text-3xl">
            How VeriQPro works
          </h2>
          <div className="mt-10 grid gap-8 sm:grid-cols-3 sm:gap-4">
            {STEPS.map((step, i) => (
              <div
                key={step.title}
                data-reveal
                style={{ transitionDelay: `${i * 120}ms` }}
                className="text-center sm:text-left"
              >
                <span className="text-5xl font-bold text-brand-bright">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {step.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features as outcomes */}
      <section id="features" className="border-t border-border bg-[#f7faf8] px-5 py-14 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-2xl font-bold tracking-tight text-brand-deep sm:text-3xl">
            Built for both sides of the pack
          </h2>
          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <div data-reveal className="rounded-3xl border border-border bg-white p-6 shadow-sm sm:p-8">
              <h3 className="text-lg font-bold text-brand-deep">For brands</h3>
              <ul className="mt-6 space-y-6">
                {BRAND_FEATURES.map((feature) => (
                  <li key={feature.title} className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <feature.icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-base font-semibold">{feature.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        {feature.text}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <Button
                variant="brand"
                className="mt-8 h-12 rounded-full px-7 text-base font-semibold"
                onClick={() => router.push("/register")}
              >
                Create your workspace
              </Button>
            </div>
            <div data-reveal style={{ transitionDelay: "120ms" }} className="rounded-3xl border border-border bg-white p-6 shadow-sm sm:p-8">
              <h3 className="text-lg font-bold text-brand-deep">For shoppers</h3>
              <ul className="mt-6 space-y-6">
                {SHOPPER_FEATURES.map((feature) => (
                  <li key={feature.title} className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <feature.icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-base font-semibold">{feature.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        {feature.text}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <Button
                variant="outline"
                className="mt-8 h-12 rounded-full px-7 text-base font-semibold"
                onClick={() => router.push("/consumer-register")}
              >
                Start earning points
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Protected products */}
      <section id="products" className="border-t border-border px-5 py-14 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-2xl font-bold tracking-tight text-brand-deep sm:text-3xl">
            Mizar Amazing Foods
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-center text-sm leading-relaxed text-muted-foreground">
            Quality products made for everyday life — every pack carries a
            VeriQPro code. If it doesn&apos;t verify, VeriQPro flags it as a
            counterfeit.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCTS.map((product, i) => (
              <article
                key={product.name}
                data-reveal
                style={{ transitionDelay: `${(i % 3) * 100}ms` }}
                className="overflow-hidden rounded-2xl border border-border bg-white shadow-sm transition-transform duration-300 hover:-translate-y-1 hover:shadow-md motion-reduce:transition-none"
              >
                <div className="flex h-56 items-center justify-center bg-white p-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={product.image}
                    alt={product.name}
                    className="max-h-full w-auto max-w-full object-contain"
                    loading="lazy"
                  />
                </div>
                <div className="border-t border-border p-5">
                  <h3 className="text-base font-semibold">{product.name}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {product.blurb}
                  </p>
                  <p className="mt-3 inline-block rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
                    {product.unit}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-border bg-[#f7faf8] px-5 py-14 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-center text-2xl font-bold tracking-tight text-brand-deep sm:text-3xl">
            Questions, answered
          </h2>
          <div className="mt-8 space-y-3">
            {FAQS.map((faq, i) => (
              <details
                key={faq.q}
                data-reveal
                style={{ transitionDelay: `${i * 80}ms` }}
                className="group rounded-2xl border border-border bg-white px-5 py-4 shadow-sm"
              >
                <summary className="cursor-pointer list-none text-base font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {faq.q}
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {faq.a}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="bg-brand-deep px-5 py-16 text-center text-white sm:px-8 sm:py-20">
        <h2
          data-reveal
          className="mx-auto max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl"
        >
          Your next pack could be protected today.
        </h2>
        <p
          data-reveal
          style={{ transitionDelay: "100ms" }}
          className="mx-auto mt-3 max-w-xl text-base leading-relaxed text-white/80"
        >
          Scan a code to verify a product, or set up your brand workspace —
          it takes a few minutes.
        </p>
        <div
          data-reveal
          style={{ transitionDelay: "200ms" }}
          className="mx-auto mt-8 flex w-full max-w-md flex-col gap-3 sm:flex-row sm:justify-center"
        >
          <Button
            variant="brand"
            size="lg"
            className="h-14 flex-1 rounded-full bg-brand-bright px-8 text-base font-semibold shadow-sm hover:bg-brand-bright/85"
            onClick={() => router.push("/scan")}
          >
            <ScanLine />
            Scan a product
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-14 flex-1 rounded-full border-white/40 bg-transparent px-8 text-base font-semibold text-white hover:bg-white/10 hover:text-white"
            onClick={() => router.push("/register")}
          >
            For manufacturers
          </Button>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-brand-deep px-5 py-8 text-white sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 border-t border-white/15 pt-6 text-center sm:flex-row sm:justify-between sm:text-left">
          <span className="text-lg font-bold tracking-tight">VeriQPro</span>
          <p className="text-sm text-white/75">
            © 2026 VeriQPro · Mizar Eridanus Consumer Limited ·{" "}
            <a
              href="mailto:info@mizareridanus.com"
              className="underline underline-offset-4 transition-colors hover:text-white"
            >
              info@mizareridanus.com
            </a>
          </p>
        </div>
      </footer>
    </main>
  );
}
