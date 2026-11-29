/**
 * Converts the length YouTube prints on a thumbnail (`4:05`, `1:02:03`) to seconds.
 * Returns null for badges that are not a length, such as `LIVE` or `SHORTS`.
 */
export function parseClockDuration(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+(?::\d{2}){1,2}$/.test(trimmed)) return null;
  return trimmed.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}
