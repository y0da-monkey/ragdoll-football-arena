import { clamp, type Quat } from '../sim/math.ts';
import type { Match } from '../sim/Match.ts';
import type { PlayerState } from '../sim/Player.ts';
import { BONES } from '../sim/skeleton.ts';
import type { MotionState, Phase, Team, Vec3 } from '../sim/types.ts';

/**
 * The state of a match, packed small enough to send 20 times a second to every player.
 *
 * It holds everything the rules need to carry on from that moment, so a client can load it and
 * predict forwards. Only ragdoll limbs are for show: clients draw them but do not simulate them.
 */
export interface Snapshot {
  tick: number;
  /** The last input of the receiving player that is included in this state. */
  ack: number;
  /** How many of that player's inputs were still waiting on the server. Used to keep clocks in step. */
  queued: number;
  phase: Phase;
  phaseTime: number;
  clock: number;
  goldenGoal: boolean;
  winner: Team | null;
  score: [number, number];
  ball: { pos: Vec3; vel: Vec3; spin: Vec3; owner: number | null; stride: number; kicker: number | null; passed: boolean };
  players: (PlayerState & { limbs: Quat[] | null })[];
}

export const SNAPSHOT_PACKET = 2;
const ACK_AT = 5;
const HEADER = 18;
const BALL_SIZE = 21;
const PLAYER_SIZE = 26;
const LIMBS_SIZE = BONES.length * 4;

const PHASES: Phase[] = ['kickoff', 'playing', 'goal', 'ended'];
const STATES: MotionState[] = ['playing', 'diving', 'ragdoll', 'recovering'];
const WANTED = [null, 'shot', 'pass'] as const;
const NOBODY = 255;

const POS = 500; // 2 mm steps
const VEL = 200;
const SPIN = 200;
const TURN = 32767 / Math.PI;
const STRIDE = 255 / (Math.PI * 2);

export function takeSnapshot(match: Match, tick: number): Snapshot {
  const { phase, phaseTime, clock, goldenGoal, winner, ball } = match;
  return {
    tick,
    ack: 0,
    queued: 0,
    phase,
    phaseTime,
    clock,
    goldenGoal,
    winner,
    score: [...match.score],
    ball: {
      pos: { ...ball.pos }, vel: { ...ball.vel }, spin: ball.body.angvel(), owner: ball.owner, stride: ball.stride,
      kicker: ball.lastKick?.player ?? null, passed: ball.lastKick?.kind === 'pass',
    },
    players: match.players.map((p) => ({ ...p.save(), limbs: p.limbTurns() })),
  };
}

/** Put a (predicting) match into the state described by a snapshot. */
export function loadSnapshot(match: Match, s: Snapshot) {
  const { ball } = match;
  Object.assign(match, { phase: s.phase, phaseTime: s.phaseTime, clock: s.clock, goldenGoal: s.goldenGoal, winner: s.winner });
  match.score = [...s.score];
  ball.body.setTranslation(s.ball.pos, true);
  ball.body.setLinvel(s.ball.vel, true);
  ball.body.setAngvel(s.ball.spin, true);
  Object.assign(ball.pos, s.ball.pos);
  Object.assign(ball.vel, s.ball.vel);
  ball.owner = s.ball.owner;
  ball.stride = s.ball.stride;
  ball.lastKick = s.ball.kicker === null ? null : { player: s.ball.kicker, kind: s.ball.passed ? 'pass' : 'shot', target: null, age: 1 };
  match.players.forEach((p, i) => {
    p.load(s.players[i]);
    p.hasBall = s.ball.owner === i;
  });
}

export function encodeSnapshot(s: Snapshot) {
  const limp = s.players.filter((p) => p.limbs).length;
  const bytes = new Uint8Array(HEADER + BALL_SIZE + s.players.length * PLAYER_SIZE + limp * LIMBS_SIZE);
  const view = new DataView(bytes.buffer);
  let at = 0;
  const u8 = (v: number) => view.setUint8(at++, clamp(Math.round(v), 0, 255));
  const i16 = (v: number) => ((at += 2), view.setInt16(at - 2, clamp(Math.round(v), -32767, 32767)));
  const u16 = (v: number) => ((at += 2), view.setUint16(at - 2, clamp(Math.round(v), 0, 65535)));
  const u32 = (v: number) => ((at += 4), view.setUint32(at - 4, v));
  const vec = (v: Vec3, scale: number) => (i16(v.x * scale), i16(v.y * scale), i16(v.z * scale));

  u8(SNAPSHOT_PACKET);
  u32(s.tick);
  u32(s.ack);
  u8(s.queued);
  u8(PHASES.indexOf(s.phase) | (Number(s.goldenGoal) << 2) | ((s.winner === null ? 0 : s.winner + 1) << 3));
  u16(s.phaseTime * 100);
  u16(s.clock * 100);
  u8(s.score[0]);
  u8(s.score[1]);
  u8(s.players.reduce((bits, p, i) => bits | (Number(p.limbs !== null) << i), 0));

  vec(s.ball.pos, POS);
  vec(s.ball.vel, VEL);
  vec(s.ball.spin, SPIN);
  u8(s.ball.owner ?? NOBODY);
  u8(s.ball.stride * STRIDE);
  u8(s.ball.kicker === null ? NOBODY : s.ball.kicker | (Number(s.ball.passed) << 3));

  for (const p of s.players) {
    const flags = [p.grounded, p.sprint, p.shoot, p.jumpHeld, p.passHeld, p.tackleHeld];
    u8(flags.reduce((bits, on, i) => bits | (Number(on) << (i + 2)), STATES.indexOf(p.state)));
    u8(WANTED.indexOf(p.wantedKick ? (p.wantedKick.kind as 'shot' | 'pass') : null) | (Number(p.diveHit) << 2) | (Number(p.diveBall) << 3));
    vec(p.pos, POS);
    vec(p.vel, VEL);
    i16(p.yaw * TURN);
    view.setInt8(at++, clamp(p.moveX, -1, 1) * 127);
    view.setInt8(at++, clamp(p.moveZ, -1, 1) * 127);
    u8(p.stateTime * 50);
    u8(p.charge * 250);
    u8(p.kickCooldown * 200);
    u8(p.tackleCooldown * 100);
    u8(p.airTime * 100);
    u8(p.jumpQueued * 1000);
    u8((p.wantedKick?.power ?? 0) * 255);
    u8((p.wantedKick?.timeLeft ?? 0) * 1000);
  }
  for (const p of s.players) if (p.limbs) for (const q of p.limbs) u32(packQuat(q));
  return bytes;
}

/** Everyone in a room gets the same snapshot apart from these two numbers, so it is encoded once and stamped per player. */
export function stampSnapshot(bytes: Uint8Array, ack: number, queued: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  view.setUint32(ACK_AT, ack);
  view.setUint8(ACK_AT + 4, Math.min(255, queued));
}

export function decodeSnapshot(bytes: Uint8Array): Snapshot {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 1;
  const u8 = () => view.getUint8(at++);
  const i8 = () => view.getInt8(at++);
  const i16 = () => ((at += 2), view.getInt16(at - 2));
  const u16 = () => ((at += 2), view.getUint16(at - 2));
  const u32 = () => ((at += 4), view.getUint32(at - 4));
  const vec = (scale: number): Vec3 => ({ x: i16() / scale, y: i16() / scale, z: i16() / scale });
  const id = (v: number) => (v === NOBODY ? null : v);

  const tick = u32();
  const ack = u32();
  const queued = u8();
  const bits = u8();
  const phaseTime = u16() / 100;
  const clock = u16() / 100;
  const score: [number, number] = [u8(), u8()];
  const limp = u8();
  const winner = (bits >> 3) & 3;
  const moving = { pos: vec(POS), vel: vec(VEL), spin: vec(SPIN), owner: id(u8()), stride: u8() / STRIDE };
  const kicked = id(u8());
  const ball = { ...moving, kicker: kicked === null ? null : kicked & 7, passed: kicked !== null && kicked > 7 };

  const players: Snapshot['players'] = [];
  for (let i = 0; i < 6; i++) {
    const flags = u8();
    const more = u8();
    const on = (bit: number) => Boolean(flags & (1 << bit));
    const base = {
      state: STATES[flags & 3], grounded: on(2), sprint: on(3), shoot: on(4), jumpHeld: on(5), passHeld: on(6), tackleHeld: on(7),
      diveHit: Boolean(more & 4), diveBall: Boolean(more & 8),
      pos: vec(POS), vel: vec(VEL), yaw: i16() / TURN, moveX: i8() / 127, moveZ: i8() / 127,
      stateTime: u8() / 50, charge: u8() / 250, kickCooldown: u8() / 200, tackleCooldown: u8() / 100, airTime: u8() / 100, jumpQueued: u8() / 1000,
    };
    const kind = WANTED[more & 3];
    const wanted = { power: u8() / 255, timeLeft: u8() / 1000 };
    players.push({ ...base, wantedKick: kind ? { kind, ...wanted } : null, limbs: null });
  }
  players.forEach((p, i) => {
    if (limp & (1 << i)) p.limbs = BONES.map(() => unpackQuat(u32()));
  });
  return {
    tick, ack, queued, phaseTime, clock, score, ball, players,
    phase: PHASES[bits & 3],
    goldenGoal: Boolean(bits & 4),
    winner: winner === 0 ? null : ((winner - 1) as Team),
  };
}

/**
 * A rotation in 32 bits. The four numbers always square up to 1, so the largest can be left out and
 * worked out again: 2 bits say which one it was, and the other three get 10 bits each.
 */
function packQuat(q: Quat) {
  const v = [q.x, q.y, q.z, q.w];
  const largest = v.reduce((best, n, i) => (Math.abs(n) > Math.abs(v[best]) ? i : best), 0);
  const sign = v[largest] < 0 ? -1 : 1; // q and -q are the same rotation
  let bits = largest;
  for (let i = 0; i < 4; i++) {
    if (i !== largest) bits = bits * 1024 + Math.round((v[i] * sign * Math.SQRT2 * 0.5 + 0.5) * 1023);
  }
  return bits;
}

function unpackQuat(bits: number): Quat {
  const largest = Math.floor(bits / 2 ** 30);
  const v = [0, 0, 0, 0];
  let sum = 0;
  for (let i = 3; i >= 0; i--) {
    if (i === largest) continue;
    v[i] = (((bits % 1024) / 1023) * 2 - 1) / Math.SQRT2;
    bits = Math.floor(bits / 1024);
    sum += v[i] * v[i];
  }
  v[largest] = Math.sqrt(Math.max(0, 1 - sum));
  return { x: v[0], y: v[1], z: v[2], w: v[3] };
}
