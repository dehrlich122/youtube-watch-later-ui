// The suite's stand-in for Google's sign-in: the script the page gets in place of https://accounts.google.com/gsi/client
// (helpers.ts routes that address to it), and the test accounts the stand-in server (standin.mjs) hands out.
import { STANDIN_PORT } from "./playwright.config";

export const GOOGLE_SCRIPT_URL = "https://accounts.google.com/gsi/client";

/** The name of the button the stub draws; clicking it is "signing in with Google". */
export const SIGN_IN_BUTTON = "Sign in with Google (test)";

/** A test account: an address from the Worker's allowed pool and the credential Google would have given for it. */
export interface Account {
  email: string;
  credential: string;
}

/**
 * The script that defines `google.accounts.id` as the app uses it (`initialize`, `renderButton`). The button it draws
 * hands the app `credential` when clicked; with null (a page nobody signed in on) the click does nothing.
 */
export function googleStubScript(credential: string | null): string {
  return `// The end-to-end suite's stand-in for Google's sign-in script.
(() => {
  const credential = ${JSON.stringify(credential)};
  let callback = () => {};
  window.google = {
    accounts: {
      id: {
        initialize(options) {
          callback = options.callback;
        },
        renderButton(parent) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = ${JSON.stringify(SIGN_IN_BUTTON)};
          button.addEventListener("click", () => {
            if (credential !== null) callback({ credential });
          });
          parent.append(button);
        },
      },
    },
  };
})();
`;
}

/** The next account nobody in this run has used, with a credential signed for it. Fails when the pool is used up. */
export async function nextAccount(): Promise<Account> {
  const response = await fetch(`http://127.0.0.1:${STANDIN_PORT}/next-account`);
  const body = (await response.json()) as Account & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `the stand-in answered ${response.status}`);
  return { email: body.email, credential: body.credential };
}
