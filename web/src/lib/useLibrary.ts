// The stored list and import log, held for the page: loaded from the store, then changed by an import, a forget, or
// another tab's write (the bookmarklet opens a new tab, so the tab that was already open must follow it). All the
// work is in receiveImport.ts and storage.ts; this keeps what they say in state.
import { useCallback, useEffect, useState } from "react";
import type { Library } from "shared";
import type { ImportVia } from "./import";
import { clearImportLog, emptyImportLog, IMPORT_LOG_STORAGE_KEY, type ImportLog, loadImportLog } from "./importLog";
import { type ReceiveOutcome, receiveImport, receivePastedText } from "./receiveImport";
import { forgetLibrary, type KeyValueStore, LIBRARY_STORAGE_KEY, loadLibrary } from "./storage";

export interface LibraryState {
  /** The stored list; null when nothing is stored or it could not be read (then the app shows the sample). */
  library: Library | null;
  /** Why a stored list could not be read, when that is the case. */
  unreadable: string | null;
  /** The stored log; empty when there is none or it could not be read (see `logProblem`). */
  log: ImportLog;
  /** Why the stored log could not be read, with its text as stored (null when the browser would not give it out). */
  logProblem: { reason: string; text: string | null } | null;
  /** Takes a list from the tab (any value; it is checked) and keeps it. */
  receive: (value: unknown, via: ImportVia) => ReceiveOutcome;
  /** Takes the paste box's text. */
  receiveText: (text: string) => ReceiveOutcome;
  /** Removes the stored list (the log stays). Returns a message when the browser would not, else null. */
  forget: () => string | null;
  /** Removes the stored log that could not be read, so imports are logged again. Returns a message when the browser would not, else null. */
  startNewLog: () => string | null;
}

type LogState = Pick<LibraryState, "log" | "logProblem">;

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

/** The stored log for the page. One that cannot be read stays in the store, and its text is kept to offer for download. */
function readLog(store: KeyValueStore): LogState {
  const stored = loadImportLog(store);
  if (stored.status === "ok") return { log: stored.value, logProblem: null };
  if (stored.status === "empty") return { log: emptyImportLog(), logProblem: null };
  let text: string | null = null;
  try {
    text = store.getItem(IMPORT_LOG_STORAGE_KEY);
  } catch {
    // The browser would not give it out; the reason says so.
  }
  return { log: emptyImportLog(), logProblem: { reason: stored.reason, text } };
}

export function useLibrary(store: KeyValueStore): LibraryState {
  const [loaded, setLoaded] = useState(() => loadLibrary(store));
  const [logState, setLogState] = useState(() => readLog(store));

  // Another tab imported, forgot or cleared: read again what it changed. A null key is the whole store cleared.
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key === null || event.key === LIBRARY_STORAGE_KEY) setLoaded(loadLibrary(store));
      if (event.key === null || event.key === IMPORT_LOG_STORAGE_KEY) setLogState(readLog(store));
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [store]);

  const keep = useCallback((outcome: ReceiveOutcome) => {
    if (!outcome.ok) return outcome;
    setLoaded({ status: "ok", value: outcome.library });
    if (outcome.logSaved) setLogState({ log: outcome.log, logProblem: null });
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
  const startNewLog = useCallback(() => {
    try {
      clearImportLog(store);
    } catch {
      return "The browser would not let the import log be removed (its storage is blocked).";
    }
    setLogState({ log: emptyImportLog(), logProblem: null });
    return null;
  }, [store]);

  return {
    library: loaded.status === "ok" ? loaded.value : null,
    unreadable: loaded.status === "unreadable" ? loaded.reason : null,
    log: logState.log,
    logProblem: logState.logProblem,
    receive,
    receiveText,
    forget,
    startNewLog,
  };
}
