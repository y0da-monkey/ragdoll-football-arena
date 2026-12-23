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

export const GRAVITY = -21;

export const PLAYER = {
  radius: 0.4,
  /** Total standing height of the collision capsule. */
  height: 1.7,
  mass: 60,
  jogSpeed: 6.2,
  sprintSpeed: 8.8,
  /** How hard the feet grip: higher means snappier starts and less sliding on stops. */
  acceleration: 55,
  braking: 60,
  airControl: 16,
  jumpSpeed: 7.2,
  /** Grace periods that make jumping forgiving: just after leaving the ground, and just before landing. */
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  /** Radians per second. Sprinting players turn wider. */
  turnSpeed: 15,
  sprintTurnSpeed: 9.5,
};
