// Which page the address bar names: "#import" is the Import page, anything else the list. The view state lives in
// the query string, so both can be in one address and the query survives going to the Import page and back.
import { useCallback, useEffect, useState } from "react";

export type Page = "list" | "import";

function readPage(): Page {
  return window.location.hash === "#import" ? "import" : "list";
}

export function useHashPage(): [Page, (page: Page) => void] {
  const [page, setPage] = useState(readPage);
  useEffect(() => {
    // Back and forward, and a hand-edited hash.
    const sync = () => setPage(readPage());
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);
  const go = useCallback((next: Page) => {
    const { pathname, search } = window.location;
    try {
      window.history.pushState(null, "", `${pathname}${search}${next === "import" ? "#import" : ""}`);
    } catch {
      // The address bar misses this step; the page still changes.
    }
    setPage(next);
  }, []);
  return [page, go];
}
