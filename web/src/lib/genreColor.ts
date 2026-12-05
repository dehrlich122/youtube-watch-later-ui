/** The CSS variable that holds a genre's colour, e.g. "Tech & Apps" gives `--genre-tech-apps`. */
export function genreColorVar(genre: string): string {
  return `--genre-${genre
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}
