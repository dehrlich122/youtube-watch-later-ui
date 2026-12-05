// What the card's "Watched" and "Hide" buttons say and send (M3-6c). Pure, so the wording is tested without a page.
import type { Video, VideoPatch } from "shared";

/** The patch a card's "Watched" button sends: the opposite of what the video is now. */
export function watchedPatch(video: Video): VideoPatch {
  return { watched: !video.watched };
}

/** The patch a card's "Hide" button sends. */
export function hiddenPatch(video: Video): VideoPatch {
  return { hidden: !video.hidden };
}

/** The patch that takes a mark back: the same field, the other way. */
export function undoPatch(patch: VideoPatch): VideoPatch {
  return patch.watched !== undefined ? { watched: !patch.watched } : { hidden: !patch.hidden };
}

/** What a mark did, in words: "Marked watched: T." / "Hidden: T." / "Marked not watched: T." / "Shown again: T.". */
export function markMessage(patch: VideoPatch, title: string): string {
  if (patch.watched !== undefined) return `${patch.watched ? "Marked watched" : "Marked not watched"}: ${title}.`;
  return `${patch.hidden ? "Hidden" : "Shown again"}: ${title}.`;
}

/** A mark the Worker did not keep. The hook has already put the card back. */
export function markFailure(message: string): string {
  return `That change was not saved. ${message}`;
}

/** The button's visible text and its accessible name (which names the video). */
export function watchedLabels(video: Video): { text: string; name: string } {
  return video.watched ? { text: "Not watched", name: `Mark not watched: ${video.title}` } : { text: "Watched", name: `Mark watched: ${video.title}` };
}

export function hiddenLabels(video: Video): { text: string; name: string } {
  return video.hidden ? { text: "Unhide", name: `Unhide: ${video.title}` } : { text: "Hide", name: `Hide: ${video.title}` };
}
