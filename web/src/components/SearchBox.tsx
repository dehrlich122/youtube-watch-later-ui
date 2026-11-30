import type { RefObject } from "react";

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  /** The page keeps this to put the cursor back in the box once the button that was pressed is gone. */
  inputRef: RefObject<HTMLInputElement | null>;
}

export function SearchBox({ value, onChange, inputRef }: SearchBoxProps) {
  return (
    <div className="search">
      <input
        ref={inputRef}
        className="field__control search__input"
        type="search"
        aria-label="Search titles and channels"
        placeholder="Search titles and channels"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value !== "" ? (
        <button
          type="button"
          className="button"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
        >
          Clear search
        </button>
      ) : null}
    </div>
  );
}
