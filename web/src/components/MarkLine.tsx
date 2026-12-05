import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Video, VideoPatch } from "shared";
import { markFailure, markMessage, undoPatch } from "../lib/markWords";
import type { MarkOutcome } from "../lib/useSyncedLibrary";

type Line = { kind: "done"; id: string; title: string; patch: VideoPatch } | { kind: "failed"; message: string };

export interface Marking {
  line: Line | null;
  /** Marks a video; `fromKeyboard` moves focus to "Undo", since the card the key was pressed on may have left. */
  mark: (video: Video, patch: VideoPatch, fromKeyboard: boolean) => void;
  undo: () => void;
  undoRef: RefObject<HTMLButtonElement | null>;
}

/**
 * The latest mark and what to say about it. `send` is null when marking is not offered (the sample, a signed-out app);
 * `owner` is whose list this is: a change of either clears the line.
 */
export function useMarking(send: ((id: string, patch: VideoPatch) => Promise<MarkOutcome>) | null, owner: string | null): Marking {
  const [line, setLine] = useState<Line | null>(null);
  const latest = useRef(0);
  const undoRef = useRef<HTMLButtonElement>(null);
  const focusUndo = useRef(false);
  const offered = send !== null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when marking is switched on or off or the list's owner changes, though the body does not read them
  useEffect(() => {
    latest.current += 1;
    setLine(null);
  }, [offered, owner]);

  // The line's "Undo" button exists only after the render that shows the line.
  useEffect(() => {
    if (line?.kind === "done" && focusUndo.current) undoRef.current?.focus();
    focusUndo.current = false;
  }, [line]);

  const run = useCallback(
    async (id: string, title: string, patch: VideoPatch, showDone: boolean) => {
      if (!send) return;
      const ticket = ++latest.current;
      if (showDone) setLine({ kind: "done", id, title, patch });
      const outcome = await send(id, patch);
      if (ticket !== latest.current) return;
      if (!outcome.ok) setLine({ kind: "failed", message: outcome.message });
      else if (!showDone) setLine(null);
    },
    [send],
  );

  const mark = useCallback(
    (video: Video, patch: VideoPatch, fromKeyboard: boolean) => {
      focusUndo.current = fromKeyboard;
      void run(video.id, video.title, patch, true);
    },
    [run],
  );
  const undo = useCallback(() => {
    if (line?.kind !== "done") return;
    void run(line.id, line.title, undoPatch(line.patch), false);
    setLine(null);
  }, [line, run]);
  return { line, mark, undo, undoRef };
}

/**
 * What the last mark did, with "Undo"; or why it was not saved. The live region is there before anything is said (and
 * hidden while it is empty), so the words are announced.
 */
export function MarkLine({ marking }: { marking: Marking }) {
  const { line } = marking;
  return (
    <div className="sync-line" aria-live="polite">
      {line === null ? null : line.kind === "failed" ? (
        <p>{markFailure(line.message)}</p>
      ) : (
        <p>
          {markMessage(line.patch, line.title)}{" "}
          <button type="button" className="button" ref={marking.undoRef} onClick={marking.undo}>
            Undo
          </button>
        </p>
      )}
    </div>
  );
}
