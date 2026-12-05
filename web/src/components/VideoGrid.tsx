import type { ComponentProps } from "react";
import type { VideoGroup } from "../lib/library";
import { formatCountAndTime } from "../lib/totalTime";
import { VideoCard } from "./VideoCard";

interface VideoGridProps {
  groups: VideoGroup[];
  /** False for the "None" grouping: one grid and no section title. */
  titled: boolean;
  /** Whether the list is an imported one (cards link to YouTube) rather than the sample. */
  imported: boolean;
  onMark?: ComponentProps<typeof VideoCard>["onMark"];
}

export function VideoGrid({ groups, titled, imported, onMark }: VideoGridProps) {
  return (
    <div className="sections">
      {groups.map((group) => (
        <section key={group.key} aria-label={titled ? undefined : "Videos"}>
          {titled ? (
            <h2 className="section__title">
              <span className="section__name">{group.label}</span>
              <span className="section__totals">{formatCountAndTime(group.count, group.totalSeconds)}</span>
            </h2>
          ) : null}
          <div className="grid">
            {group.videos.map((video) => (
              <VideoCard key={video.id} video={video} imported={imported} onMark={onMark} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
