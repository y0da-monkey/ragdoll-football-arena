import { DT } from '../tuning.ts';
import type { Match } from '../sim/Match.ts';
import type { Player } from '../sim/Player.ts';
import { Brain } from './Brain.ts';
import type { BallMemory } from './senses.ts';
import { SKILLS, type Difficulty } from './skills.ts';
import { TeamPlan } from './TeamPlan.ts';

const PLAN_EVERY = 12; // ticks
/** A human who has not touched the controls for this long is treated as absent by their teammates. */
const ABSENT_AFTER = 4;

/** Drives every player that has no human behind it. */
export class Bots {
  private readonly brains: Brain[];
  private readonly plans = [new TeamPlan(0), new TeamPlan(1)];
  private readonly memory: BallMemory[] = [];
  private readonly idleFor = [0, 0, 0, 0, 0, 0];
  private readonly reactionTicks: number;
  private tick = 0;

  constructor(private readonly match: Match, difficulty: Difficulty = 'normal', seed = 1) {
    const random = seededRandom(seed);
    this.brains = match.players.map(() => new Brain(SKILLS[difficulty], random));
    this.reactionTicks = Math.round(SKILLS[difficulty].reaction / DT);
  }

  /** Decide the input of the players in `ids`. Call once before every `match.step()`. */
  update(ids: number[]) {
    const { match } = this;
    this.memory.push({ pos: { ...match.ball.pos }, vel: { ...match.ball.vel } });
    if (this.memory.length > this.reactionTicks + 1) this.memory.shift();
    const ball = this.memory[0];

    for (const p of match.players) {
      const { moveX, moveZ, shoot, pass, tackle, jump } = p.input;
      this.idleFor[p.id] = moveX || moveZ || shoot || pass || tackle || jump ? 0 : this.idleFor[p.id] + DT;
    }
    const isHuman = (p: Player) => !ids.includes(p.id);
    const isAbsent = (p: Player) => isHuman(p) && this.idleFor[p.id] > ABSENT_AFTER;
    if (this.tick++ % PLAN_EVERY === 0) {
      for (const plan of this.plans) plan.update(match, (p) => isHuman(p) && !isAbsent(p), isAbsent);
    }

    for (const id of ids) {
      const me = match.players[id];
      const caller = match.players.find((p) => p.team === me.team && p !== me && isHuman(p) && p.input.pass) ?? null;
      const role = this.plans[me.team].roles.get(id) ?? 'support';
      me.input = this.brains[id].think({ match, me, role, ball, caller, dt: DT });
    }
  }
}

/** Mulberry32: a tiny repeatable random generator, so a test match can be replayed exactly. */
function seededRandom(seed: number) {
  let a = seed * 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
