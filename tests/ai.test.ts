import { beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { ARENA, TICK_RATE } from '../shared/tuning.ts';
import { Bots } from '../shared/ai/Bots.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Match } from '../shared/sim/Match.ts';
import type { GameEvent } from '../shared/sim/types.ts';

const EAST = Math.PI / 2;
let match: Match;
let bots: Bots;
let log: GameEvent[];

beforeAll(loadPhysics);
beforeEach(() => {
  match = new Match();
  match.startPlay();
  bots = new Bots(match);
  log = [];
});

/** Run with bots in control of the given players; everyone else stands still. */
const play = (seconds: number, ids: number[], each?: () => void) => {
  for (let t = 0; t < seconds * TICK_RATE; t++) {
    bots.update(ids);
    match.step();
    log.push(...match.events);
    each?.();
  }
};
/** Park players against the far wall, out of every lane. */
const park = (...ids: number[]) => ids.forEach((id, i) => match.players[id].place(-16 + i * 1.2, 11, 0));

test('a bot with an open goal in front of it scores', () => {
  park(1, 2, 3, 4, 5);
  match.players[0].place(8, 2, EAST);
  match.ball.place(9, 2);
  play(4, [0]);
  expect(match.score[0]).toBe(1);
});

test('an away bot attacks the other way', () => {
  park(0, 1, 2, 4, 5);
  match.players[3].place(-8, 2, -EAST);
  match.ball.place(-9, 2);
  play(4, [3]);
  expect(match.score[1]).toBe(1);
});

test('a bot goes and gets a loose ball', () => {
  park(1, 2, 3, 4, 5);
  match.players[0].place(-10, -6, 0);
  match.ball.place(2, -8);
  let got = false;
  play(4, [0], () => (got ||= match.ball.touches[0] === 0));
  expect(got).toBe(true);
});

test('a bot dives at opponents who run at it with the ball', () => {
  for (let i = 0; i < 5; i++) {
    park(1, 2, 4, 5);
    match.players[0].place(-9, i - 2, EAST);
    match.players[3].place(3, 0, -EAST);
    match.ball.place(2.1, 0.2);
    play(2.2, [0], () => (match.players[3].input.moveX = -1));
  }
  expect(log.some((e) => e.type === 'dive' && e.player === 0)).toBe(true);
});

test('somebody who just stands there with the ball soon loses it', () => {
  for (let seed = 1; seed <= 10; seed++) {
    match = new Match();
    match.startPlay();
    bots = new Bots(match, 'normal', seed);
    match.players[0].place(-5, 0, EAST);
    match.ball.place(-4, 0);
    let kept = 0;
    play(15, [1, 2, 3, 4, 5], () => (kept += match.ball.owner === 0 ? 1 / TICK_RATE : 0));
    expect(kept, `match ${seed}`).toBeLessThan(7);
  }
});

test('nobody can simply sprint through a whole team with the ball, though it gets easier on easy', () => {
  const goalsFrom30Runs = (difficulty: 'easy' | 'normal' | 'hard') => {
    let goals = 0;
    for (let i = 0; i < 30; i++) {
      const match = new Match();
      match.startPlay();
      const bots = new Bots(match, difficulty, i + 1);
      const me = match.players[0];
      me.place(-8, (i % 5) * 2 - 4, EAST);
      match.ball.place(-7, (i % 5) * 2 - 4);
      for (let t = 0; t < 6 * TICK_RATE && match.phase === 'playing'; t++) {
        bots.update([1, 2, 3, 4, 5]);
        const goal = Math.atan2(ARENA.halfLength + 0.5 - me.pos.x, -me.pos.z);
        me.input = { ...me.input, moveX: Math.sin(goal), moveZ: Math.cos(goal), yaw: goal, sprint: true };
        match.step();
      }
      goals += match.score[0];
      match.dispose();
    }
    return goals;
  };
  const [easy, normal, hard] = (['easy', 'normal', 'hard'] as const).map(goalsFrom30Runs);
  expect(normal).toBeLessThan(13);
  expect(hard).toBeLessThan(7);
  expect(easy).toBeGreaterThan(normal);
});

test('a bot under pressure passes to a teammate in space', () => {
  park(2, 5);
  let passes = 0;
  for (let i = 0; i < 6; i++) {
    match.players[0].place(4, -3, EAST);
    match.players[3].place(6.4, -3.4, -EAST);
    match.players[4].place(6.4, -2.2, -EAST);
    match.players[1].place(9, 5, EAST);
    match.ball.place(5, -3);
    play(1.2, [0]);
    passes += log.filter((e) => e.type === 'kick' && e.player === 0 && e.kind === 'pass').length;
    log = [];
  }
  expect(passes).toBeGreaterThanOrEqual(2);
});

test('the last bot back stands between the ball and its own goal', () => {
  match.players[0].place(2, 0, EAST);
  match.players[1].place(-6, 5, EAST);
  match.players[2].place(-14, 6, EAST);
  match.players[3].place(6, 3, -EAST);
  match.ball.place(5, 3);
  play(2, [0, 1, 2]);
  const last = match.players.slice(0, 3).reduce((a, b) => (a.pos.x < b.pos.x ? a : b));
  expect(last.pos.x).toBeLessThan(match.ball.pos.x - 3);
  expect(Math.abs(last.pos.z)).toBeLessThan(6);
});

test('bots leave the ball to a human teammate who is closer to it', () => {
  park(3, 4, 5);
  match.players[0].place(0, 0, EAST); // the human, standing still on the ball
  match.players[1].place(-5, 4, EAST);
  match.players[2].place(-5, -4, EAST);
  match.ball.place(0.9, 0.1);
  let stolen = false;
  play(3, [1, 2], () => (stolen ||= match.ball.touches[0] === 1 || match.ball.touches[0] === 2));
  expect(stolen).toBe(false);
});

describe.each(['easy', 'normal', 'hard'] as const)('a full %s match', (difficulty) => {
  test('runs to the end with a sensible spread of players and no stuck ball', () => {
    match = new Match({ duration: 90 });
    bots = new Bots(match, difficulty);
    let ticks = 0;
    let crowded = 0;
    let stillFor = 0;
    let longestStill = 0;
    const last = { x: 0, z: 0 };
    while (match.phase !== 'ended' && ticks < 400 * TICK_RATE) {
      bots.update([0, 1, 2, 3, 4, 5]);
      match.step();
      ticks++;
      const { ball, players } = match;
      for (const p of players) {
        expect(Number.isFinite(p.pos.x + p.pos.y + p.pos.z + p.yaw)).toBe(true);
        expect(Math.hypot(p.input.moveX, p.input.moveZ)).toBeLessThan(1.01);
        expect(Math.abs(p.pos.x)).toBeLessThan(ARENA.halfLength + ARENA.goalDepth);
      }
      if (match.phase !== 'playing') continue;
      const near = (team: number) =>
        players.filter((p) => p.team === team && Math.hypot(p.pos.x - ball.pos.x, p.pos.z - ball.pos.z) < 3.5).length;
      if (near(0) === 3 || near(1) === 3) crowded++;
      stillFor = Math.hypot(ball.pos.x - last.x, ball.pos.z - last.z) < 1 ? stillFor + 1 : 0;
      if (stillFor === 0) Object.assign(last, { x: ball.pos.x, z: ball.pos.z });
      longestStill = Math.max(longestStill, stillFor);
    }
    expect(match.phase).toBe('ended');
    expect(crowded / ticks).toBeLessThan(0.12); // a whole team bunched round the ball is rare
    expect(longestStill / TICK_RATE).toBeLessThan(6);
  });
});

test('hard bots beat easy bots', () => {
  const total = [0, 0];
  for (let i = 0; i < 4; i++) {
    match = new Match({ duration: 120 });
    const home = new Bots(match, 'hard', i);
    const away = new Bots(match, 'easy', i + 50);
    while (match.phase !== 'ended') {
      home.update([0, 1, 2]);
      away.update([3, 4, 5]);
      match.step();
    }
    total[0] += match.score[0];
    total[1] += match.score[1];
  }
  expect(total[0]).toBeGreaterThan(total[1] * 1.5);
});
