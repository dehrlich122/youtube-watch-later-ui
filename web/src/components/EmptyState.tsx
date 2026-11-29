export function EmptyState({ onClear }: { onClear: () => void }) {
  return (
    <div className="empty">
      <p className="empty__message">Nothing matches these filters</p>
      <button type="button" className="button" onClick={onClear}>
        Clear filters
      </button>
    </div>
  );
}
