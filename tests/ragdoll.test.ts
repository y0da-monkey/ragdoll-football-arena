import { beforeAll, beforeEach, expect, test } from 'vitest';
import { ARENA, DT, RAGDOLL, TACKLE } from '../shared/tuning.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Match } from '../shared/sim/Match.ts';
import type { Player } from '../shared/sim/Player.ts';
import { B, BONES } from '../shared/sim/skeleton.ts';
import type { GameEvent } from '../shared/sim/types.ts';
import { run, speedOf } from './helpers.ts';

const EAST = Math.PI / 2;
let match: Match;
let me: Player;
let mate: Player;
let rival: Player;
let log: GameEvent[];

const clearPitch = (...keep: Player[]) => {
  match.players.filter((p) => !keep.includes(p)).forEach((p, i) => p.place(-17 + i * 0.9, 10.2 - i * 0.2, 0));
};
const play = (seconds: number, each?: (tick: number) => void) => {
  run(match, seconds, (t) => {
    log.push(...match.events);
    each?.(t);
  });
  log.push(...match.events);
};
const knockdowns = () => log.filter((e) => e.type === 'knockdown');

beforeAll(loadPhysics);
beforeEach(() => {
  match = new Match();
  match.startPlay();
  log = [];
  [me, mate] = match.players;
  rival = match.players[3];
  clearPitch(me, rival);
  me.place(0, 0, EAST);
  rival.place(4, 0, -EAST);
  match.ball.place(0, -11);
});

test('a tackle floors the opponent and knocks the ball away', () => {
  rival.place(2.4, 0, -EAST);
  match.ball.place(1.6, 0.2);
  me.input.tackle = true;
  play(0.4);
  expect(log).toContainEqual(expect.objectContaining({ type: 'knockdown', player: rival.id, by: me.id, cause: 'tackle' }));
  expect(rival.state).toBe('ragdoll');
  expect(Math.hypot(match.ball.vel.x, match.ball.vel.z)).toBeGreaterThan(5);
});

test('the tackler ends up on the floor too, and for longer after a miss', () => {
  const timeDown = (target: number) => {
    me.place(0, 0, EAST);
    rival.place(target, 0, -EAST);
    me.input.tackle = true;
    play(DT);
    me.input.tackle = false;
    let down = 0;
    play(3, () => (down += me.state === 'ragdoll' ? DT : 0));
    return down;
  };
  const afterHit = timeDown(2.2);
  play(TACKLE.cooldown);
  const afterMiss = timeDown(12);
  expect(afterHit).toBeGreaterThan(0.2);
  expect(afterMiss).toBeGreaterThan(afterHit + 0.3);
});

test('holding the tackle button does not allow back-to-back dives', () => {
  rival.place(15, 8, 0);
  play(TACKLE.cooldown - 0.1, () => (me.input.tackle = !me.input.tackle));
  expect(log.filter((e) => e.type === 'dive')).toHaveLength(1);
});

test('two sprinters running into each other go down', () => {
  me.input.moveX = 1;
  rival.input.moveX = -1;
  me.input.sprint = rival.input.sprint = true;
  play(0.8);
  expect(knockdowns().length).toBeGreaterThan(0);
});

test('jogging into a standing opponent is only a bump', () => {
  me.input.moveX = 1;
  play(1.2);
  expect(knockdowns()).toHaveLength(0);
  expect(log.some((e) => e.type === 'bump')).toBe(true);
});

test('a hard shot in the chest floors a player, a pass does not', () => {
  match.ball.place(1, 0, 1);
  match.ball.launch({ x: 9, y: 0.5, z: 0 });
  play(0.5);
  expect(knockdowns()).toHaveLength(0);
  rival.place(4, 0, -EAST);
  match.ball.place(1, 0, 1);
  match.ball.launch({ x: 25, y: 0.5, z: 0 });
  play(0.3);
  expect(knockdowns()).toContainEqual(expect.objectContaining({ player: rival.id, cause: 'ball' }));
});

test('landing on top of the ball ends badly', () => {
  me.input.jump = true;
  play(0.35);
  match.ball.place(me.pos.x, me.pos.z);
  play(0.4);
  expect(knockdowns()).toContainEqual(expect.objectContaining({ player: me.id, cause: 'slip' }));
});

test('jumping into a wall at a sprint ends in a splat', () => {
  me.place(-2, 0, 0);
  me.input.moveZ = 1;
  me.input.sprint = true;
  play(2.5, () => (me.input.jump = me.pos.z > 8.5));
  expect(knockdowns()).toContainEqual(expect.objectContaining({ player: me.id, cause: 'splat' }));
});

test('a ragdoll collapses, stays in one piece and ignores the controls', () => {
  me.knockDown({ x: 5, y: 3, z: 0 }, 'collision', null, match.events);
  me.input.moveX = -1;
  play(0.6);
  expect(me.state).toBe('ragdoll');
  expect(me.pos.x).toBeGreaterThan(0.5); // flew with the hit, not with the keys
  expect(me.pos.y).toBeLessThan(0.75);
  // Every joint still holds: both sides agree on where the joint is.
  const bodies = me.ragdoll!.bodies;
  BONES.forEach((bone, i) => {
    if (bone.parent < 0) return;
    const at = (b: number) => {
      const local = bone.joint.map((v, k) => v - BONES[b].center[k]);
      const p = bodies[b].translation();
      const q = bodies[b].rotation();
      return rotate(local, q).map((v, k) => v + [p.x, p.y, p.z][k]);
    };
    const [a, b] = [at(i), at(bone.parent)];
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.08);
  });
});

test('the stuffing keeps a tumbling doll from folding in half', () => {
  const bend = (a: number, b: number) => {
    const p = me.ragdoll!.bodies[a].rotation();
    const q = me.ragdoll!.bodies[b].rotation();
    return 2 * Math.acos(Math.min(1, Math.abs(p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w)));
  };
  for (let i = 0; i < 12; i++) {
    me.place(0, 0, i);
    me.knockDown({ x: Math.sin(i) * 9, y: 4.6, z: Math.cos(i) * 9 }, i % 2 ? 'tackle' : 'collision', null, match.events);
    play(2.5, () => {
      if (!me.limp) return;
      expect(bend(B.pelvis, B.chest)).toBeLessThan(1.4); // 80 degrees
      expect(bend(B.chest, B.head)).toBeLessThan(1.4);
    });
  }
});

test('players get up where they fell, without teleporting', () => {
  me.knockDown({ x: 4, y: 3, z: 2 }, 'collision', null, match.events);
  let biggestStep = 0;
  let last = { ...me.pos };
  play(RAGDOLL.maxDown + 1, () => {
    if (me.state === 'recovering' || me.state === 'ragdoll') {
      biggestStep = Math.max(biggestStep, Math.hypot(me.pos.x - last.x, me.pos.z - last.z));
    }
    last = { ...me.pos };
  });
  expect(me.state).toBe('playing');
  expect(me.grounded).toBe(true);
  expect(biggestStep).toBeLessThan(0.35);
  me.input.moveX = 1;
  play(0.3);
  expect(speedOf(me)).toBeGreaterThan(5);
});

test('no knockdown leaves anyone stuck, anywhere', () => {
  for (let i = 0; i < 60; i++) {
    const spots = [[18.6, 0], [-18.6, 8.7], [17, 11], [20.5, 2.2], [0, 11.5], [-20.6, -2.3], [4, 4]];
    const [x, z] = spots[i % spots.length];
    me.place(x, z, i);
    match.ball.place(x * 0.8, z * 0.8);
    me.knockDown({ x: Math.sin(i * 7) * 14, y: (i % 5) * 2, z: Math.cos(i * 11) * 14 }, 'collision', null, match.events);
    play(RAGDOLL.maxDown + RAGDOLL.recoverTime + 0.1);
    expect(me.state).toBe('playing');
    expect(Number.isFinite(me.pos.x + me.pos.y + me.pos.z)).toBe(true);
    expect(Math.abs(me.pos.x)).toBeLessThan(ARENA.halfLength + ARENA.goalDepth);
    expect(Math.abs(me.pos.z)).toBeLessThan(ARENA.halfWidth);
  }
});

test('teammates cannot tackle each other', () => {
  clearPitch(me, mate);
  mate.place(2, 0, EAST);
  me.input.tackle = true;
  play(0.5);
  expect(knockdowns().filter((e) => e.type === 'knockdown' && e.player === mate.id)).toHaveLength(0);
});

function rotate([x, y, z]: number[], q: { x: number; y: number; z: number; w: number }) {
  const tx = 2 * (q.y * z - q.z * y);
  const ty = 2 * (q.z * x - q.x * z);
  const tz = 2 * (q.x * y - q.y * x);
  return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
}
