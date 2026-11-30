import type { ReactNode } from "react";
import type { Page } from "../lib/useHashPage";

interface PageLinkProps {
  to: Page;
  onGo: (page: Page) => void;
  className?: string;
  children: ReactNode;
}

/** A link between the two pages: a real address (so it opens in a new tab, and shows where it goes), followed in place. */
export function PageLink({ to, onGo, className, children }: PageLinkProps) {
  return (
    <a
      className={className}
      href={to === "import" ? "#import" : "."}
      onClick={(event) => {
        // Leave a click with a modifier key (new tab, new window) to the browser.
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onGo(to);
      }}
    >
      {children}
    </a>
  );
}
