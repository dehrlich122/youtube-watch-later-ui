import type { ActiveFilter } from "../lib/activeFilters";
import type { Filters } from "../lib/library";

interface ActiveFiltersProps {
  filters: ActiveFilter[];
  onRemove: (patch: Partial<Filters>) => void;
  onClearAll: () => void;
}

/** One removable chip per filter that is on, and "Clear all" when there are two or more. Absent when none are. */
export function ActiveFilters({ filters, onRemove, onClearAll }: ActiveFiltersProps) {
  if (filters.length === 0) return null;
  return (
    <fieldset className="active-filters" aria-label="Filters that are on">
      {filters.map((filter) => (
        <span key={filter.key} className="chip chip--tag">
          {filter.colorVar ? <span className="chip__dot" style={{ background: `var(${filter.colorVar})` }} aria-hidden="true" /> : null}
          <span className="chip__name">{filter.label}</span>
          <button type="button" className="chip__remove" aria-label={filter.removeLabel} onClick={() => onRemove(filter.remove)}>
            <span aria-hidden="true">×</span>
          </button>
        </span>
      ))}
      {filters.length >= 2 ? (
        <button type="button" className="active-filters__clear" onClick={onClearAll}>
          Clear all
        </button>
      ) : null}
    </fieldset>
  );
}
