import type { Video } from "shared";
import { formatDuration } from "../lib/duration";
import { genreColorVar } from "../lib/genreColor";

export function VideoCard({ video }: { video: Video }) {
  // M2-3: what the card shows for a video with no genre (the block's colour and label; "Other"'s colour stands in
  // for now), no length (the badge is left out for now) and no channel name (the line is empty for now).
  return (
    <article className="card">
      <div className="card__block" style={{ background: `var(${genreColorVar(video.genre ?? "Other")})` }}>
        <span className="card__genre">{video.genre}</span>
        {video.lengthSeconds === undefined ? null : (
          <span className="card__length">{formatDuration(video.lengthSeconds)}</span>
        )}
      </div>
      <h3 className="card__title">{video.title}</h3>
      <p className="card__channel">{video.channelName}</p>
      {video.watched ? <p className="card__watched">Watched</p> : null}
    </article>
  );
}
