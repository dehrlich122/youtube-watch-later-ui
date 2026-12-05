import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { GOOGLE_SCRIPT_URL, type GoogleIdentity, loadGoogleIdentity } from "./lib/googleSignIn";
import { SESSION_STORAGE_KEY, saveSession } from "./lib/session";
import { memoryStore } from "./lib/storage";

const BASE = "https://worker.example.com";
const SESSION = { sessionToken: "tok-1", expiresAt: "2999-01-01T00:00:00.000Z", email: "reader@example.com" };

beforeEach(() => window.history.replaceState(null, "", "/"));
afterEach(() => {
  vi.restoreAllMocks();
  for (const script of document.querySelectorAll("script")) script.remove();
});

/** A fake Google object; `press` is what Google's button does when someone chooses an account. */
function fakeGoogle() {
  let callback: (response: { credential: string }) => void = () => undefined;
  const google: GoogleIdentity = {
    initialize: vi.fn((options) => {
      callback = options.callback;
    }),
    renderButton: vi.fn((parent: HTMLElement) => {
      parent.textContent = "Sign in with Google";
    }),
  };
  return { google, load: () => Promise.resolve(google), press: (credential: string) => callback({ credential }) };
}

function answer(status: number, body: unknown): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

function renderApp(options: { workerUrl?: string; fetchFn?: typeof fetch; store?: ReturnType<typeof memoryStore> } = {}) {
  const google = fakeGoogle();
  render(
    <App
      store={options.store ?? memoryStore()}
      workerUrl={options.workerUrl ?? BASE}
      googleClientId="client.example.com"
      fetchFn={options.fetchFn ?? answer(200, SESSION)}
      loadGoogle={google.load}
    />,
  );
  return google;
}

describe("the header's account area", () => {
  it("shows Google's button when signed out, initialised for identity only", async () => {
    const google = renderApp();
    expect(await screen.findByText("Sign in with Google")).toBeTruthy();
    expect(google.google.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: "client.example.com", auto_select: false }),
    );
  });

  it("signs in when Google's callback gives a credential, then shows the email and a Sign out button", async () => {
    const fetchFn = answer(200, SESSION);
    const google = renderApp({ fetchFn });
    await screen.findByText("Sign in with Google");
    await act(async () => google.press("google-credential"));
    expect(await screen.findByText("reader@example.com")).toBeTruthy();
    expect(screen.queryByText("Sign in with Google")).toBeNull();
    const [, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(init.body).toBe('{"credential":"google-credential"}');
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Sign in with Google")).toBeTruthy();
  });

  it("starts signed in from a stored session", () => {
    const store = memoryStore();
    saveSession(store, SESSION);
    renderApp({ store });
    expect(screen.getByText("reader@example.com")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(store.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
  });

  it("says plainly when the account is not allowed, and keeps the button for another account", async () => {
    const google = renderApp({ fetchFn: answer(403, { code: "not-allowed", message: "no" }) });
    await screen.findByText("Sign in with Google");
    await act(async () => google.press("c"));
    expect(await screen.findByText("This Google account does not have access to this list.")).toBeTruthy();
    expect(await screen.findByText("Sign in with Google")).toBeTruthy();
  });

  it("shows the error's words, with the button, when sign-in failed", async () => {
    const google = renderApp({ fetchFn: answer(500, { code: "internal", message: "Something went wrong on the server." }) });
    await screen.findByText("Sign in with Google");
    await act(async () => google.press("c"));
    expect(await screen.findByText("Something went wrong on the server.")).toBeTruthy();
    expect(await screen.findByText("Sign in with Google")).toBeTruthy();
  });

  it("announces status changes through a polite live region", () => {
    const store = memoryStore();
    saveSession(store, SESSION);
    renderApp({ store });
    expect(screen.getByText("reader@example.com").getAttribute("aria-live")).toBe("polite");
  });

  it("shows nothing and adds no script when the Worker's address is empty", () => {
    const google = renderApp({ workerUrl: "" });
    expect(document.querySelector(".header__account")).toBeNull();
    expect(document.querySelector(`script[src="${GOOGLE_SCRIPT_URL}"]`)).toBeNull();
    expect(google.google.initialize).not.toHaveBeenCalled();
  });
});

describe("loading Google's script", () => {
  it("adds the script once, answers Google's object when it loads, and says so in words when it cannot load", async () => {
    const google = fakeGoogle().google;
    const first = loadGoogleIdentity();
    const second = loadGoogleIdentity();
    const scripts = document.querySelectorAll(`script[src="${GOOGLE_SCRIPT_URL}"]`);
    expect(scripts).toHaveLength(1);
    (window as unknown as { google: unknown }).google = { accounts: { id: google } };
    scripts[0]?.dispatchEvent(new Event("load"));
    expect(await first).toBe(google);
    expect(await second).toBe(google);
  });

  it("is shown as a message in the header when the script fails", async () => {
    render(
      <App
        store={memoryStore()}
        workerUrl={BASE}
        googleClientId="client.example.com"
        loadGoogle={() => Promise.reject(new Error("blocked"))}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText("Google's sign-in could not be loaded. Check your connection and reload the page.")).toBeTruthy(),
    );
  });
});
