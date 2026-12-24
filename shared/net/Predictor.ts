import { DT } from '../tuning.ts';
import type { Quat } from '../sim/math.ts';
import { Match } from '../sim/Match.ts';
import type { PlayerInput, Vec3 } from '../sim/types.ts';
import { quantizeInput } from './inputs.ts';
import { decodeSnapshot, loadSnapshot, type Snapshot } from './snapshot.ts';

/**
 * Corrections up to this size are blended. It has to be a lot: when somebody else shoots, the news comes a fifth of
 * a second late, and by then the ball is metres away. Anything bigger means that the connection was stuck.
 */
const SNAP_DISTANCE = 9;
/** How quickly corrections are blended away: most of it within a quarter of a second. Higher is truer but jerkier. */
const SMOOTHING = 9;
/** With this many inputs unanswered (one second) the connection is stuck, and old ones are given up on. */
const MAX_PENDING = 60;

/** A limp player's limbs, moving from one snapshot to the next. */
interface LimpBlend {
  from: Quat[];
  to: Quat[];
  fromPos: Vec3;
  toPos: Vec3;
  progress: number;
}

/**
 * Makes an online match feel like a local one.
 *
 * News from the server is always a little old. So the client keeps its own copy of the match running
 * ahead of the news: it applies the local player's input immediately, and assumes everyone else keeps
 * doing what they were last seen doing. When a snapshot arrives it goes back to that moment, replays
 * the inputs the server had not seen yet, and lands in the present again. Whatever it got wrong is
 * hidden by drawing things slightly off and letting that offset melt away.
 */
export class Predictor {
  readonly match = new Match({ predicted: true });
  /** How many of our inputs the server had in stock, according to the latest snapshot. */
  queued = 0;
  /** How far off our own player was at the latest correction, in metres. Watched by the tests. */
  lastCorrection = 0;
  private pending: { seq: number; input: PlayerInput }[] = [];
  private seq = 0;
  private inbox: Snapshot | null = null;
  private lastTick = -1;
  /** How fast each `drawOffset` is changing. Players first, the ball last. */
  private readonly drift: Vec3[] = Array.from({ length: 7 }, () => ({ x: 0, y: 0, z: 0 }));
  private readonly limp: (LimpBlend | null)[] = [null, null, null, null, null, null];
  private ticksBetween = 2;
  private sinceSnapshot = 0;

  constructor(private readonly localId: number) {}

  /** Hand over a snapshot packet. Only the newest one matters. */
  receive(bytes: Uint8Array) {
    const snapshot = decodeSnapshot(bytes);
    if (snapshot.tick > this.lastTick) this.inbox = snapshot;
  }

  get hasState() {
    return this.lastTick >= 0;
  }

  /** Advance one tick with the local player's input. Returns what has to be sent to the server. */
  step(raw: PlayerInput) {
    this.reconcile();
    const input = quantizeInput(raw);
    const entry = { seq: ++this.seq, input };
    this.pending.push(entry);
    if (this.pending.length > MAX_PENDING) this.pending.shift();

    this.advance(input);
    this.moveLimbs();
    this.fadeOffsets();
    return entry;
  }

  private advance(input: PlayerInput) {
    this.match.players[this.localId].input = { ...input };
    this.match.step();
  }

  private reconcile() {
    const s = this.inbox;
    this.sinceSnapshot++;
    if (!s) return;
    this.inbox = null;
    this.ticksBetween = Math.min(6, Math.max(1, this.sinceSnapshot));
    this.sinceSnapshot = 0;
    // The only sudden moves in the game: everybody gets put in place for a kick-off.
    const linedUp = !this.hasState || (s.phase === 'kickoff' && this.match.phase !== 'kickoff');
    this.lastTick = s.tick;
    this.queued = s.queued;

    const { match } = this;
    const things = [...match.players, match.ball];
    const before = things.map((t) => ({ pos: { ...t.pos }, vel: { ...t.vel } }));
    const stateBefore = match.players.map((p) => p.state);
    this.noteLimbs(s);

    loadSnapshot(match, s);
    this.pending = this.pending.filter((p) => p.seq > s.ack);
    for (const { input } of this.pending) this.advance(input);

    things.forEach((t, i) => {
      const was = stateBefore[i];
      const state = match.players[i]?.state;
      if (was === 'ragdoll' && state === 'ragdoll') return; // moveLimbs already keeps these smooth
      const error = { x: before[i].pos.x - t.pos.x, y: before[i].pos.y - t.pos.y, z: before[i].pos.z - t.pos.z };
      if ((was === 'ragdoll') !== (state === 'ragdoll')) error.y = 0; // capsule and pelvis sit at different heights
      if (i === this.localId) this.lastCorrection = Math.hypot(error.x, error.y, error.z);

      const o = t.drawOffset;
      const v = this.drift[i];
      add(o, error);
      if (linedUp || Math.hypot(o.x, o.y, o.z) > SNAP_DISTANCE) {
        Object.assign(o, { x: 0, y: 0, z: 0 });
        Object.assign(v, o);
      } else if (state && was === state) {
        // A running player should not change speed in a single frame either. Kicks and falls may.
        const vel = before[i].vel;
        add(v, { x: vel.x - t.vel.x, y: vel.y - t.vel.y, z: vel.z - t.vel.z });
      }
    });
  }

  /** Start moving limp players from how they are drawn now to how the snapshot has them. */
  private noteLimbs(s: Snapshot) {
    s.players.forEach((p, i) => {
      if (!p.limbs) {
        this.limp[i] = null;
        return;
      }
      const now = this.match.players[i];
      const continuing = this.limp[i] && now.remoteLimbs;
      this.limp[i] = {
        from: continuing ? now.remoteLimbs! : p.limbs,
        to: p.limbs,
        fromPos: continuing ? { ...now.pos } : p.pos,
        toPos: p.pos,
        progress: 0,
      };
    });
  }

  private moveLimbs() {
    this.limp.forEach((blend, i) => {
      if (!blend) return;
      const player = this.match.players[i];
      blend.progress = Math.min(1, blend.progress + 1 / this.ticksBetween);
      const t = blend.progress;
      player.remoteLimbs = blend.to.map((q, k) => mix(blend.from[k], q, t));
      Object.assign(player.pos, {
        x: blend.fromPos.x + (blend.toPos.x - blend.fromPos.x) * t,
        y: blend.fromPos.y + (blend.toPos.y - blend.fromPos.y) * t,
        z: blend.fromPos.z + (blend.toPos.z - blend.fromPos.z) * t,
      });
    });
  }

  /** Pull every offset back to zero like a well-damped spring: no jumps, no overshoot. */
  private fadeOffsets() {
    [...this.match.players, this.match.ball].forEach(({ drawOffset: o }, i) => {
      const v = this.drift[i];
      for (const axis of ['x', 'y', 'z'] as const) {
        v[axis] += (-SMOOTHING * SMOOTHING * o[axis] - 2 * SMOOTHING * v[axis]) * DT;
        o[axis] += v[axis] * DT;
      }
    });
  }
}

function add(a: Vec3, b: Vec3) {
  a.x += b.x;
  a.y += b.y;
  a.z += b.z;
}

/** Blend two rotations. Straight-line blending is fine for the small steps between snapshots. */
function mix(a: Quat, b: Quat, t: number): Quat {
  const flip = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const q = {
    x: a.x + (b.x * flip - a.x) * t,
    y: a.y + (b.y * flip - a.y) * t,
    z: a.z + (b.z * flip - a.z) * t,
    w: a.w + (b.w * flip - a.w) * t,
  };
  const length = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length };
}
