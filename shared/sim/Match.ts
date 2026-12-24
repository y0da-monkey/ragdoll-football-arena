import { DT, GRAVITY, MATCH } from '../tuning.ts';
import { addArenaColliders } from './arenaColliders.ts';
import { Ball } from './Ball.ts';
import { updateContacts } from './contacts.ts';
import { updateKicking } from './kicking.ts';
import { RAPIER } from './physics.ts';
import { Player } from './Player.ts';
import { updatePossession } from './possession.ts';
import { idleInput, type GameEvent, type Phase, type PlayerStats, type Team } from './types.ts';

/** Kick-off spots for the home team; the away team gets the mirror image. */
const LINE_UP = [
  { x: -5.2, z: 0 },
  { x: -10, z: 5.5 },
  { x: -14, z: -3 },
];
/** The team that conceded starts this much closer to the ball. */
const HEAD_START = 1.4;

/**
 * The whole game, without any graphics. The browser runs one of these for offline matches and the
 * server runs one per online room, so both play by exactly the same rules.
 */
export class Match {
  readonly players: Player[];
  readonly ball: Ball;
  /** What happened during the latest step. */
  events: GameEvent[] = [];

  phase: Phase = 'kickoff';
  /** Seconds since the current phase started. */
  phaseTime = 0;
  /** Seconds left to play. */
  clock: number;
  score: [number, number] = [0, 0];
  /** Time ran out with the scores level: the next goal decides it. */
  goldenGoal = false;
  /** Set when the match has ended. Null means a draw. */
  winner: Team | null = null;
  stats: PlayerStats[] = [];

  private readonly world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  readonly duration: number;
  private readonly predicted: boolean;
  private kickoffs = 0;
  private concededBy: Team | null = null;

  /**
   * `predicted` is for online clients: such a match runs ahead of the server so that controls feel
   * instant, but it never decides goals, falls or the result.
   */
  constructor(options: { duration?: number; predicted?: boolean } = {}) {
    this.duration = options.duration ?? MATCH.duration;
    this.predicted = options.predicted ?? false;
    this.clock = this.duration;
    this.world.timestep = DT;
    // Half the default. Dolls stay in one piece all the same, and a server can run far more matches.
    this.world.numSolverIterations = 2;
    addArenaColliders(this.world);
    this.ball = new Ball(this.world);
    // Players 0-2 are the home team, 3-5 the away team.
    this.players = [0, 1, 2, 3, 4, 5].map((id) => new Player(this.world, id, id < 3 ? 0 : 1, this.predicted));
    this.restart();
  }

  /** Start from nil-nil. */
  restart() {
    this.score = [0, 0];
    this.clock = this.duration;
    this.goldenGoal = false;
    this.winner = null;
    this.stats = this.players.map(() => ({ goals: 0, assists: 0, tackles: 0, shots: 0 }));
    this.kickoffs = 0;
    this.lineUp(null);
  }

  /** End the countdown and let everyone go. */
  startPlay() {
    this.enter('playing');
    this.events.push({ type: 'kickoff' });
  }

  /** Advance the game by one tick (1/60 s). */
  step() {
    const { ball, players } = this;
    this.events = [];
    this.updatePhase();

    const frozen = this.phase === 'kickoff' || this.phase === 'ended';
    for (const p of players) {
      if (frozen) p.input = { ...idleInput(), yaw: p.input.yaw, pitch: p.input.pitch };
      p.control(DT, this.events);
    }
    updatePossession(ball, players, DT, this.events);
    for (const p of players) updateKicking(p, players, ball, DT, this.events);
    ball.applyDrag(DT);
    this.world.step();
    for (const p of players) p.sync(this.events);
    ball.sync(this.events);
    updateContacts(players, ball, this.events, this.predicted);
    if (this.predicted) return;
    if (this.phase === 'playing') this.checkGoal();
    this.keepStats();
  }

  /** Rapier lives in WebAssembly memory that JavaScript does not clean up by itself. */
  dispose() {
    this.world.free();
  }

  private enter(phase: Phase) {
    this.phase = phase;
    this.phaseTime = 0;
  }

  private updatePhase() {
    this.phaseTime += DT;
    if (this.phase === 'kickoff' && this.phaseTime >= MATCH.kickoffCountdown) {
      this.startPlay();
    } else if (this.phase === 'playing') {
      this.clock = Math.max(0, this.clock - DT);
      if (this.clock === 0 && !this.predicted) this.timeUp();
    } else if (this.phase === 'goal' && !this.predicted && this.phaseTime >= MATCH.celebration) {
      if (this.goldenGoal || this.clock === 0) this.finish();
      else this.lineUp(this.concededBy);
    }
  }

  private timeUp() {
    if (this.score[0] !== this.score[1] || this.goldenGoal) {
      this.finish();
      return;
    }
    this.goldenGoal = true;
    this.clock = MATCH.goldenGoal;
    this.events.push({ type: 'goldengoal' });
  }

  private finish() {
    const [home, away] = this.score;
    this.winner = home === away ? null : home > away ? 0 : 1;
    this.enter('ended');
    this.events.push({ type: 'fulltime', winner: this.winner });
  }

  /** Everyone back to their own half. Spots rotate, so each player gets to take kick-offs. */
  private lineUp(conceded: Team | null) {
    this.enter('kickoff');
    this.ball.place(0, 0);
    for (const p of this.players) {
      const spot = LINE_UP[((p.id % 3) + this.kickoffs) % 3];
      const side = p.team === 0 ? 1 : -1;
      const x = spot.x + (p.team === conceded && spot === LINE_UP[0] ? HEAD_START : 0);
      p.place(x * side, spot.z * side, (Math.PI / 2) * side);
    }
    this.kickoffs++;
  }

  private checkGoal() {
    const team = this.ball.scoredFor();
    if (team === null) return;
    this.score[team]++;
    this.concededBy = team === 0 ? 1 : 0;
    this.enter('goal');
    this.events.push({ type: 'goal', team, ...this.creditGoal(team) });
    this.blast();
  }

  /** The net goes off like a party popper and takes anyone nearby with it. */
  private blast() {
    const { x, z } = this.ball.pos;
    for (const p of this.players) {
      const dx = p.pos.x - x;
      const dz = p.pos.z - z;
      const distance = Math.hypot(dx, dz) || 1;
      if (!p.standing || distance > MATCH.blastRadius) continue;
      const push = { x: (dx / distance) * MATCH.blastPush, y: MATCH.blastLift, z: (dz / distance) * MATCH.blastPush };
      p.knockDown(push, 'blast', null, this.events);
    }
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

  private keepStats() {
    for (const e of this.events) {
      if (e.type === 'goal' && e.scorer !== null && !e.own) this.stats[e.scorer].goals++;
      if (e.type === 'goal' && e.assist !== null) this.stats[e.assist].assists++;
      if (e.type === 'kick' && e.kind === 'shot') this.stats[e.player].shots++;
      if (e.type === 'knockdown' && e.cause === 'tackle' && e.by !== null) this.stats[e.by].tackles++;
    }
  }
}
