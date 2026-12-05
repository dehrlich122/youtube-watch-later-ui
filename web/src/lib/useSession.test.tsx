import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { loadSession, SESSION_STORAGE_KEY, saveSession } from "./session";
import { memoryStore } from "./storage";
import { useSession } from "./useSession";

const BASE = "https://worker.example.com";
const NOW = Date.parse("2026-12-01T00:00:00.000Z");
const now = () => NOW;
const SESSION = { sessionToken: "tok-1", expiresAt: "2026-12-31T00:00:00.000Z", email: "reader@example.com" };

function answer(status: number, body: unknown): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe("useSession", () => {
  it("starts signed out with nothing stored, and signed in with a stored session", () => {
    const empty = renderHook(() => useSession(memoryStore(), BASE, answer(200, {}), now)).result.current;
    expect(empty.state).toEqual({ kind: "signed-out" });
    expect(empty.token).toBeNull();
    const store = memoryStore();
    saveSession(store, SESSION);
    const kept = renderHook(() => useSession(store, BASE, answer(200, {}), now)).result.current;
    expect(kept.state).toEqual({ kind: "signed-in", email: "reader@example.com" });
    expect(kept.token).toBe("tok-1");
  });

  it("signs in: posts the credential, saves the session and becomes signed in", async () => {
    const store = memoryStore();
    const fake = answer(200, SESSION);
    const { result } = renderHook(() => useSession(store, BASE, fake, now));
    await act(() => result.current.signIn("google-credential"));
    expect(result.current.state).toEqual({ kind: "signed-in", email: "reader@example.com" });
    expect(result.current.token).toBe("tok-1");
    expect(loadSession(store, NOW)).toEqual(SESSION);
    const [url, init] = (fake as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth`);
    expect(init.body).toBe('{"credential":"google-credential"}');
  });

  it("is refused, storing nothing, when the account is not allowed", async () => {
    const store = memoryStore();
    const fake = answer(403, { code: "not-allowed", message: "no" });
    const { result } = renderHook(() => useSession(store, BASE, fake, now));
    await act(() => result.current.signIn("c"));
    expect(result.current.state).toEqual({ kind: "refused" });
    expect(result.current.token).toBeNull();
    expect(store.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it("fails with the error's words on any other error", async () => {
    const fake = answer(401, { code: "unauthenticated", message: "Google did not accept that sign-in." });
    const { result } = renderHook(() => useSession(memoryStore(), BASE, fake, now));
    await act(() => result.current.signIn("c"));
    expect(result.current.state).toEqual({ kind: "failed", message: "Google did not accept that sign-in." });
  });

  it("shows signing in while the Worker has not answered", async () => {
    let release: (response: Response) => void = () => undefined;
    const slow = (() => new Promise<Response>((resolve) => (release = resolve))) as unknown as typeof fetch;
    const { result } = renderHook(() => useSession(memoryStore(), BASE, slow, now));
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = result.current.signIn("c");
    });
    expect(result.current.state).toEqual({ kind: "signing-in" });
    await act(async () => {
      release(new Response(JSON.stringify(SESSION), { status: 200 }));
      await done;
    });
    expect(result.current.state.kind).toBe("signed-in");
  });

  it("signs out, and returns to signed out when a request answered unauthenticated", () => {
    const store = memoryStore();
    saveSession(store, SESSION);
    const { result } = renderHook(() => useSession(store, BASE, answer(200, {}), now));
    act(() => result.current.signOut());
    expect(result.current.state).toEqual({ kind: "signed-out" });
    expect(store.getItem(SESSION_STORAGE_KEY)).toBeNull();
    saveSession(store, SESSION);
    const again = renderHook(() => useSession(store, BASE, answer(200, {}), now));
    act(() => again.result.current.onUnauthenticated());
    expect(again.result.current.state).toEqual({ kind: "signed-out" });
    expect(again.result.current.token).toBeNull();
    expect(store.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it("follows another tab signing in and out", () => {
    const store = memoryStore();
    const { result } = renderHook(() => useSession(store, BASE, answer(200, {}), now));
    saveSession(store, SESSION);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: SESSION_STORAGE_KEY }));
    });
    expect(result.current.state).toEqual({ kind: "signed-in", email: "reader@example.com" });
    store.removeItem(SESSION_STORAGE_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });
    expect(result.current.state).toEqual({ kind: "signed-out" });
  });
});
