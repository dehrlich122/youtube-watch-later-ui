interface ChipOption<T extends string> {
  value: T;
  label: string;
  count: number;
  /** A CSS variable name such as `--genre-music`; shows a colour dot on the chip. */
  colorVar?: string;
}

interface ChipRowProps<T extends string> {
  label: string;
  /** Text of the chip that clears the row: "All" or "Any". */
  allLabel: string;
  options: ChipOption<T>[];
  selected: T[];
  onChange: (selected: T[]) => void;
}

/** A labelled row of toggle chips, several of which can be on at once. Used for genres and lengths. */
export function ChipRow<T extends string>({ label, allLabel, options, selected, onChange }: ChipRowProps<T>) {
  const toggle = (value: T) =>
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  return (
    <fieldset className="chip-row">
      <legend className="chip-row__label">{label}</legend>
      <div className="chip-row__chips">
        <button type="button" className="chip" aria-pressed={selected.length === 0} onClick={() => onChange([])}>
          {allLabel}
        </button>
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            className={option.count === 0 ? "chip chip--empty" : "chip"}
            aria-pressed={selected.includes(option.value)}
            onClick={() => toggle(option.value)}
          >
            {option.colorVar ? (
              <span className="chip__dot" style={{ background: `var(${option.colorVar})` }} aria-hidden="true" />
            ) : null}
            {option.label}
            <span className="chip__count">{option.count}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
