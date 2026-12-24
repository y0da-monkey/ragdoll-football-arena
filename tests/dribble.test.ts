import { beforeAll, beforeEach, expect, test } from 'vitest';
import { ARENA, DT, KICK, PLAYER } from '../shared/tuning.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Match } from '../shared/sim/Match.ts';
import type { Player } from '../shared/sim/Player.ts';
import type { GameEvent } from '../shared/sim/types.ts';
import { run, speedOf } from './helpers.ts';

const EAST = Math.PI / 2;
let match: Match;
let me: Player;
let mate: Player;
let rival: Player;
let log: GameEvent[];

const gap = (p: Player = me) => Math.hypot(match.ball.pos.x - p.pos.x, match.ball.pos.z - p.pos.z);
const head = (p: Player, angle: number, sprint = false) =>
  Object.assign(p.input, { moveX: Math.sin(angle), moveZ: Math.cos(angle), yaw: angle, sprint });
const play = (seconds: number, each?: (tick: number) => void) =>
  run(match, seconds, (t) => {
    log.push(...match.events);
    each?.(t);
  });
/** Everyone else goes and stands in a corner. */
const clearPitch = (...keep: Player[]) =>
  match.players.filter((p) => !keep.includes(p)).forEach((p, i) => p.place(-17 + i * 0.9, 10.2 - i * 0.2, 0));

beforeAll(loadPhysics);
beforeEach(() => {
  match = new Match();
  match.startPlay();
  [me, mate] = match.players;
  rival = match.players[3];
  log = [];
  clearPitch(me);
  me.place(0, 0, EAST);
  match.ball.place(1, 0);
  play(0.2);
});

test.each([['jogging', false], ['sprinting', true]])('%s, the ball stays at the feet through every kind of turn', (_, sprint) => {
  // Eighths of a circle: little bends, right angles, and straight back the way they came.
  const turns = [0, 1, 3, -4, 2, 4, -3, 4, 1, -2, 4, 4, 3, 2, -1, 4];
  let heading = 2;
  let furthest = 0;
  let nearest = 9;
  for (const turn of turns) {
    heading += turn;
    // Start each run from the middle, so that no wall gets involved.
    const { x, z } = me.pos;
    const towardsMiddle = Math.hypot(x, z) > 6;
    head(me, towardsMiddle ? Math.atan2(-x, -z) : (heading * Math.PI) / 4, sprint);
    play(0.45, () => {
      expect(match.ball.owner).toBe(me.id);
      furthest = Math.max(furthest, gap());
      nearest = Math.min(nearest, gap());
    });
  }
  expect(furthest).toBeLessThan(sprint ? 1.75 : 1.45);
  expect(nearest).toBeGreaterThan(0.7); // round the body, not through it
});

test('the feet push the ball along in touches, bigger ones at a sprint', () => {
  const swing = (sprint: boolean) => {
    me.place(-15, 0, EAST);
    match.ball.place(-14, 0);
    head(me, EAST, sprint);
    play(1);
    log = [];
    const gaps: number[] = [];
    play(1.5, () => gaps.push(gap()));
    return { size: Math.max(...gaps) - Math.min(...gaps), touches: log.filter((e) => e.type === 'touch' && e.player === me.id).length };
  };
  const jog = swing(false);
  const sprint = swing(true);
  expect(jog.touches).toBeGreaterThanOrEqual(4);
  expect(jog.touches).toBeLessThanOrEqual(7);
  expect(jog.size).toBeGreaterThan(0.15);
  expect(sprint.size).toBeGreaterThan(jog.size * 1.3);
});

test('when the player stops, so does the ball, right at the feet', () => {
  head(me, EAST, true);
  play(1);
  me.input.moveX = me.input.moveZ = 0;
  play(0.6);
  expect(gap()).toBeLessThan(1);
  expect(Math.hypot(match.ball.vel.x, match.ball.vel.z)).toBeLessThan(0.3);
  expect(match.ball.owner).toBe(me.id);
});

test('the ball comes along when the player jumps', () => {
  head(me, EAST);
  play(0.4);
  me.input.jump = true;
  play(1, () => expect(gap()).toBeLessThan(1.6));
  expect(match.ball.owner).toBe(me.id);
});

test('carrying the ball costs a sprinter a little speed, so that defenders can catch up', () => {
  head(me, EAST, true);
  play(0.8);
  expect(speedOf(me)).toBeLessThan(PLAYER.sprintSpeed * 0.96);
  expect(speedOf(me)).toBeGreaterThan(PLAYER.jogSpeed * 1.15);
});

test('a teammate brings a pass under control, standing or running, near or far', () => {
  let kept = 0;
  let passes = 0;
  for (const distance of [6, 13, 21]) {
    for (const running of [null, 0, EAST, -EAST, Math.PI]) {
      clearPitch(me, mate);
      me.place(-12, -4, EAST);
      match.ball.place(-11, -4);
      mate.place(-12 + distance, 0, -EAST);
      me.input = { ...me.input, moveX: 0, moveZ: 0 };
      mate.input.moveX = mate.input.moveZ = 0;
      if (running !== null) head(mate, running);
      play(0.25);
      me.input.yaw = Math.atan2(mate.pos.x - me.pos.x, mate.pos.z - me.pos.z);
      me.input.pass = true;
      play(DT);
      me.input.pass = false;
      play(2.2, () => match.ball.owner === mate.id && (mate.input.moveX = mate.input.moveZ = 0));
      passes++;
      if (match.ball.owner === mate.id && gap(mate) < 1.2) kept++;
    }
  }
  expect(kept / passes).toBeGreaterThan(0.85);
});

test('an opponent standing right next to it does not make the ball run loose', () => {
  clearPitch(me, rival);
  rival.place(me.pos.x + 1.9, 0.6, -EAST);
  play(1, () => expect(match.ball.owner).toBe(me.id));
});

test('two players going for the same loose ball: the first to get there has it', () => {
  clearPitch(me, rival);
  me.place(-2.4, 0, EAST);
  rival.place(3.4, 0, -EAST);
  match.ball.place(0, 0);
  head(me, EAST);
  head(rival, -EAST);
  play(0.35);
  expect(match.ball.owner).toBe(me.id);
});

test('a shot flying past a defender is not plucked out of the air', () => {
  const speedAfter = (defenderZ: number) => {
    clearPitch(rival);
    rival.place(6, defenderZ, -EAST);
    match.ball.place(0, 0);
    match.ball.launch({ x: 21, y: 1, z: 0 });
    match.ball.lastKick = { player: me.id, kind: 'shot', target: null, age: 0 };
    play(0.5);
    return match.ball.vel.x;
  };
  expect(speedAfter(1.15)).toBeCloseTo(speedAfter(6), 0);
});

test('a dive that reaches the ball takes it away, and it cannot be snatched straight back', () => {
  clearPitch(me, rival);
  rival.place(me.pos.x + 2.6, 1.5, -EAST);
  head(rival, Math.atan2(-1.6, -1.5));
  rival.input.tackle = true;
  head(me, EAST);
  let lost = 0;
  play(0.8, () => lost || (match.ball.owner !== me.id && (lost = 1)));
  expect(log).toContainEqual(expect.objectContaining({ type: 'kick', kind: 'poke', player: rival.id }));
  expect(match.ball.owner).not.toBe(me.id);
});

test('an opponent can nick the ball by kicking it', () => {
  clearPitch(me, rival);
  rival.place(me.pos.x + 2, 0.7, -EAST);
  Object.assign(rival.input, { yaw: 0, pitch: KICK.levelPitch, pass: true });
  play(0.3);
  expect(match.ball.owner).not.toBe(me.id);
  expect(gap()).toBeGreaterThan(1.6);
});

test('the ball can be walked into the goal', () => {
  me.place(14, 1, EAST);
  match.ball.place(15, 1);
  play(1.5, () => head(me, Math.atan2(ARENA.halfLength + 1 - me.pos.x, -me.pos.z)));
  expect(log).toContainEqual(expect.objectContaining({ type: 'goal', team: 0, scorer: me.id }));
});

test('running into a wall keeps the ball, without rattling', () => {
  for (const [x, z, angle] of [[15, 8, EAST], [5, 9, 0], [15.5, 8.5, EAST / 2], [5, 9, 0.6]]) {
    me.place(x, z, angle);
    match.ball.place(x + Math.sin(angle), z + Math.cos(angle));
    log = [];
    head(me, angle, true);
    play(1.2);
    expect(match.ball.owner).toBe(me.id);
    expect(gap()).toBeLessThan(1.7);
    expect(log.filter((e) => e.type === 'bounce').length).toBeLessThan(4);
  }
});
