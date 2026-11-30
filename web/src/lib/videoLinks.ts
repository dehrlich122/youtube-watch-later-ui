// Where an imported video lives on YouTube. Public addresses only: no key and no request from the app except the
// browser loading the thumbnail image.

/** The video's page on YouTube. */
export function watchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

/** YouTube's public 320x180 image for the video; it exists for every video. */
export function thumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
}
