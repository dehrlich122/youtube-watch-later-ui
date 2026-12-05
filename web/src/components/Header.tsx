import type { GoogleIdentity } from "../lib/googleSignIn";
import { formatCountAndTime } from "../lib/totalTime";
import type { Page } from "../lib/useHashPage";
import type { SessionState } from "../lib/useSession";
import { PageLink } from "./PageLink";
import { SignIn } from "./SignIn";

/** What the header needs to show sign-in; absent when the app has no Worker to sign in to. */
export interface AccountProps {
  state: SessionState;
  clientId: string;
  onCredential: (credential: string) => void;
  onSignOut: () => void;
  /** How Google's object is reached; tests give a fake. */
  loadGoogle?: () => Promise<GoogleIdentity>;
}

interface HeaderProps {
  count: number;
  totalSeconds: number;
  /** True for the sample list: it carries the "Sample data" banner. */
  sample: boolean;
  onGo: (page: Page) => void;
  account?: AccountProps;
}

export function Header({ count, totalSeconds, sample, onGo, account }: HeaderProps) {
  return (
    <header className="header">
      <h1 className="header__title">Watch Later Organizer</h1>
      {sample ? <p className="banner">Sample data</p> : null}
      <PageLink to="import" onGo={onGo} className="header__link">
        Import
      </PageLink>
      {account ? <Account {...account} /> : null}
      <p className="header__totals" aria-live="polite">
        {formatCountAndTime(count, totalSeconds)}
      </p>
    </header>
  );
}

function statusWords(state: SessionState): string | null {
  switch (state.kind) {
    case "signing-in":
      return "Signing in…";
    case "signed-in":
      return state.email;
    case "refused":
      return "This Google account does not have access to this list.";
    case "failed":
      return state.message;
    default:
      return null;
  }
}

function Account({ state, clientId, onCredential, onSignOut, loadGoogle }: AccountProps) {
  const showButton = state.kind === "signed-out" || state.kind === "refused" || state.kind === "failed";
  return (
    <div className="header__account">
      <p className="header__status" aria-live="polite">
        {statusWords(state)}
      </p>
      {state.kind === "signed-in" ? (
        <button type="button" className="button" onClick={onSignOut}>
          Sign out
        </button>
      ) : null}
      {showButton ? <SignIn clientId={clientId} onCredential={onCredential} load={loadGoogle} /> : null}
    </div>
  );
}
