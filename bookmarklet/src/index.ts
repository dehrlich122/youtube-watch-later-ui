import { parseClockDuration } from "./clock";

// Scaffold only: reports how many video lengths are visible on the current page.
const badges = document.querySelectorAll("ytd-thumbnail-overlay-time-status-renderer");
const lengths = Array.from(badges, (badge) => parseClockDuration(badge.textContent ?? ""));
console.info(`Watch Later export: ${lengths.filter((n) => n !== null).length} lengths found`);
