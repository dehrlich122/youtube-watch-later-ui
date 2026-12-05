// The signed-in state for the app (M3): read from the store on start, changed by signing in and out, and by another
// tab's write. The decisions are in session.ts and apiClient.ts; this keeps what they say in state.
import { useCallback, useEffect, useState } from "react";
import type { AuthRequest, AuthResponse } from "shared";
import { callApi } from "./apiClient";
import { clearSession, loadSession, SESSION_STORAGE_KEY, saveSession, type StoredSession } from "./session";
import type { KeyValueStore } from "./storage";

export type SessionState =
  | { kind: "signed-out" }
  | { kind: "signing-in" }
  | { kind: "signed-in"; email: string }
  | { kind: "refused" }
  | { kind: "failed"; message: string };

export interface SessionApi {
  state: SessionState;
  /** The session token for requests (M3-5), or null when not signed in. */
  token: string | null;
  /** Takes the credential Google's button gave and asks the Worker for a session. */
  signIn: (credential: string) => Promise<void>;
  signOut: () => void;
  /** For any request that answered `unauthenticated`: forgets the session and returns to signed out. */
  onUnauthenticated: () => void;
}

const SIGNED_OUT: SessionState = { kind: "signed-out" };

function fromStored(session: StoredSession | null): SessionState {
  return session ? { kind: "signed-in", email: session.email } : SIGNED_OUT;
}

export function useSession(
  store: KeyValueStore,
  baseUrl: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
  now: () => number = Date.now,
): SessionApi {
  const [stored, setStored] = useState<StoredSession | null>(() => loadSession(store, now()));
  const [state, setState] = useState<SessionState>(() => fromStored(stored));

  const adopt = useCallback((session: StoredSession | null) => {
    setStored(session);
    setState(fromStored(session));
  }, []);

  // Another tab signed in or out: follow it. A null key is the whole store cleared.
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key === null || event.key === SESSION_STORAGE_KEY) adopt(loadSession(store, now()));
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [store, now, adopt]);

  const signIn = useCallback(
    async (credential: string) => {
      setState({ kind: "signing-in" });
      const body: AuthRequest = { credential };
      const result = await callApi<AuthResponse>({ baseUrl, route: "auth", body, fetch: fetchFn });
      if (!result.ok) {
        setStored(null);
        setState(
          result.error.code === "not-allowed" ? { kind: "refused" } : { kind: "failed", message: result.error.message },
        );
        return;
      }
      const session: StoredSession = {
        sessionToken: result.value.sessionToken,
        expiresAt: result.value.expiresAt,
        email: result.value.email,
      };
      try {
        saveSession(store, session);
      } catch {
        // Storage is blocked: the session lasts until this page closes.
      }
      adopt(session);
    },
    [baseUrl, fetchFn, store, adopt],
  );

  const leave = useCallback(() => {
    clearSession(store);
    adopt(null);
  }, [store, adopt]);

  return { state, token: stored?.sessionToken ?? null, signIn, signOut: leave, onUnauthenticated: leave };
}
