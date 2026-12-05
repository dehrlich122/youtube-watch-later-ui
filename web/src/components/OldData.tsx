import { useEffect, useRef, useState } from "react";
import { downloadText } from "../lib/downloadText";
import { type OldData as OldDataText, readOldData, removeOldData } from "../lib/oldData";
import type { KeyValueStore } from "../lib/storage";
import { TwoStepButton } from "./TwoStepButton";

/** What the browser-only version left in this browser, offered as a download and then removed. Nothing when there is none. */
export function OldData({ store }: { store: KeyValueStore }) {
  const [old, setOld] = useState<OldDataText>(() => readOldData(store));
  // A new object each time, so the same words said twice are still announced and still take focus.
  const [message, setMessage] = useState<{ text: string } | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  if (old.list === null && old.log === null && !message) return null;
  const what = old.list !== null && old.log !== null ? "list and import log" : old.list !== null ? "list" : "import log";
  const them = old.list !== null && old.log !== null ? "them" : "it";
  const day = new Date().toISOString().slice(0, 10);

  const remove = () => {
    const failed = removeOldData(store);
    if (failed === null) setOld({ list: null, log: null });
    setMessage({ text: failed ?? `The old ${what} ${them === "them" ? "were" : "was"} removed from this browser.` });
  };

  return (
    <section className="import__section" aria-labelledby="import-old">
      <h2 id="import-old">From the earlier version</h2>
      {old.list === null && old.log === null ? null : (
        <p>
          This browser still holds {old.list === null ? "an" : "a"} {what} from before sign-in. The app no longer uses {them}. You can save {them} to your computer,
          then remove {them} from this browser.
        </p>
      )}
      {old.list === null ? null : (
        <p>
          <button type="button" className="button" onClick={() => downloadText(`watch-later-old-list-${day}.json`, old.list ?? "", "application/json")}>
            Download the old list
          </button>
        </p>
      )}
      {old.log === null ? null : (
        <p>
          <button type="button" className="button" onClick={() => downloadText(`watch-later-old-import-log-${day}.json`, old.log ?? "", "application/json")}>
            Download the old import log
          </button>
        </p>
      )}
      <p role="status" className="import__status" ref={messageRef} tabIndex={-1}>
        {message?.text}
      </p>
      {old.list === null && old.log === null ? null : (
        <TwoStepButton
          label="Remove them from this browser"
          question="Remove them from this browser?"
          explanation={`They are not used any more and are not on your account. Download ${them} first if you want to keep ${them}.`}
          yes="Yes, remove them"
          keep="Keep them"
          onYes={remove}
        />
      )}
    </section>
  );
}
