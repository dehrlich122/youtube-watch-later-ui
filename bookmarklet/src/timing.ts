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
