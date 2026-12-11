/** A total running time for headings: "61 h 20 m", or "45 m" under an hour. Rounded to the nearest minute. */
export function formatTotalTime(totalSeconds: number): string {
  const minutes = Math.round(Math.max(0, totalSeconds) / 60);
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes} m` : `${hours} h ${minutes % 60} m`;
}

/** "1 video" or "37 videos" (no thousands separator). */
export function formatVideoCount(count: number): string {
  return `${count} ${count === 1 ? "video" : "videos"}`;
}

/** "1 video · 10 m" or "120 videos · 61 h 20 m". */
export function formatCountAndTime(count: number, totalSeconds: number): string {
  return `${formatVideoCount(count)} · ${formatTotalTime(totalSeconds)}`;
}
