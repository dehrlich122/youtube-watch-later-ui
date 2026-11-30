import type { Video } from "shared";

interface ChannelChipsProps {
  channelIds: string[];
  /** Where the channel names come from; an id that matches no video is shown as the id itself. */
  videos: Video[];
  onRemove: (channelId: string) => void;
}

/** One removable chip per channel the list is narrowed to (set through `?channel=` in the address bar). */
export function ChannelChips({ channelIds, videos, onRemove }: ChannelChipsProps) {
  if (channelIds.length === 0) return null;
  return (
    <div className="chip-row__chips">
      {channelIds.map((id) => {
        const name = videos.find((video) => video.channelId === id)?.channelName ?? id;
        return (
          <span key={id} className="chip chip--tag">
            <span className="chip__name">Channel: {name}</span>
            <button
              type="button"
              className="chip__remove"
              aria-label={`Remove channel filter ${name}`}
              onClick={() => onRemove(id)}
            >
              <span aria-hidden="true">×</span>
            </button>
          </span>
        );
      })}
    </div>
  );
}
