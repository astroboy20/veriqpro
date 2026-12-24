#!/usr/bin/env node
/**
 * Demo seed script — populates a running VeriQPro instance with the
 * Mizar Amazing Foods demo tenant so the sales demo flows end-to-end:
 *
 *   1. Registers (or logs into) the demo manufacturer account.
 *   2. Creates the six Mizar Amazing Foods product lines (skips existing).
 *   3. Generates one QR code per product and prints scan-ready verify URLs.
 *   4. Registers a Lagos recycling centre for the Recycle & Earn demo.
 *
 * Usage:
 *   npm run seed:demo
 *   APP_URL=https://your-deployed-domain.example npm run seed:demo
 *
 * Env overrides: APP_URL (default http://localhost:3000),
 * DEMO_EMAIL, DEMO_PASSWORD, DEMO_BATCH.
 *
 * Requires the app + Supabase migrations to be up first. Safe to re-run:
 * existing product lines/centres are skipped; each run generates one fresh
 * code per product (so the printed verify links always work).
 */

const APP_URL = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const EMAIL = process.env.DEMO_EMAIL ?? "demo@mizareridanus.com";
const PASSWORD = process.env.DEMO_PASSWORD ?? "Demo!Mizar2026";
const BATCH = process.env.DEMO_BATCH ?? "DEMO-2026-001";

const PRODUCTS = [
  { name: "Mizar Amazing Rice", unitSize: "5 kg pack", imageUrl: "/images/mizar/amazing-rice.webp" },
  { name: "Mizar Amazing Soya Oil", unitSize: "Cooking oil bottle", imageUrl: "/images/mizar/amazing-soy-oil.png" },
  { name: "Mizar Amazing Palm Oil", unitSize: "Cooking oil bottle", imageUrl: "/images/mizar/amazing-palm-oil.png" },
  { name: "Habanero Pepper Spice", unitSize: "Spice sachet", imageUrl: "/images/mizar/habanero-pepper-spice.webp" },
  { name: "Ginger Powder Spice", unitSize: "Spice sachet", imageUrl: "/images/mizar/ginger-powder-spice.webp" },
  { name: "Garlic Powder Spice", unitSize: "Spice sachet", imageUrl: "/images/mizar/garlic-powder-spice.webp" },
];

const CENTRE = {
  name: "Mizar Amazing Foods — Yaba Collection Point",
  address: "5 Ajayi Street, Yaba, Lagos",
  lat: 6.4969,
  lng: 3.3705,
};

function cookieFrom(response) {
  const headers = response.headers;
  const all = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  const raw = all.length > 0 ? all[0] : headers.get("set-cookie") ?? "";
  return raw.split(";")[0];
}

async function api(path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${APP_URL}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      // Same-origin scripted-request marker the CSRF guard accepts.
      "x-requested-with": "XMLHttpRequest",
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON response (e.g. app not running) — surfaced below via status.
  }
  return { status: response.status, json, cookie: cookieFrom(response) };
}

async function main() {
  console.log(`Seeding demo tenant at ${APP_URL} ...`);

  // 1. Register the demo manufacturer; fall back to login if it exists.
  const registerBody = {
    holderName: "Mizar Demo Manager",
    holderEmail: EMAIL,
    password: PASSWORD,
    companyName: "Mizar Amazing Foods",
    companyEmail: "info@mizareridanus.com",
    address: "5 Ajayi Street, Yaba, Lagos",
    city: "Lagos",
    country: "Nigeria",
    industryType: "Food & beverage manufacturing",
    companySize: "201-1000",
    yearEstablished: 2013,
    website: "https://mizareridanusfoodandbeverages.com",
    description:
      "Mizar Amazing Foods produces and distributes essential food products — rice, oils and spices — across Nigeria and Africa.",
    logoUrl: null,
  };

  let auth = await api("/api/v1/auth/register", { method: "POST", body: registerBody });
  if (auth.status !== 201) {
    console.log(`Register returned ${auth.status}; trying login for ${EMAIL} ...`);
    auth = await api("/api/v1/auth/login", {
      method: "POST",
      body: { holderEmail: EMAIL, password: PASSWORD },
    });
  }
  if (!auth.cookie) {
    console.error("Could not obtain a session cookie. Response:", JSON.stringify(auth.json));
    process.exit(1);
  }
  const cookie = auth.cookie;
  console.log(`Signed in as ${EMAIL}`);

  // 2. Product lines (skip ones that already exist).
  const existing = await api("/api/v1/product-lines", { cookie });
  const existingNames = new Set(
    (existing.json?.data ?? []).map((line) => line.name),
  );

  const lines = [];
  for (const product of PRODUCTS) {
    if (existingNames.has(product.name)) {
      const found = (existing.json?.data ?? []).find((l) => l.name === product.name);
      console.log(`- ${product.name}: already exists`);
      lines.push(found);
      continue;
    }
    const created = await api("/api/v1/product-lines", {
      method: "POST",
      cookie,
      body: product,
    });
    if (created.status !== 201) {
      console.error(`Failed to create ${product.name}: ${created.status} ${JSON.stringify(created.json)}`);
      process.exit(1);
    }
    console.log(`- ${product.name}: created`);
    lines.push(created.json.data);
  }

  // 3. One QR code per product; print scan-ready verify URLs.
  const today = new Date();
  const manufacturedOn = today.toISOString().slice(0, 10);
  const expiresOn = new Date(
    Date.UTC(today.getUTCFullYear() + 1, today.getUTCMonth(), today.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);

  console.log("\nDemo product codes (open or scan with a phone camera):");
  for (const line of lines) {
    const generated = await api("/api/v1/codes", {
      method: "POST",
      cookie,
      body: { productLineId: line.id, batch: BATCH, manufacturedOn, expiresOn },
    });
    if (generated.status !== 201) {
      console.error(`Failed to generate code for ${line.name}: ${generated.status} ${JSON.stringify(generated.json)}`);
      process.exit(1);
    }
    const token = generated.json.data.token;
    console.log(`  ${line.name}\n    ${APP_URL}/verify/${encodeURIComponent(token)}`);
  }

  // 4. Recycling centre for the Recycle & Earn demo (skip if present).
  const centres = await api("/api/v1/recycling/centres", { cookie });
  const names = new Set((centres.json?.data ?? []).map((c) => c.name));
  if (names.has(CENTRE.name)) {
    console.log(`\nRecycling centre "${CENTRE.name}" already registered.`);
  } else {
    const createdCentre = await api("/api/v1/recycling/centres", {
      method: "POST",
      cookie,
      body: CENTRE,
    });
    if (createdCentre.status !== 201) {
      console.error(`Failed to register recycling centre: ${createdCentre.status} ${JSON.stringify(createdCentre.json)}`);
      process.exit(1);
    }
    console.log(`\nRecycling centre registered: ${CENTRE.name} (${CENTRE.lat}, ${CENTRE.lng})`);
  }

  console.log(`\nDemo manufacturer login: ${EMAIL} / ${PASSWORD}`);
  console.log("Demo flow: sign in → Generate/View codes → scan a printed code as a consumer → earn points → Recycle & Earn near the Yaba centre.");
}

main().catch((error) => {
  console.error(`Seed failed: ${error.message}`);
  console.error(`Is the app running at ${APP_URL}? Start it with: npm run dev`);
  process.exit(1);
});
