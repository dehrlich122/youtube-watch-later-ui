import { formatCountAndTime } from "../lib/totalTime";
import type { Page } from "../lib/useHashPage";
import { PageLink } from "./PageLink";

interface HeaderProps {
  count: number;
  totalSeconds: number;
  /** True for the sample list: it carries the "Sample data" banner. */
  sample: boolean;
  onGo: (page: Page) => void;
}

export function Header({ count, totalSeconds, sample, onGo }: HeaderProps) {
  return (
    <header className="header">
      <h1 className="header__title">Watch Later Organizer</h1>
      {sample ? <p className="banner">Sample data</p> : null}
      <PageLink to="import" onGo={onGo} className="header__link">
        Import
      </PageLink>
      <p className="header__totals" aria-live="polite">
        {formatCountAndTime(count, totalSeconds)}
      </p>
    </header>
  );
}
