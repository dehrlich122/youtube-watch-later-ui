import { type MouseEvent, useState } from "react";
import type { Video, VideoPatch } from "shared";
import { formatDuration } from "../lib/duration";
import { genreColorVar } from "../lib/genreColor";
import { hiddenLabels, hiddenPatch, watchedLabels, watchedPatch } from "../lib/markWords";
import { thumbnailUrl, watchUrl } from "../lib/videoLinks";

interface VideoCardProps {
  video: Video;
  /** True for a video from an imported list: it has a real thumbnail and a page on YouTube. The sample's ids are invented. */
  imported: boolean;
  /** Offered only for the signed-in person's own list: without it the card has no "Watched" and "Hide" buttons. */
  onMark?: (video: Video, patch: VideoPatch, fromKeyboard: boolean) => void;
}

/**
 * One video. A sample card is a coloured block with its genre; an imported card is one link to the video on
 * YouTube, with the real thumbnail in the block (the plain block stands in when the image will not load). A video
 * with no genre has no genre label, no length no badge, and no channel name no channel line.
 */
export function VideoCard({ video, imported, onMark }: VideoCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = imported && !imageFailed;
  const content = (
    <>
      <div
        className={video.genre ? "card__block" : "card__block card__block--plain"}
        style={video.genre ? { background: `var(${genreColorVar(video.genre)})` } : undefined}
      >
        {showImage ? (
          <img
            className="card__thumb"
            src={thumbnailUrl(video.id)}
            alt=""
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
        ) : null}
        {video.genre && !showImage ? <span className="card__genre">{video.genre}</span> : null}
        {video.lengthSeconds === undefined ? null : (
          <span className="card__length">{formatDuration(video.lengthSeconds)}</span>
        )}
      </div>
      <h3 className="card__title">{video.title}</h3>
      {video.channelName === undefined ? null : <p className="card__channel">{video.channelName}</p>}
      {video.watched ? <p className="card__watched">Watched</p> : null}
      {video.hidden && imported ? <p className="card__watched">Hidden</p> : null}
    </>
  );

  if (!imported) return <article className="card">{content}</article>;
  const watched = watchedLabels(video);
  const hidden = hiddenLabels(video);
  // A keyboard press arrives as a click with no pointer (`detail` 0).
  const press = (patch: VideoPatch) => (event: MouseEvent<HTMLButtonElement>) => onMark?.(video, patch, event.detail === 0);
  return (
    <article className={video.hidden ? "card card--linked card--hidden" : "card card--linked"}>
      <a className="card__link" href={watchUrl(video.id)} target="_blank" rel="noopener noreferrer">
        {content}
      </a>
      {onMark ? (
        <div className="card__actions">
          <button type="button" className="card__action" aria-label={watched.name} onClick={press(watchedPatch(video))}>
            {watched.text}
          </button>
          <button type="button" className="card__action" aria-label={hidden.name} onClick={press(hiddenPatch(video))}>
            {hidden.text}
          </button>
        </div>
      ) : null}
    </article>
  );
}
