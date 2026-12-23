import type { Match } from '../sim/Match.ts';
import type { Player } from '../sim/Player.ts';
import type { Team } from '../sim/types.ts';
import { distance, interception } from './senses.ts';
import { ARENA } from '../tuning.ts';

/** `chase` goes for the ball (or has it), `support` gets open or marks, `anchor` guards the goal. */
export type Role = 'chase' | 'support' | 'anchor';

/** Shares out the jobs within a team a few times per second, so bots never all run after the ball. */
export class TeamPlan {
  readonly roles = new Map<number, Role>();
  private anchor = -1;
  private chaser = -1;

  constructor(private readonly team: Team) {}

  /** `isActiveHuman` players choose for themselves; the bots fit in around them. */
  update(match: Match, isActiveHuman: (p: Player) => boolean, isAbsent: (p: Player) => boolean) {
    const mates = match.players.filter((p) => p.team === this.team);
    const ownGoal = { x: this.team === 0 ? -ARENA.halfLength : ARENA.halfLength, z: 0 };

    const eagerness = (p: Player) => {
      let time = interception(p, match.ball).time;
      if (p.limp) time += 1;
      if (isAbsent(p)) time += 5;
      if (isActiveHuman(p)) time -= 0.4; // let people play
      if (p.id === this.chaser) time -= 0.3; // no dithering between two equally close bots
      return time;
    };
    const owner = mates.find((p) => p.id === match.ball.owner);
    this.chaser = (owner ?? mates.reduce((a, b) => (eagerness(a) <= eagerness(b) ? a : b))).id;

    const rest = mates.filter((p) => p.id !== this.chaser);
    const depth = (p: Player) => distance(p.pos, ownGoal) - (p.id === this.anchor ? 2.5 : 0) + (isActiveHuman(p) ? 6 : 0);
    this.anchor = rest.reduce((a, b) => (depth(a) <= depth(b) ? a : b)).id;

    for (const p of mates) this.roles.set(p.id, p.id === this.chaser ? 'chase' : p.id === this.anchor ? 'anchor' : 'support');
  }
}
