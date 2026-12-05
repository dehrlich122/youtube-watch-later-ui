// Google's sign-in button, drawn by Google's own script into an element of ours. Shown only when the app has a
// Worker to sign in to (the caller decides); a script that cannot load says so instead of leaving a gap.
import { useEffect, useRef, useState } from "react";
import { type GoogleIdentity, loadGoogleIdentity } from "../lib/googleSignIn";

interface SignInProps {
  clientId: string;
  /** Called with the credential Google gives. */
  onCredential: (credential: string) => void;
  /** How Google's object is reached; tests give a fake. */
  load?: () => Promise<GoogleIdentity>;
}

export function SignIn({ clientId, onCredential, load = loadGoogleIdentity }: SignInProps) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(onCredential);
  latest.current = onCredential;
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    load().then(
      (google) => {
        if (!current || !host.current) return;
        google.initialize({ client_id: clientId, callback: (response) => latest.current(response.credential), auto_select: false });
        google.renderButton(host.current, { type: "standard", theme: "outline", size: "large", text: "signin_with" });
      },
      () => {
        if (current) setProblem("Google's sign-in could not be loaded. Check your connection and reload the page.");
      },
    );
    return () => {
      current = false;
    };
  }, [clientId, load]);

  return (
    <>
      <div ref={host} className="signin" />
      {problem ? <p className="signin__problem">{problem}</p> : null}
    </>
  );
}
