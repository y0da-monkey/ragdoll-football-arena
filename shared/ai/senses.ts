import { ARENA, BALL, GRAVITY, PLAYER } from '../tuning.ts';
import type { Player } from '../sim/Player.ts';
import type { Vec3 } from '../sim/types.ts';

/** The ball as a bot remembers it: position and velocity a moment ago. */
export interface BallMemory {
  pos: Vec3;
  vel: Vec3;
}

export interface Spot {
  x: number;
  z: number;
}

export const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Where the ball will be in `t` seconds if nobody touches it. Bounces off the side walls once. */
export function predictBall(ball: BallMemory, t: number): Vec3 {
  const drag = ball.pos.y < 0.8 ? BALL.rollDrag : BALL.airDrag;
  const travel = (1 - Math.exp(-drag * t)) / drag;
  const bounce = (v: number, limit: number) => (Math.abs(v) > limit ? Math.sign(v) * limit * 2 - v : v);
  return {
    x: bounce(ball.pos.x + ball.vel.x * travel, ARENA.halfLength - BALL.radius),
    y: Math.max(BALL.radius, ball.pos.y + ball.vel.y * t + 0.5 * GRAVITY * BALL.gravityScale * t * t),
    z: bounce(ball.pos.z + ball.vel.z * travel, ARENA.halfWidth - BALL.radius),
  };
}

/** The earliest moment a player could get a foot on the ball, and where that would be. */
export function interception(p: Player, ball: BallMemory): Spot & { time: number } {
  for (let t = 0; t < 3; t += 0.1) {
    const b = predictBall(ball, t);
    if (b.y < 1.7 && distance(p.pos, b) < PLAYER.sprintSpeed * 0.92 * t + 0.8) return { x: b.x, z: b.z, time: t };
  }
  const b = predictBall(ball, 1.5);
  return { x: b.x, z: b.z, time: 3 + distance(p.pos, b) / PLAYER.sprintSpeed };
}

/** How much room there is along a straight line: the distance from it to the nearest opponent. */
export function laneWidth(from: Spot, to: Spot, foes: Player[]) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz) || 1;
  let width = 6;
  for (const foe of foes) {
    if (foe.limp) continue;
    const along = ((foe.pos.x - from.x) * dx + (foe.pos.z - from.z) * dz) / length;
    if (along < 0.2 || along > length + 0.5) continue;
    const off = Math.abs((foe.pos.x - from.x) * dz - (foe.pos.z - from.z) * dx) / length;
    width = Math.min(width, off);
  }
  return width;
}

export const nearestDistance = (to: Spot, players: Player[]) =>
  players.reduce((best, p) => (p.limp ? best : Math.min(best, distance(p.pos, to))), 20);
