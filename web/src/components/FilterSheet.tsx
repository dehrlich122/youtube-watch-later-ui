import { type ReactNode, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { formatVideoCount } from "../lib/totalTime";

interface FilterSheetProps {
  /** How many filters are on: the number on the button. */
  activeCount: number;
  /** How many videos the list shows now: the number on the last button. */
  resultCount: number;
  onClearAll: () => void;
  children: ReactNode;
}

/**
 * The "Filters" button and the panel it opens: a modal `<dialog>`, which gives the focus trap, Esc, the return of
 * focus to the button and Android's Back. It knows nothing about what the controls inside it are.
 */
export function FilterSheet({ activeCount, resultCount, onClearAll, children }: FilterSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();

  const show = () => {
    const dialog = dialogRef.current;
    if (dialog === null || dialog.open) return;
    // Draw the contents first: the browser focuses the first control when the dialog opens, so they have to exist by then.
    flushSync(() => setOpen(true));
    dialog.showModal();
  };
  const hide = () => dialogRef.current?.close();

  return (
    <>
      <button type="button" className="button" aria-haspopup="dialog" aria-expanded={open} onClick={show}>
        {activeCount === 0 ? "Filters" : `Filters (${activeCount})`}
      </button>
      {/* The browser has no event for a press on the backdrop: it arrives as a click on the dialog itself, whose
          own area is covered by its contents. Esc and the two buttons are the keyboard's way out. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: see above */}
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: see above */}
      <dialog
        ref={dialogRef}
        className="sheet"
        aria-labelledby={titleId}
        // Esc and Android's Back close the dialog without this code; the state follows its own event.
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) hide();
        }}
      >
        {/* Only while open, so a closed panel holds no controls for a test or a screen reader to find. */}
        {open ? (
          <>
            <div className="sheet__head">
              <h2 id={titleId} className="sheet__title">
                Filters
              </h2>
              <button type="button" className="button sheet__close" aria-label="Close filters" onClick={hide}>
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <div className="sheet__body">{children}</div>
            <div className="sheet__foot">
              <p className="visually-hidden" role="status">
                {formatVideoCount(resultCount)}
              </p>
              <button type="button" className="button" onClick={onClearAll}>
                Clear all
              </button>
              <button type="button" className="button button--primary" onClick={hide}>
                {`Show ${formatVideoCount(resultCount)}`}
              </button>
            </div>
          </>
        ) : null}
      </dialog>
    </>
  );
}
