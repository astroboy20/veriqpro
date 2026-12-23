"use client";

/**
 * RecycleContainerWrapper — reads the `token` search param client-side and
 * passes it to RecycleContainer. Necessary because App Router server
 * components cannot access `useSearchParams`; this small client shell owns
 * the param read while the container owns the geo/mutation logic.
 */

import { useSearchParams } from "next/navigation";
import { RecycleContainer } from "./recycle";

export default function RecycleContainerWrapper() {
  const params = useSearchParams();
  const token = params.get("token");
  return <RecycleContainer token={token} />;
}
