export type Team = 0 | 1;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** What a player wants to do this tick. Humans, bots and the network all produce this same shape. */
export interface PlayerInput {
  /** Direction to run in, in world space. Longer than 1 counts as 1. */
  moveX: number;
  moveZ: number;
  /** Where the player is looking: yaw from +z towards +x, pitch up from the horizon. Radians. */
  yaw: number;
  pitch: number;
  sprint: boolean;
  jump: boolean;
  shoot: boolean;
  pass: boolean;
  tackle: boolean;
}

export const idleInput = (): PlayerInput => ({
  moveX: 0,
  moveZ: 0,
  yaw: 0,
  pitch: 0,
  sprint: false,
  jump: false,
  shoot: false,
  pass: false,
  tackle: false,
});

export type KickKind = 'shot' | 'pass' | 'poke';

/** `ragdoll` is limp on the floor, `recovering` is climbing back to their feet. */
export type MotionState = 'playing' | 'diving' | 'ragdoll' | 'recovering';

export type FallCause = 'tackle' | 'collision' | 'ball' | 'slip' | 'splat' | 'landing' | 'blast';

/** `kickoff` is the countdown, `goal` the celebration after a goal. */
export type Phase = 'kickoff' | 'playing' | 'goal' | 'ended';

export interface PlayerStats {
  goals: number;
  assists: number;
  /** Opponents floored with a tackle. */
  tackles: number;
  shots: number;
}

/** Things that happened during a tick. Sound, effects and the HUD react to these. */
export type GameEvent =
  | { type: 'jump'; player: number }
  | { type: 'land'; player: number; speed: number }
  | ({ type: 'kick'; player: number; kind: KickKind; power: number; target: number | null } & Vec3)
  /** The ball is brought under control, or pushed along by whoever is dribbling. */
  | ({ type: 'touch'; player: number; speed: number } & Vec3)
  /** A kick that missed the ball. */
  | { type: 'swing'; player: number }
  | ({ type: 'bounce'; speed: number } & Vec3)
  | { type: 'dive'; player: number }
  /** Two players bumped without falling. (nx, nz) points from a to b. */
  | { type: 'bump'; a: number; b: number; speed: number; nx: number; nz: number }
  | ({ type: 'knockdown'; player: number; by: number | null; cause: FallCause } & Vec3)
  /** A limp body hitting something. */
  | ({ type: 'thud'; player: number; speed: number } & Vec3)
  | { type: 'getup'; player: number }
  | { type: 'kickoff' }
  | { type: 'goldengoal' }
  | { type: 'fulltime'; winner: Team | null }
  | { type: 'goal'; team: Team; scorer: number | null; assist: number | null; own: boolean };
