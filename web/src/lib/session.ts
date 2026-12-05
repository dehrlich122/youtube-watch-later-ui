// The Worker's session, kept in the browser (M3): what `POST /auth` gave back, under one key, read through the same
// `KeyValueStore` as the list so tests can use memory. Pure: the time is passed in.
import type { AuthResponse } from "shared";
import { isRecord, type KeyValueStore } from "./storage";

/** The local-storage key the session is kept under. */
export const SESSION_STORAGE_KEY = "wlo.session";

/** What is stored: the three fields of `AuthResponse`. */
export type StoredSession = AuthResponse;

function isStoredSession(value: unknown): value is StoredSession {
  return (
    isRecord(value) &&
    typeof value.sessionToken === "string" &&
    value.sessionToken !== "" &&
    typeof value.expiresAt === "string" &&
    typeof value.email === "string"
  );
}

/**
 * The stored session, or null when there is none: nothing stored, something unreadable, or a session whose
 * `expiresAt` is not after `nowMs` (that one is removed from the store). Never throws.
 */
export function loadSession(store: KeyValueStore, nowMs: number): StoredSession | null {
  try {
    const text = store.getItem(SESSION_STORAGE_KEY);
    if (text === null) return null;
    const parsed: unknown = JSON.parse(text);
    if (!isStoredSession(parsed)) return null;
    const expires = Date.parse(parsed.expiresAt);
    if (!(expires > nowMs)) {
      clearSession(store);
      return null;
    }
    return { sessionToken: parsed.sessionToken, expiresAt: parsed.expiresAt, email: parsed.email };
  } catch {
    return null;
  }
}

/** Keeps the session, replacing any before it. Throws what the store throws. */
export function saveSession(store: KeyValueStore, session: StoredSession): void {
  store.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

/** Removes the stored session. Never throws (a store that refuses has nothing the page could do about it). */
export function clearSession(store: KeyValueStore): void {
  try {
    store.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Storage is blocked; the session is gone from the page's state all the same.
  }
}
