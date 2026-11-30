import { formatCountAndTime } from "../lib/totalTime";

interface HeaderProps {
  count: number;
  totalSeconds: number;
  /** True for the sample list: it carries the "Sample data" banner. */
  sample: boolean;
}

export function Header({ count, totalSeconds, sample }: HeaderProps) {
  return (
    <header className="header">
      <h1 className="header__title">Watch Later Organizer</h1>
      {sample ? <p className="banner">Sample data</p> : null}
      <p className="header__totals" aria-live="polite">
        {formatCountAndTime(count, totalSeconds)}
      </p>
    </header>
  );
}
