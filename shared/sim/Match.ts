import { DT, GRAVITY } from '../tuning.ts';
import { addArenaColliders } from './arenaColliders.ts';
import { Ball } from './Ball.ts';
import { updateContacts } from './contacts.ts';
import { updateKicking } from './kicking.ts';
import { RAPIER } from './physics.ts';
import { Player } from './Player.ts';
import { updatePossession } from './possession.ts';
import type { GameEvent, Team } from './types.ts';

/**
 * The whole game, without any graphics. The browser runs one of these for offline matches and the
 * server runs one per online room, so both play by exactly the same rules.
 */
export class Match {
  readonly players: Player[];
  readonly ball: Ball;
  /** What happened during the latest step. */
  events: GameEvent[] = [];
  private readonly world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });

  constructor() {
    this.world.timestep = DT;
    addArenaColliders(this.world);
    this.ball = new Ball(this.world);
    // Players 0-2 are the home team, 3-5 the away team.
    this.players = [0, 1, 2, 3, 4, 5].map((id) => new Player(this.world, id, id < 3 ? 0 : 1));
    this.players.forEach((p, i) => p.place(p.team === 0 ? -6 - i * 3 : 6 + (i - 3) * 3, (i % 3) * 4 - 4, p.team === 0 ? Math.PI / 2 : -Math.PI / 2));
  }

  /** Advance the game by one tick (1/60 s). */
  step() {
    const { ball, players } = this;
    this.events = [];
    for (const p of players) p.control(DT, this.events);
    updatePossession(ball, players, DT);
    for (const p of players) updateKicking(p, players, ball, DT, this.events);
    ball.applyDrag(DT);
    this.world.step();
    for (const p of players) p.sync(this.events);
    ball.sync(this.events);
    updateContacts(players, ball, this.events);
    this.checkGoal();
  }

  /** Rapier lives in WebAssembly memory that JavaScript does not clean up by itself. */
  dispose() {
    this.world.free();
  }

  private sinceGoal = Infinity;

  private checkGoal() {
    this.sinceGoal += DT;
    if (this.sinceGoal < 3) return;
    if (this.sinceGoal < Infinity) {
      this.sinceGoal = Infinity;
      this.ball.place(0, 0, 3);
      return;
    }
    const team = this.ball.scoredFor();
    if (team === null) return;
    this.sinceGoal = 0;
    this.events.push({ type: 'goal', team, ...this.creditGoal(team) });
  }

  /** Work out who scored and who set it up. */
  private creditGoal(team: Team) {
    const { touches, lastKick } = this.ball;
    const teamOf = (id: number) => this.players[id].team;
    let scorer: number | null = touches[0] ?? null;
    // A shot that goes in off a defender still belongs to the attacker.
    if (scorer !== null && teamOf(scorer) !== team && lastKick && lastKick.age < 2.5 && teamOf(lastKick.player) === team) {
      scorer = lastKick.player;
    }
    const own = scorer !== null && teamOf(scorer) !== team;
    const helper = own ? undefined : touches.find((id) => id !== scorer);
    const assist = helper !== undefined && teamOf(helper) === team ? helper : null;
    return { scorer, assist, own };
  }
}
