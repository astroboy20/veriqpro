/**
 * Minimal local session slice.
 *
 * Server truth lives in the authApi `getSession` cache; this slice only holds
 * genuinely local UI state needed for optimistic navigation after login/logout
 * (e.g. remembering where the manufacturer was heading) and mirrors the
 * authenticated flag so guards can render before the session query resolves.
 * It never duplicates server-held data.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export interface SessionState {
  /** Mirrors SessionInfo.authenticated for optimistic navigation. */
  authenticated: boolean;
  /** Post-login navigation target, consumed then cleared by the dashboard. */
  nextPath: string | null;
}

const initialState: SessionState = {
  authenticated: false,
  nextPath: null,
};

export const sessionSlice = createSlice({
  name: "session",
  initialState,
  reducers: {
    sessionEstablished(state) {
      state.authenticated = true;
    },
    sessionCleared(state) {
      state.authenticated = false;
      state.nextPath = null;
    },
    setNextPath(state, action: PayloadAction<string | null>) {
      state.nextPath = action.payload;
    },
  },
});

export const { sessionEstablished, sessionCleared, setNextPath } =
  sessionSlice.actions;

export type { SessionState };

export default sessionSlice.reducer;
