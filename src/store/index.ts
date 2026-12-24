/**
 * Redux store definition (client state layer, Requirement 9.4/9.5 plumbing).
 *
 * `makeStore()` gives SSR-safe per-request instantiation; the client-only
 * `StoreProvider` keeps a single store reference across re-renders. Every API
 * slice contributes its reducer and middleware; `serializableCheck` is disabled
 * because RTK Query caches carry non-serializable internals (Date/Map in
 * error metadata), matching the design's store snippet.
 */
import { configureStore } from "@reduxjs/toolkit";

import { analyticsApi } from "./api/analytics";
import { apiKeysApi } from "./api/api-keys";
import { authApi } from "./api/auth";
import { codesApi } from "./api/codes";
import { consumerAuthApi } from "./api/consumer-auth";
import { productLinesApi } from "./api/product-lines";
import { rewardsApi } from "./api/rewards";
import { verifyApi } from "./api/verify";
import sessionReducer, { setNextPath } from "./slices/session";

export { setNextPath };

export const makeStore = () =>
  configureStore({
    reducer: {
      [authApi.reducerPath]: authApi.reducer,
      [productLinesApi.reducerPath]: productLinesApi.reducer,
      [codesApi.reducerPath]: codesApi.reducer,
      [verifyApi.reducerPath]: verifyApi.reducer,
      [rewardsApi.reducerPath]: rewardsApi.reducer,
      [analyticsApi.reducerPath]: analyticsApi.reducer,
      [apiKeysApi.reducerPath]: apiKeysApi.reducer,
      [consumerAuthApi.reducerPath]: consumerAuthApi.reducer,
      session: sessionReducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false }).concat(
        authApi.middleware,
        productLinesApi.middleware,
        codesApi.middleware,
        verifyApi.middleware,
        rewardsApi.middleware,
        analyticsApi.middleware,
        apiKeysApi.middleware,
        consumerAuthApi.middleware,
      ),
  });

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];

// Typed hook helpers — components import these instead of plain react-redux hooks
// so they receive RootState/AppDispatch without manual type parameters.
import { useDispatch, useSelector, type TypedUseSelectorHook } from "react-redux";
export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
