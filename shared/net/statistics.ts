/**
 * What gets counted for the statistics page. It is always "one more of these" and never who, so there is
 * nothing in it about anybody in particular. docs/ANALYTICS.md explains what each number means.
 */

/** Reported by browsers, because the server cannot see them. */
export const BROWSER_COUNTERS = ['visitors', 'newVisitors', 'players', 'newPlayers', 'cameBack', 'sessions', 'aiStarted', 'aiFinished'] as const;
/** Online matches happen on the server, so it counts them itself. */
export const SERVER_COUNTERS = ['onlineStarted', 'onlineFinished', 'onlineJoins'] as const;

export type BrowserCounter = (typeof BROWSER_COUNTERS)[number];
export type Counter = BrowserCounter | (typeof SERVER_COUNTERS)[number];
export type Count = (what: Counter) => void;

export interface Statistics {
  /** False when the server has nowhere to keep the numbers. They then start again whenever it restarts. */
  saved: boolean;
  days: Record<string, Partial<Record<Counter, number>>>;
}

/** Days are counted in UTC everywhere, so that browsers and the server agree on which one it is. */
export const utcDay = () => new Date().toISOString().slice(0, 10);
