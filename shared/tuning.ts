/**
 * Every number that shapes how the game feels, in one place.
 *
 * This is the best file to experiment with: change a value, save, and the dev server reloads.
 * Units are metres, seconds and metres per second. The online server uses this same file, so
 * redeploy the server and the client together after changing it.
 */

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

/** Home (team 0) defends the goal at -x and attacks +x. Away (team 1) does the opposite. */
export const ARENA = {
  halfLength: 19,
  halfWidth: 12,
  /** Corners are cut at 45 degrees so the ball never gets stuck in them. */
  cornerCut: 3,
  /** Invisible net ceiling. */
  ceiling: 10,
  goalHalfWidth: 2.7,
  goalHeight: 2.6,
  goalDepth: 2,
};
