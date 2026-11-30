import { useRef, useState } from "react";
import { formatDuration } from "../lib/duration";
import type { MinutesPick } from "../lib/library";
import { watchUrl } from "../lib/videoLinks";
import { isValidMinutes } from "../lib/viewState";

interface MinutesPickerProps {
  /** The N in "I have N minutes", or null while the picker is not in use. */
  minutes: number | null;
  /** Null when `minutes` is set but nothing fits. */
  pick: MinutesPick | null;
  /** True for an imported list: the suggested title links to the video on YouTube, as its card does. */
  imported: boolean;
  onSuggest: (minutes: number) => void;
  onAnother: () => void;
  onClear: () => void;
}

export function MinutesPicker({ minutes, pick, imported, onSuggest, onAnother, onClear }: MinutesPickerProps) {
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
                <p className="picker__title">
                  {imported ? (
                    <a href={watchUrl(pick.video.id)} target="_blank" rel="noopener noreferrer">
                      {pick.video.title}
                    </a>
                  ) : (
                    pick.video.title
                  )}
                </p>
                <p className="picker__meta">{pickDetails(pick)}</p>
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

/** Channel (when there is one), length and place among the candidates, joined by " · ". */
function pickDetails({ video, index, of }: MinutesPick): string {
  const length = video.lengthSeconds === undefined ? undefined : formatDuration(video.lengthSeconds);
  return [video.channelName, length, `${index + 1} of ${of}`].filter((part) => part !== undefined).join(" · ");
}
