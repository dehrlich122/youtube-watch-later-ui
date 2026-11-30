// The stored list and import log, held for the page: loaded once from the store, then changed by an import or a
// forget. All the work is in receiveImport.ts and storage.ts; this keeps what they say in state.
import { useCallback, useState } from "react";
import type { Library } from "shared";
import type { ImportVia } from "./import";
import { emptyImportLog, type ImportLog, loadImportLog } from "./importLog";
import { type ReceiveOutcome, receiveImport, receivePastedText } from "./receiveImport";
import { forgetLibrary, type KeyValueStore, loadLibrary } from "./storage";

export interface LibraryState {
  /** The stored list; null when nothing is stored or it could not be read (then the app shows the sample). */
  library: Library | null;
  /** Why a stored list could not be read, when that is the case. */
  unreadable: string | null;
  log: ImportLog;
  /** Takes a list from the tab (any value; it is checked) and keeps it. */
  receive: (value: unknown, via: ImportVia) => ReceiveOutcome;
  /** Takes the paste box's text. */
  receiveText: (text: string) => ReceiveOutcome;
  /** Removes the stored list (the log stays). Returns a message when the browser would not, else null. */
  forget: () => string | null;
}

/** `window.localStorage`; a store that refuses everything when the browser will not even give it out. */
export function browserStore(): KeyValueStore {
  try {
    return window.localStorage;
  } catch {
    const blocked = () => {
      throw new Error("storage is blocked");
    };
    return { getItem: blocked, setItem: blocked, removeItem: blocked };
  }
}

export function useLibrary(store: KeyValueStore): LibraryState {
  const [loaded, setLoaded] = useState(() => loadLibrary(store));
  const [log, setLog] = useState<ImportLog>(() => {
    const stored = loadImportLog(store);
    return stored.status === "ok" ? stored.value : emptyImportLog();
  });

  const keep = useCallback((outcome: ReceiveOutcome) => {
    if (!outcome.ok) return outcome;
    setLoaded({ status: "ok", value: outcome.library });
    if (outcome.logSaved) setLog(outcome.log);
    return outcome;
  }, []);
  const receive = useCallback(
    (value: unknown, via: ImportVia) => keep(receiveImport(value, via, store, new Date().toISOString())),
    [store, keep],
  );
  const receiveText = useCallback(
    (text: string) => keep(receivePastedText(text, store, new Date().toISOString())),
    [store, keep],
  );
  const forget = useCallback(() => {
    try {
      forgetLibrary(store);
    } catch {
      return "The browser would not let the list be removed (its storage is blocked).";
    }
    setLoaded({ status: "empty" });
    return null;
  }, [store]);

  return {
    library: loaded.status === "ok" ? loaded.value : null,
    unreadable: loaded.status === "unreadable" ? loaded.reason : null,
    log,
    receive,
    receiveText,
    forget,
  };
}
