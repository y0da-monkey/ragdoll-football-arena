import { DT, GRAVITY } from '../tuning.ts';
import { addArenaColliders } from './arenaColliders.ts';
import { RAPIER } from './physics.ts';
import { Player } from './Player.ts';
import type { GameEvent } from './types.ts';

/**
 * The whole game, without any graphics. The browser runs one of these for offline matches and the
 * server runs one per online room, so both play by exactly the same rules.
 */
export class Match {
  readonly players: Player[];
  /** What happened during the latest step. */
  events: GameEvent[] = [];
  private readonly world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });

  constructor() {
    this.world.timestep = DT;
    addArenaColliders(this.world);
    // Players 0-2 are the home team, 3-5 the away team.
    this.players = [0, 1, 2, 3, 4, 5].map((id) => new Player(this.world, id, id < 3 ? 0 : 1));
    this.players.forEach((p, i) => p.place(p.team === 0 ? -6 - i * 3 : 6 + (i - 3) * 3, (i % 3) * 4 - 4, p.team === 0 ? Math.PI / 2 : -Math.PI / 2));
  }

  /** Advance the game by one tick (1/60 s). */
  step() {
    this.events = [];
    for (const p of this.players) p.control(DT, this.events);
    this.world.step();
    for (const p of this.players) p.sync();
  }

  /** Rapier lives in WebAssembly memory that JavaScript does not clean up by itself. */
  dispose() {
    this.world.free();
  }
}
