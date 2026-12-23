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

export type KickKind = 'shot' | 'pass';

/** Things that happened during a tick. Sound, effects and the HUD react to these. */
export type GameEvent =
  | { type: 'jump'; player: number }
  | { type: 'land'; player: number; speed: number }
  | ({ type: 'kick'; player: number; kind: KickKind; power: number; target: number | null } & Vec3)
  /** A kick that missed the ball. */
  | { type: 'swing'; player: number }
  | ({ type: 'bounce'; speed: number } & Vec3)
  | { type: 'goal'; team: Team; scorer: number | null; assist: number | null; own: boolean };
