import { TICK_RATE } from '../shared/tuning.ts';
import type { Match } from '../shared/sim/Match.ts';

/** Run the match for some seconds. `each` runs before every tick, for example to steer a player. */
export function run(match: Match, seconds: number, each?: (tick: number) => void) {
  for (let t = 0; t < Math.round(seconds * TICK_RATE); t++) {
    each?.(t);
    match.step();
  }
}

export const speedOf = (p: { vel: { x: number; z: number } }) => Math.hypot(p.vel.x, p.vel.z);
