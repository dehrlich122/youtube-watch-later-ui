// Everything the status box says, in one place.
import { knownTotal, type ScrollProgress } from "./scroll";

export const WRONG_PAGE = "Open your Watch Later list on YouTube first (youtube.com/playlist?list=WL), then click this bookmark again.";

export const COPY_LABEL = "Copy the list";

export function progressText(progress: ScrollProgress): string {
  const count = progress.loaded.toLocaleString("en-US");
  const total = knownTotal(progress);
  if (total === undefined) return `Loading your list: ${count} so far`;
  return `Loading your list: ${count} of ${total.toLocaleString("en-US")}`;
}

function videos(count: number): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "video" : "videos"}`;
}

function skippedNote(skipped: number): string {
  return skipped > 0 ? ` (${skipped.toLocaleString("en-US")} could not be read and were left out)` : "";
}

export function sentText(count: number, skipped: number): string {
  return `Sent ${videos(count)}${skippedNote(skipped)}. Waiting for the app to confirm.`;
}

export function doneText(count: number, skipped: number): string {
  return `Done. ${videos(count)} sent to the app${skippedNote(skipped)}. You can close this box.`;
}

export function refusedText(reasons: string[]): string {
  const shown = reasons.slice(0, 3).join("; ");
  const more = reasons.length > 3 ? `; and ${reasons.length - 3} more` : "";
  return `The app did not accept the list${shown === "" ? "." : `: ${shown}${more}.`}`;
}

export function copyOfferText(why: string, count: number, importUrl: string): string {
  return `${why} Click the button to copy your ${videos(count)}, then paste them into the Import page (${importUrl}).`;
}

export const NO_TAB = "The app could not be opened in a new tab (is a pop-up blocker on?).";
export const TAB_SILENT = "The app tab did not answer in time.";
export const NOT_CONFIRMED = "The app did not confirm that it received the list.";
/** Posted to the app tab when the box is closed (or the bookmark clicked again) before the app confirmed the list. */
export const STOPPED = "Stopped on the YouTube tab. Nothing was imported.";

export function copiedText(importUrl: string): string {
  return `Copied. Open the Import page (${importUrl}), paste into its box and press Import.`;
}

export const COPY_REFUSED = "Your browser did not allow copying. Click the button to try again.";

export function crashText(error: unknown): string {
  return `Something went wrong: ${error instanceof Error ? error.message : String(error)}`;
}
