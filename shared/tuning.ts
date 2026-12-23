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

export const BALL = {
  radius: 0.4,
  mass: 0.9,
  /** Slightly floaty, so lobs hang in the air long enough to chase. */
  gravityScale: 0.9,
  airDrag: 0.06,
  /** Extra slowdown while rolling on the mat. */
  rollDrag: 0.55,
  spinDrag: 0.8,
  maxSpeed: 32,
};

export const DRIBBLE = {
  /** The ball has to be this close to the feet to be under control. */
  radius: 1.4,
  /** A ball coming in faster than this (relative to the player) just bounces off. */
  maxRelativeSpeed: 10,
  /** How strongly a player can nudge the ball back in front of them, in m/s^2. */
  touch: 55,
  /** Much looser at a sprint: going fast means giving up close control. */
  sprintTouch: 15,
  /** How far in front of the player the ball is kept: tight at a jog, a big touch ahead at a sprint. */
  lead: 0.9,
  sprintLead: 1.2,
  /** Kept at the right foot, where the shoulder camera can see it. */
  side: 0.22,
};

export const KICK = {
  /** How far away the ball may be, measured from the player's body. */
  reach: 1.45,
  cooldown: 0.3,
  /** A click slightly before the ball arrives still counts. */
  buffer: 0.2,
  /** Hold the button this long for a full-power shot. */
  chargeTime: 0.75,
  minSpeed: 12,
  maxSpeed: 27,
  /** Upwards angle of a weak and a full-power shot when looking straight ahead (radians). */
  minLoft: 0.04,
  maxLoft: 0.15,
  /** The camera's resting pitch. Looking higher than this lifts the ball, looking lower keeps it down. */
  levelPitch: -0.24,
  pitchToLoft: 0.95,
  /** Moving while charging is a little slower. */
  chargeSlowdown: 0.72,
};

export const PASS = {
  /** Teammates within this angle of where you look can be picked as the target (radians). */
  cone: 0.85,
  minSpeed: 8,
  maxSpeed: 20,
  loft: 0.03,
};

export const TACKLE = {
  /** A tackle is a full-length dive: fast, committed, and you end up on the floor either way. */
  speed: 11.5,
  lift: 2.6,
  duration: 0.42,
  cooldown: 2,
  /** How close the dive has to get to an opponent, and to the ball. */
  reach: 0.95,
  ballReach: 1.2,
  /** Time spent on the floor afterwards. Missing hurts much more than hitting. */
  downAfterHit: 0.45,
  downAfterMiss: 1.15,
  /** What the victim gets: shoved along, flipped up in the air. */
  shove: 6.5,
  victimLift: 4.6,
};

export const RAGDOLL = {
  /** Closing speed at which two players knock each other over. A sprinter meeting a jogger head-on reaches 15. */
  collisionSpeed: 9.5,
  /** Teammates have to hit each other harder than that before anyone falls. */
  teammateFactor: 1.35,
  /** Players in the air have no footing and go down more easily. */
  airborneFactor: 0.6,
  /** A gentler knock than this is not even noticed; in between, players just wobble. */
  bumpSpeed: 5,
  /** Ball speed that floors whoever is standing in the way. */
  ballSpeed: 18,
  /** Falling faster than this ends in a heap instead of a landing. */
  landingSpeed: 10.5,
  /** Flying into a wall faster than this. */
  splatSpeed: 7.5,
  /** Shortest and longest time on the floor. In between, getting up waits until the doll stops tumbling. */
  minDown: 0.7,
  maxDown: 1.9,
  settleSpeed: 1.6,
  /** Getting back on their feet: already steerable, but slower. */
  recoverTime: 0.38,
  recoverSpeedFactor: 0.55,
  /** After getting up, nobody can knock you over again for a moment. */
  immunity: 0.9,
};

export const MATCH = {
  /** Seconds. The menus offer a few choices; this is the default. */
  duration: 180,
  kickoffCountdown: 3,
  celebration: 3.6,
  /** If scores are level, the next goal wins. After this long it is a draw. */
  goldenGoal: 90,
  /** Everyone standing this close to the net when a goal goes in gets blown off their feet. */
  blastRadius: 5.5,
  blastPush: 7,
  blastLift: 5.5,
};
