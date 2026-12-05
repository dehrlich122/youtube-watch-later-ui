// Google Identity Services, behind one small typed wrapper so tests can replace it. Identity only: no scopes, no
// One Tap prompt, no auto-select. The Client ID is public; there is no secret in this app.

/** The part of `google.accounts.id` this app uses. */
export interface GoogleIdentity {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void; auto_select: boolean }): void;
  renderButton(
    parent: HTMLElement,
    options: { type: "standard"; theme: "outline"; size: "large"; text: "signin_with" },
  ): void;
}

export const GOOGLE_SCRIPT_URL = "https://accounts.google.com/gsi/client";

interface GoogleWindow {
  google?: { accounts?: { id?: GoogleIdentity } };
}

let pending: Promise<GoogleIdentity> | null = null;

/** Loads Google's script once and answers its `google.accounts.id`. A failed load is forgotten, so showing the button again retries. */
export function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (pending) return pending;
  const attempt = new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GOOGLE_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      const id = (window as GoogleWindow).google?.accounts?.id;
      if (id) resolve(id);
      else reject(new Error("Google's sign-in did not start."));
    };
    script.onerror = () => reject(new Error("Google's sign-in script could not be loaded."));
    document.head.appendChild(script);
  });
  pending = attempt;
  attempt.catch(() => {
    if (pending === attempt) pending = null;
  });
  return attempt;
}
