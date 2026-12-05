// What the pages say about the synced list (M3): which of the list page's states the hook's state is, how far
// "Getting details" has got, and how a refused import is worded. Pure, so the wording is tested without a page.
import type { Library } from "shared";
import type { SyncedLibrary, SyncOutcome } from "./useSyncedLibrary";

/** How many of the checker's reasons a refusal lists; the rest are counted. */
export const REASONS_SHOWN = 3;

/**
 * What the list page is: the sample (signed out), "Loading your list…" (nothing known yet), the empty page (an account
 * that has never imported), the list itself (with the Worker's message when it could not be reached and the list is a
 * copy), or only that message when it could not be reached and there is no copy.
 */
export type ListView =
  | { kind: "sample" }
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "unavailable"; message: string }
  | { kind: "list"; unreachable?: string };

export function listView(load: SyncedLibrary["load"], library: Library | null): ListView {
  switch (load.kind) {
    case "signed-out":
      return { kind: "sample" };
    case "loading":
      return { kind: "loading" };
    case "unreachable":
      return library ? { kind: "list", unreachable: load.message } : { kind: "unavailable", message: load.message };
    default:
      return library ? { kind: "list" } : { kind: "empty" };
  }
}

/** "Getting details: 1,250 of 3,000" while the loop runs; null otherwise (a failure is worded by `enrichmentFailure`). */
export function enrichmentProgress(enrichment: SyncedLibrary["enrichment"]): string | null {
  if (enrichment.kind !== "running") return null;
  return `Getting details: ${enrichment.done.toLocaleString("en-US")} of ${enrichment.total.toLocaleString("en-US")}`;
}

/** The message to show beside "Try again" when getting details failed; null otherwise. */
export function enrichmentFailure(enrichment: SyncedLibrary["enrichment"]): string | null {
  return enrichment.kind === "failed" ? enrichment.message : null;
}

type Refusal = Extract<SyncOutcome, { ok: false }>;

/** A refused import as words: the heading, the reasons to list (at most `REASONS_SHOWN`), how many more there were, and whether to point at signing in. */
export function refusalWords(outcome: Refusal): { heading: string; reasons: string[]; more: number; signIn: boolean } {
  if (outcome.kind === "signed-out") {
    return { heading: "Sign in to import", reasons: [], more: 0, signIn: true };
  }
  const reasons = outcome.reasons.slice(0, REASONS_SHOWN);
  return {
    heading: outcome.kind === "not-sent" ? "Your list was not saved" : "That list could not be read",
    reasons,
    more: outcome.reasons.length - reasons.length,
    signIn: false,
  };
}
