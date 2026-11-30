/** The page the bookmarklet works on, as the payload names it: path and `?list=WL` only. */
export const WATCH_LATER_PAGE_PATH = "/playlist?list=WL";

/** True only on https://www.youtube.com/playlist with `list=WL`; any other address, or anything unparseable, is false. */
export function isWatchLaterPage(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  return url.origin === "https://www.youtube.com" && url.pathname === "/playlist" && url.searchParams.get("list") === "WL";
}
