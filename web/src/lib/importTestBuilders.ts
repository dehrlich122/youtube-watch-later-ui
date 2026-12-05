// Builders for the site's import, storage and import-log tests. The pure ones live in shared, beside the merge they
// were written for, and are passed on from there so there is one copy; the store that refuses everything is the
// browser's own. Every video here is invented.
import type { KeyValueStore } from "./storage";

export { deepFreeze, libraryOf, payloadOf, storedVideo, T0, T1, T2 } from "../../../shared/src/importTestBuilders";

/** A store that refuses everything, as a browser with storage blocked or a full quota does. */
export const refusingStore: KeyValueStore = {
  getItem() {
    throw new Error("storage is blocked");
  },
  setItem() {
    throw new Error("quota is full");
  },
  removeItem() {
    throw new Error("storage is blocked");
  },
};
