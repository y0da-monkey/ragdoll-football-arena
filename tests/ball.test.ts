import { beforeAll, beforeEach, expect, test } from 'vitest';
import { ARENA, BALL, KICK } from '../shared/tuning.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Match } from '../shared/sim/Match.ts';
import type { Player } from '../shared/sim/Player.ts';
import type { GameEvent } from '../shared/sim/types.ts';
import { run } from './helpers.ts';

const EAST = Math.PI / 2; // looking along +x, towards the away goal
let match: Match;
let me: Player;
let mate: Player;

const flatSpeed = () => Math.hypot(match.ball.vel.x, match.ball.vel.z);
const speed = () => Math.hypot(match.ball.vel.x, match.ball.vel.y, match.ball.vel.z);
/** Park everyone except `keep` in a corner where they cannot interfere. */
const clearPitch = (...keep: Player[]) => {
  match.players.filter((p) => !keep.includes(p)).forEach((p, i) => p.place(-17 + i * 0.9, 10.2 - i * 0.2, 0));
};
/** Hold the shoot button for a while, let go, and collect what happened. */
const shoot = (holdSeconds: number) => {
  const events: GameEvent[] = [];
  me.input.shoot = true;
  run(match, holdSeconds);
  me.input.shoot = false;
  run(match, 1 / 60);
  events.push(...match.events);
  return events;
};

beforeAll(loadPhysics);
beforeEach(() => {
  match = new Match();
  match.startPlay();
  [me, mate] = match.players;
  clearPitch(me);
  me.place(0, 0, EAST);
  me.input.yaw = EAST;
  me.input.pitch = KICK.levelPitch;
  match.ball.place(1, 0);
});

test('a dropped ball bounces, lower each time', () => {
  match.ball.place(6, 0, 5);
  const tops: number[] = [];
  let rising = false;
  let top = 0;
  run(match, 4, () => {
    if (match.ball.vel.y > 0) rising = true;
    if (rising && match.ball.vel.y > 0) top = match.ball.pos.y;
    if (rising && match.ball.vel.y < 0) { tops.push(top); rising = false; }
  });
  expect(tops[0]).toBeGreaterThan(1.2);
  expect(tops[1]).toBeLessThan(tops[0]);
});

test('a rolling ball spins and slows down', () => {
  match.ball.place(-10, 5);
  match.ball.launch({ x: 8, y: 0, z: 0 });
  run(match, 0.5);
  expect(match.ball.body.angvel().z).toBeLessThan(-5); // rolling towards +x turns around -z
  run(match, 5);
  expect(flatSpeed()).toBeLessThan(1.5);
});

test('no shot, however wild, leaves the arena', () => {
  for (let i = 0; i < 40; i++) {
    const a = i * 2.4;
    match.ball.place(Math.cos(a * 3) * 10, Math.sin(a * 5) * 8, 1 + (i % 5));
    match.ball.launch({ x: Math.cos(a) * 32, y: (i % 7) * 4 - 6, z: Math.sin(a) * 32 });
    run(match, 1.5, () => {
      const { x, y, z } = match.ball.pos;
      expect(Math.abs(x)).toBeLessThan(ARENA.halfLength + ARENA.goalDepth);
      expect(Math.abs(z)).toBeLessThan(ARENA.halfWidth);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(ARENA.ceiling);
    });
  }
});

test('shooting sends the ball where the player looks', () => {
  me.input.yaw = EAST - 0.4;
  const events = shoot(0.3);
  expect(events).toContainEqual(expect.objectContaining({ type: 'kick', kind: 'shot', player: 0 }));
  expect(Math.atan2(match.ball.vel.x, match.ball.vel.z)).toBeCloseTo(EAST - 0.4, 1);
});

test('holding the button longer makes a harder shot', () => {
  shoot(0.05);
  const tap = speed();
  me.place(0, 0, EAST);
  match.ball.place(1, 0);
  run(match, KICK.cooldown);
  match.ball.place(1, 0);
  shoot(KICK.chargeTime + 0.1);
  expect(speed()).toBeGreaterThan(tap * 1.7);
  expect(speed()).toBeLessThan(BALL.maxSpeed);
});

test('looking up lifts the ball, looking down keeps it on the ground', () => {
  me.input.pitch = 0.3;
  shoot(0.3);
  expect(match.ball.vel.y).toBeGreaterThan(5);
  me.place(0, 0, EAST);
  run(match, 1);
  match.ball.place(1, 0);
  me.input.pitch = -0.9;
  shoot(0.3);
  expect(Math.abs(match.ball.vel.y)).toBeLessThan(1);
});

test('a ball out of reach is not kicked', () => {
  match.ball.place(4, 0);
  shoot(0.3);
  run(match, 0.5);
  expect(speed()).toBeLessThan(0.5);
});

test('a kick just before the ball arrives still connects', () => {
  match.ball.place(3.2, 0);
  match.ball.launch({ x: -12, y: 0, z: 0 });
  me.input.shoot = true;
  run(match, 2 / 60);
  me.input.shoot = false;
  run(match, 0.3);
  expect(match.ball.vel.x).toBeGreaterThan(5);
});

test('kicks have a cooldown', () => {
  let kicks = 0;
  run(match, 0.25, (t) => {
    match.ball.place(1, 0);
    me.input.shoot = t % 2 === 0; // mash the button
    kicks += match.events.filter((e) => e.type === 'kick').length;
  });
  expect(kicks).toBe(1);
});

test('a pass finds the teammate nearest to the aim, slower and flatter than a shot', () => {
  clearPitch(me, mate);
  mate.place(9, 4, 0);
  me.input.pass = true;
  run(match, 1 / 60);
  expect(match.events).toContainEqual(expect.objectContaining({ type: 'kick', kind: 'pass', target: mate.id }));
  expect(speed()).toBeLessThan(KICK.maxSpeed * 0.75);
  expect(match.ball.vel.y).toBeLessThan(1.5);
  let closest = Infinity;
  run(match, 2, () => (closest = Math.min(closest, Math.hypot(match.ball.pos.x - mate.pos.x, match.ball.pos.z - mate.pos.z))));
  expect(closest).toBeLessThan(1.2);
});

test('with nobody in front, a pass simply goes forward', () => {
  me.input.pass = true;
  run(match, 1 / 60);
  expect(match.ball.vel.x).toBeGreaterThan(5);
  expect(Math.abs(match.ball.vel.z)).toBeLessThan(1);
});

test('a jogging player keeps the ball close through a turn', () => {
  me.input.moveX = 1;
  run(match, 1);
  me.input.moveX = 0;
  me.input.moveZ = 1;
  run(match, 1);
  expect(Math.hypot(match.ball.pos.x - me.pos.x, match.ball.pos.z - me.pos.z)).toBeLessThan(1.6);
  expect(match.ball.owner).toBe(me.id);
});

test('turning back at a full sprint loses the ball', () => {
  me.input.moveX = 1;
  me.input.sprint = true;
  run(match, 1);
  me.input.moveX = -1;
  run(match, 0.7);
  expect(match.ball.owner).toBeNull();
  expect(Math.hypot(match.ball.pos.x - me.pos.x, match.ball.pos.z - me.pos.z)).toBeGreaterThan(2);
});

test('a ball nobody is near is loose, and a contested one belongs to nobody', () => {
  match.ball.place(8, 0);
  run(match, 0.2);
  expect(match.ball.owner).toBeNull();
  const rival = match.players[3];
  me.place(-0.9, 0, EAST);
  rival.place(0.9, 0, -EAST);
  match.ball.place(0, 0);
  run(match, 0.2);
  expect(match.ball.owner).toBeNull();
});

test('a ball over the line counts for the attacking team, with scorer and assist', () => {
  clearPitch(me, mate);
  mate.place(12, 0, EAST);
  mate.input.yaw = EAST;
  me.place(4, 0, EAST);
  match.ball.place(5, 0);
  me.input.pass = true;
  let goal: GameEvent | undefined;
  run(match, 4, () => {
    if (match.ball.owner === mate.id) mate.input.shoot = !mate.input.shoot;
    goal ??= match.events.find((e) => e.type === 'goal');
  });
  expect(goal).toMatchObject({ type: 'goal', team: 0, scorer: mate.id, assist: me.id, own: false });
});

test('an own goal is credited to the other team', () => {
  me.place(-15, 0, -EAST);
  me.input.yaw = -EAST;
  match.ball.place(-16, 0);
  let goal: GameEvent | undefined;
  shoot(0.1);
  run(match, 2, () => (goal ??= match.events.find((e) => e.type === 'goal')));
  expect(goal).toMatchObject({ team: 1, scorer: me.id, own: true });
});

test('a shot over the bar is not a goal', () => {
  match.ball.place(12, 0, 4.5);
  match.ball.launch({ x: 20, y: 2, z: 0 });
  const goals: GameEvent[] = [];
  run(match, 0.6, () => goals.push(...match.events.filter((e) => e.type === 'goal')));
  expect(goals).toHaveLength(0);
});
