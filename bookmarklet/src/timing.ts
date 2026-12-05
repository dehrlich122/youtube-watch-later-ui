/** The clock and the wait, passed in so tests do not wait in real time. */
export interface Clock {
  /** Milliseconds, like `Date.now()`. */
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** How long, once the list is posted, to wait for the app's `received` before offering the copy instead. */
export const RECEIVED_WAIT_MS = 10_000;
