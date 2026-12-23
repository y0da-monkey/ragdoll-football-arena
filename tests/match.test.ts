import { beforeAll, beforeEach, expect, test } from 'vitest';
import { ARENA, MATCH } from '../shared/tuning.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Match } from '../shared/sim/Match.ts';
import type { GameEvent } from '../shared/sim/types.ts';
import { run } from './helpers.ts';

let match: Match;
let log: GameEvent[];

const play = (seconds: number, each?: () => void) =>
  run(match, seconds, () => {
    log.push(...match.events);
    each?.();
  });
/** Drop the ball over a goal line. Team 0 scores at +x. */
const score = (team: 0 | 1, by = team * 3) => {
  match.ball.place((team === 0 ? 1 : -1) * (ARENA.halfLength + 1), 0);
  match.ball.touchedBy(by);
  match.step();
};

beforeAll(loadPhysics);
beforeEach(() => {
  match = new Match({ duration: 20 });
  log = [];
});

test('a match starts with three players a side, the ball in the middle and a countdown', () => {
  expect(match.players.map((p) => p.team)).toEqual([0, 0, 0, 1, 1, 1]);
  expect(match.phase).toBe('kickoff');
  match.players[0].input.moveX = 1;
  const before = match.players[0].pos.x;
  play(MATCH.kickoffCountdown - 0.2);
  expect(match.players[0].pos.x).toBeCloseTo(before, 1); // nobody moves early
  expect(match.clock).toBe(20);
  play(0.4);
  expect(match.phase).toBe('playing');
  expect(log.some((e) => e.type === 'kickoff')).toBe(true);
});

test('teams line up in their own halves, mirrored', () => {
  for (const p of match.players) expect(Math.sign(p.pos.x)).toBe(p.team === 0 ? -1 : 1);
  const spots = (team: number) => match.players.filter((p) => p.team === team).map((p) => Math.abs(p.pos.x));
  expect(spots(0)).toEqual(spots(1));
});

test('the clock only runs while the ball is in play', () => {
  play(MATCH.kickoffCountdown + 5);
  expect(match.clock).toBeCloseTo(15, 0);
  score(0);
  const at = match.clock;
  play(2);
  expect(match.phase).toBe('goal');
  expect(match.clock).toBe(at);
});

test('a goal counts once, is celebrated, and play restarts from the middle', () => {
  play(MATCH.kickoffCountdown + 1);
  score(0);
  play(MATCH.celebration - 0.1);
  expect(match.score).toEqual([1, 0]);
  expect(log.filter((e) => e.type === 'goal')).toHaveLength(1);
  play(0.3);
  expect(match.phase).toBe('kickoff');
  expect(match.ball.pos.x).toBeCloseTo(0, 1);
  expect(match.players.every((p) => p.state === 'playing')).toBe(true);
});

test('goals, assists and tackles are counted per player', () => {
  play(MATCH.kickoffCountdown + 1);
  match.ball.place(ARENA.halfLength + 1, 0);
  match.ball.touchedBy(1);
  match.ball.touchedBy(0);
  match.step();
  expect(match.stats[0].goals).toBe(1);
  expect(match.stats[1].assists).toBe(1);
  play(MATCH.celebration + MATCH.kickoffCountdown + 0.5);
  match.players[2].place(0, 5, Math.PI / 2);
  match.players[4].place(2, 5, 0);
  match.players[2].input.tackle = true;
  play(0.5);
  expect(match.stats[2].tackles).toBe(1);
});

test('a goal blows nearby players off their feet but leaves distant ones alone', () => {
  play(MATCH.kickoffCountdown + 1);
  match.players[4].place(17, 1, 0);
  match.players[1].place(-10, 0, 0);
  score(0);
  expect(match.players[4].state).toBe('ragdoll');
  expect(match.players[1].state).toBe('playing');
});

test('when time runs out, the leading team wins', () => {
  play(MATCH.kickoffCountdown + 1);
  score(1);
  play(40);
  expect(match.phase).toBe('ended');
  expect(match.winner).toBe(1);
  expect(log.filter((e) => e.type === 'fulltime')).toHaveLength(1);
});

test('a level match goes to a golden goal', () => {
  match.players.forEach((p) => p.place(p.pos.x, 9, 0)); // keep everyone off the ball
  play(MATCH.kickoffCountdown + 20.5);
  expect(match.phase).toBe('playing');
  expect(match.goldenGoal).toBe(true);
  score(0);
  play(MATCH.celebration + 0.2);
  expect(match.phase).toBe('ended');
  expect(match.winner).toBe(0);
});

test('nobody scoring the golden goal means a draw', () => {
  play(MATCH.kickoffCountdown + 20 + MATCH.goldenGoal + 1);
  expect(match.phase).toBe('ended');
  expect(match.winner).toBeNull();
});

test('a rematch starts clean', () => {
  play(MATCH.kickoffCountdown + 1);
  score(1);
  play(40);
  match.restart();
  expect(match.phase).toBe('kickoff');
  expect(match.score).toEqual([0, 0]);
  expect(match.clock).toBe(20);
  expect(match.goldenGoal).toBe(false);
  expect(match.stats.every((s) => s.goals === 0)).toBe(true);
});
