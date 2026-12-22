"use client";

/**
 * Client-side Redux provider, mounted once in `src/app/layout.tsx` inside
 * <body>. Uses a `useRef` store singleton so client-side navigation never
 * re-creates the store (Next.js App Router pattern).
 */
import { useRef } from "react";
import { Provider } from "react-redux";

import { makeStore, type AppStore } from "./index";

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const storeRef = useRef<AppStore | undefined>(undefined);
  if (!storeRef.current) {
    storeRef.current = makeStore();
  }
  return <Provider store={storeRef.current}>{children}</Provider>;
}
