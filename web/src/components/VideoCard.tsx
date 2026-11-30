import type { Video } from "shared";
import { formatDuration } from "../lib/duration";
import { genreColorVar } from "../lib/genreColor";

export function VideoCard({ video }: { video: Video }) {
  return (
    <article className="card">
      <div className="card__block" style={{ background: `var(${genreColorVar(video.genre)})` }}>
        <span className="card__genre">{video.genre}</span>
        <span className="card__length">{formatDuration(video.lengthSeconds)}</span>
      </div>
      <h3 className="card__title">{video.title}</h3>
      <p className="card__channel">{video.channelName}</p>
      {video.watched ? <p className="card__watched">Watched</p> : null}
    </article>
  );
}
