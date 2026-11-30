import { formatCountAndTime } from "../lib/totalTime";

interface HeaderProps {
  count: number;
  totalSeconds: number;
}

export function Header({ count, totalSeconds }: HeaderProps) {
  return (
    <header className="header">
      <h1 className="header__title">Watch Later Organizer</h1>
      <p className="banner">Sample data</p>
      <p className="header__totals" aria-live="polite">
        {formatCountAndTime(count, totalSeconds)}
      </p>
    </header>
  );
}
