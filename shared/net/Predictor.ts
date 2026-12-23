import { DT } from '../tuning.ts';
import type { Quat } from '../sim/math.ts';
import { Match } from '../sim/Match.ts';
import type { PlayerInput, Vec3 } from '../sim/types.ts';
import { quantizeInput } from './inputs.ts';
import { decodeSnapshot, loadSnapshot, type Snapshot } from './snapshot.ts';

/** Bigger jumps than this are shown at once: somebody was moved for a kick-off, not mispredicted. */
const SNAP_DISTANCE = 2.5;
/** How quickly corrections are blended away, per second. */
const SMOOTHING = 11;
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
    this.lastTick = s.tick;
    this.queued = s.queued;

    const { match } = this;
    const things = [...match.players, match.ball];
    const before = things.map((t) => ({ ...t.pos }));
    const wasLimp = match.players.map((p) => p.limp);
    this.noteLimbs(s);

    loadSnapshot(match, s);
    this.pending = this.pending.filter((p) => p.seq > s.ack);
    for (const { input } of this.pending) this.advance(input);

    things.forEach((t, i) => {
      const switched = i < 6 && wasLimp[i] !== match.players[i].limp;
      const dx = before[i].x - t.pos.x;
      const dy = switched ? 0 : before[i].y - t.pos.y; // capsule and pelvis sit at different heights
      const dz = before[i].z - t.pos.z;
      const error = Math.hypot(dx, dy, dz);
      if (i === this.localId) this.lastCorrection = error;
      const o = t.drawOffset;
      if (error > SNAP_DISTANCE || Math.hypot(o.x + dx, o.y + dy, o.z + dz) > SNAP_DISTANCE) Object.assign(o, { x: 0, y: 0, z: 0 });
      else Object.assign(o, { x: o.x + dx, y: o.y + dy, z: o.z + dz });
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

  private fadeOffsets() {
    const keep = Math.exp(-SMOOTHING * DT);
    for (const { drawOffset: o } of [...this.match.players, this.match.ball]) {
      o.x *= keep;
      o.y *= keep;
      o.z *= keep;
    }
  }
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
