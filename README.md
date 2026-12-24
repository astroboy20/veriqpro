This is a [Next.js](https://nextjs.org/) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/basic-features/font-optimization) to automatically optimize and load Inter, a custom Google Font.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js/) - your feedback and contributions are welcome!

## Demo (Mizar Amazing Foods tenant)

VeriQPro is the platform; Mizar Amazing Foods is the demo manufacturer tenant
(rice, soya/palm oils, and the spice range). To populate a running instance
with the demo workspace — manufacturer account, the six Mizar product lines,
one scannable QR code per product, and a Lagos recycling centre:

```bash
npm run dev          # in one terminal (with .env configured + migrations applied)
npm run seed:demo    # in another terminal
```

It prints phone-scannable `/verify/...` URLs per product and the demo login
(`demo@mizareridanus.com`). Override with `APP_URL`, `DEMO_EMAIL`,
`DEMO_PASSWORD`, or `DEMO_BATCH` env vars. The script is safe to re-run:
existing product lines/centres are skipped and a fresh code is generated.

Demo flow: sign in as the manufacturer → Generate/View codes → scan a code as
a consumer (`/scan` or a phone camera) → points/tiers update → Recycle & Earn
near the Yaba centre → watch Analytics + counterfeit alerts in the dashboard.

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.
