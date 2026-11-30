import { useRef, useState } from "react";
import { formatDuration } from "../lib/duration";
import type { MinutesPick } from "../lib/library";
import { isValidMinutes } from "../lib/viewState";

interface MinutesPickerProps {
  /** The N in "I have N minutes", or null while the picker is not in use. */
  minutes: number | null;
  /** Null when `minutes` is set but nothing fits. */
  pick: MinutesPick | null;
  onSuggest: (minutes: number) => void;
  onAnother: () => void;
  onClear: () => void;
}

export function MinutesPicker({ minutes, pick, onSuggest, onAnother, onClear }: MinutesPickerProps) {
  const [draft, setDraft] = useState(minutes === null ? "" : String(minutes));
  const inputRef = useRef<HTMLInputElement>(null);
  const parsed = Number(draft);
  const valid = isValidMinutes(parsed);

  return (
    <section className="picker" aria-label="I have some minutes">
      <form
        className="picker__form"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onSuggest(parsed);
        }}
      >
        <label className="field field--inline">
          <span className="field__label">I have</span>
          <input
            ref={inputRef}
            className="field__control picker__input"
            type="number"
            min={1}
            inputMode="numeric"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <span className="field__label">minutes</span>
        </label>
        <button type="submit" className="button button--primary" disabled={!valid}>
          Suggest
        </button>
      </form>
      {/* Always in the page, so a screen reader is already watching it when the first suggestion arrives. */}
      <div aria-live="polite">
        {minutes !== null ? (
          <div className="picker__result">
            {pick ? (
              <>
                <p className="picker__title">{pick.video.title}</p>
                {/* M2-3: a pick always has a length (pickForMinutes skips videos without one); a missing channel name leaves "· " leading the line. */}
                <p className="picker__meta">
                  {pick.video.channelName} · {formatDuration(pick.video.lengthSeconds ?? 0)} · {pick.index + 1} of {pick.of}
                </p>
              </>
            ) : (
              <p className="picker__title">Nothing fits in {minutes} minutes with these filters</p>
            )}
            <div className="picker__actions">
              {pick && pick.of > 1 ? (
                <button type="button" className="button" onClick={onAnother}>
                  Another
                </button>
              ) : null}
              <button
                type="button"
                className="button"
                onClick={() => {
                  setDraft("");
                  onClear();
                  inputRef.current?.focus();
                }}
              >
                Clear
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
