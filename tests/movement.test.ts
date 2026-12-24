import { beforeAll, beforeEach, expect, test } from 'vitest';
import { ARENA, PLAYER } from '../shared/tuning.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Match } from '../shared/sim/Match.ts';
import type { Player } from '../shared/sim/Player.ts';
import { run, speedOf } from './helpers.ts';

let match: Match;
let me: Player;

beforeAll(loadPhysics);
beforeEach(() => {
  match = new Match();
  match.startPlay();
  me = match.players[0];
  me.place(0, 0, 0);
  match.ball.place(0, -11); // out of the way: carrying it is slower
});

test('a player reaches jogging speed almost immediately', () => {
  me.input.moveX = 1;
  run(match, 0.2);
  expect(speedOf(me)).toBeGreaterThan(PLAYER.jogSpeed * 0.95);
  expect(me.vel.x).toBeGreaterThan(0);
});

test('a player stops without sliding far', () => {
  me.input.moveX = 1;
  run(match, 0.5);
  const from = me.pos.x;
  me.input.moveX = 0;
  run(match, 0.5);
  expect(speedOf(me)).toBeLessThan(0.1);
  expect(me.pos.x - from).toBeLessThan(0.6);
});

test('sprinting is faster than jogging', () => {
  me.input.moveX = 1;
  me.input.sprint = true;
  run(match, 0.5);
  expect(speedOf(me)).toBeCloseTo(PLAYER.sprintSpeed, 0);
});

test('diagonal movement is not faster than straight movement', () => {
  me.input.moveX = 1;
  me.input.moveZ = 1;
  run(match, 0.5);
  expect(speedOf(me)).toBeLessThan(PLAYER.jogSpeed + 0.1);
});

test('a jump goes up about a metre and lands again', () => {
  run(match, 0.2);
  const ground = me.pos.y;
  let top = 0;
  me.input.jump = true;
  run(match, 1.2, () => (top = Math.max(top, me.pos.y - ground)));
  expect(top).toBeGreaterThan(0.9);
  expect(top).toBeLessThan(1.6);
  expect(me.grounded).toBe(true);
  expect(me.pos.y).toBeCloseTo(ground, 1);
});

test('holding jump gives one jump, not a pogo stick', () => {
  run(match, 0.2);
  let jumps = 0;
  me.input.jump = true;
  run(match, 3, () => (jumps += match.events.filter((e) => e.type === 'jump').length));
  expect(jumps).toBe(1);
});

test('the body turns to face the way it runs', () => {
  me.input.moveX = 1;
  run(match, 0.5);
  expect(Math.sin(me.yaw)).toBeCloseTo(1, 1); // yaw is measured from +z towards +x
});

test('walls and corners keep players inside', () => {
  for (const [x, z] of [[1, 0.35], [-1, -0.35], [0, 1], [0, -1], [1, 1], [-1, 1]]) {
    me.place(0, 0, 0);
    me.input.moveX = x;
    me.input.moveZ = z;
    me.input.sprint = true;
    run(match, 6);
    expect(Math.abs(me.pos.x)).toBeLessThan(ARENA.halfLength + ARENA.goalDepth);
    expect(Math.abs(me.pos.z)).toBeLessThan(ARENA.halfWidth);
  }
});

test('players bump into each other instead of overlapping', () => {
  const other = match.players[1];
  other.place(3, 0, 0);
  me.input.moveX = 1;
  run(match, 1);
  expect(Math.hypot(me.pos.x - other.pos.x, me.pos.z - other.pos.z)).toBeGreaterThan(PLAYER.radius * 2 - 0.05);
});
