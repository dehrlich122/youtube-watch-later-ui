// What the browser-only version (M2) left in local storage: its list and its import log. The app no longer uses them
// (M3 decision 3 a): they are offered as a download, then removed. The text is never parsed here, only handed on as
// stored; it is the owner's viewing data and goes nowhere but into a file the person saves.
import type { KeyValueStore } from "./storage";

/** The local-storage key the M2 list was kept under. */
export const OLD_LIST_KEY = "wlo.library";

/** The local-storage key the M2 import log was kept under. */
export const OLD_LOG_KEY = "wlo.importLog";

/** The old list and the old import log, each as the text stored or null when it is not there. */
export interface OldData {
  list: string | null;
  log: string | null;
}

function readKey(store: KeyValueStore, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

/** The text stored under each old key, as stored; null for a key that is empty or that the browser would not read. */
export function readOldData(store: KeyValueStore): OldData {
  return { list: readKey(store, OLD_LIST_KEY), log: readKey(store, OLD_LOG_KEY) };
}

/** Removes both old keys and leaves every other key alone. A message for the person when the browser would not, else null. */
export function removeOldData(store: KeyValueStore): string | null {
  try {
    store.removeItem(OLD_LIST_KEY);
    store.removeItem(OLD_LOG_KEY);
    return null;
  } catch {
    return "The browser would not let them be removed, so they are still there. Your list on your account is not affected.";
  }
}
