import { describe, expect, it } from "vitest";
import { clearSession, loadSession, SESSION_STORAGE_KEY, saveSession } from "./session";
import { memoryStore } from "./storage";

const NOW = Date.parse("2026-12-01T00:00:00.000Z");
const SESSION = { sessionToken: "tok-1", expiresAt: "2026-12-31T00:00:00.000Z", email: "reader@example.com" };

describe("the stored session", () => {
  it("is read back as it was saved", () => {
    const store = memoryStore();
    saveSession(store, SESSION);
    expect(store.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
    expect(loadSession(store, NOW)).toEqual(SESSION);
  });

  it("is none when nothing is stored", () => {
    expect(loadSession(memoryStore(), NOW)).toBeNull();
  });

  it("is none when what is stored cannot be read", () => {
    const store = memoryStore();
    store.setItem(SESSION_STORAGE_KEY, "{not json");
    expect(loadSession(store, NOW)).toBeNull();
    store.setItem(SESSION_STORAGE_KEY, JSON.stringify({ sessionToken: 5 }));
    expect(loadSession(store, NOW)).toBeNull();
  });

  it("is none, and removed, when it has expired", () => {
    const store = memoryStore();
    saveSession(store, SESSION);
    expect(loadSession(store, Date.parse(SESSION.expiresAt))).toBeNull();
    expect(store.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it("is kept when it has not yet expired", () => {
    const store = memoryStore();
    saveSession(store, SESSION);
    expect(loadSession(store, Date.parse(SESSION.expiresAt) - 1)).toEqual(SESSION);
    expect(store.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
  });

  it("is cleared without a throw even when the store refuses", () => {
    const store = memoryStore();
    saveSession(store, SESSION);
    clearSession(store);
    expect(loadSession(store, NOW)).toBeNull();
    const refusing = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => clearSession(refusing)).not.toThrow();
  });
});
