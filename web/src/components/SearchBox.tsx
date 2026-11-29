interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
}

export function SearchBox({ value, onChange }: SearchBoxProps) {
  return (
    <div className="search">
      <input
        className="search__input"
        type="search"
        aria-label="Search titles and channels"
        placeholder="Search titles and channels"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value !== "" ? (
        <button type="button" className="button" onClick={() => onChange("")}>
          Clear search
        </button>
      ) : null}
    </div>
  );
}
