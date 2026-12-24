import { BALL, DRIBBLE, PLAYER, RAGDOLL, TACKLE } from '../tuning.ts';
import type { Ball } from './Ball.ts';
import { yawToDir } from './math.ts';
import type { Player } from './Player.ts';
import type { GameEvent } from './types.ts';

/**
 * Everything that can knock a player over. Runs after each physics step. A predicting client only
 * works out what a dive does to the ball, and leaves it to the server to say who falls.
 */
export function updateContacts(players: Player[], ball: Ball, events: GameEvent[], predicted: boolean) {
  for (const p of players) {
    if (p.state !== 'diving') continue;
    tackleBall(p, players, ball, events);
    if (!predicted) tackleMan(p, players, events);
  }
  if (predicted) return;
  for (let i = 0; i < players.length; i++) {
    for (let k = i + 1; k < players.length; k++) collide(players[i], players[k], events);
  }
  for (const p of players) {
    if (!p.vulnerable) continue;
    hitByBall(p, ball, events);
    if (p.vulnerable && !p.grounded) landOn(p, players, ball, events);
    if (p.vulnerable && !p.grounded) splat(p, events);
  }
}

/** The part of a diving player that does the tackling: just ahead of the chest. */
function front(diver: Player) {
  const dir = yawToDir(diver.yaw);
  return { dir, x: diver.pos.x + dir.x * 0.45, z: diver.pos.z + dir.z * 0.45 };
}

function tackleBall(diver: Player, players: Player[], ball: Ball, events: GameEvent[]) {
  const { dir, x, z } = front(diver);
  if (diver.dive.ball || ball.pos.y > 1.6 || Math.hypot(ball.pos.x - x, ball.pos.z - z) > TACKLE.ballReach) return;
  diver.dive.ball = true;
  if (ball.owner !== null) players[ball.owner].kickCooldown = DRIBBLE.robbed;
  // Mostly forwards, but also away from the diver, so the angle of the tackle matters.
  const side = (ball.pos.x - diver.pos.x) * -dir.z + (ball.pos.z - diver.pos.z) * dir.x;
  ball.launch({ x: dir.x * 12 - dir.z * side * 5, y: 2.5, z: dir.z * 12 + dir.x * side * 5 }, 0.6);
  ball.owner = null;
  ball.touchedBy(diver.id);
  ball.lastKick = { player: diver.id, kind: 'poke', target: null, age: 0 };
  events.push({ type: 'kick', player: diver.id, kind: 'poke', power: 0.4, target: null, ...ball.pos });
}

function tackleMan(diver: Player, players: Player[], events: GameEvent[]) {
  const { dir, x, z } = front(diver);
  for (const victim of players) {
    if (victim.team === diver.team || !victim.vulnerable) continue;
    if (Math.abs(victim.pos.y - diver.pos.y) > 1.2) continue;
    if (Math.hypot(victim.pos.x - x, victim.pos.z - z) > TACKLE.reach) continue;
    diver.dive.hit = true;
    const push = { x: dir.x * TACKLE.shove, y: TACKLE.victimLift, z: dir.z * TACKLE.shove };
    victim.knockDown(push, 'tackle', diver.id, events);
  }
}

function collide(a: Player, b: Player, events: GameEvent[]) {
  if (!a.standing || !b.standing) return;
  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;
  const distance = Math.hypot(dx, dz) || 0.01;
  if (distance > PLAYER.radius * 2 + 0.08 || Math.abs(a.pos.y - b.pos.y) > 1.3) return;
  const nx = dx / distance;
  const nz = dz / distance;
  // How fast each was moving towards the other just before they touched.
  const speedA = a.approach.x * nx + a.approach.z * nz;
  const speedB = -(b.approach.x * nx + b.approach.z * nz);
  const closing = speedA + speedB;

  let limit = RAGDOLL.collisionSpeed;
  if (a.team === b.team) limit *= RAGDOLL.teammateFactor;
  if (!a.grounded || !b.grounded) limit *= RAGDOLL.airborneFactor;
  if (closing > limit) {
    // The slower one loses the duel. If it was even, nobody wins.
    const shove = closing * 0.5;
    const by = (p: Player) => (a.team === b.team ? null : p.id);
    const even = Math.abs(speedA - speedB) < 2.5;
    if (a.vulnerable && (even || speedA < speedB)) a.knockDown({ x: -nx * shove, y: 2.6, z: -nz * shove }, 'collision', by(b), events);
    if (b.vulnerable && (even || speedB < speedA)) b.knockDown({ x: nx * shove, y: 2.6, z: nz * shove }, 'collision', by(a), events);
  } else if (closing > RAGDOLL.bumpSpeed && a.bumpCooldown <= 0 && b.bumpCooldown <= 0) {
    a.bumpCooldown = b.bumpCooldown = 0.35;
    events.push({ type: 'bump', a: a.id, b: b.id, speed: closing, nx, nz });
  }
}

function hitByBall(p: Player, ball: Ball, events: GameEvent[]) {
  if (ball.owner === p.id) return; // they are just bringing a hard pass under control
  if (ball.lastKick?.player === p.id && ball.lastKick.age < 0.6) return;
  const v = ball.approach;
  const relative = Math.hypot(v.x - p.approach.x, v.y - p.approach.y, v.z - p.approach.z);
  const limit = RAGDOLL.ballSpeed * (p.grounded ? 1 : 0.8);
  if (relative < limit) return;
  const dy = Math.max(0, Math.abs(ball.pos.y - p.pos.y) - (PLAYER.height / 2 - PLAYER.radius));
  if (Math.hypot(ball.pos.x - p.pos.x, dy, ball.pos.z - p.pos.z) > PLAYER.radius + BALL.radius + 0.12) return;
  const kicker = ball.lastKick && ball.lastKick.age < 2 ? ball.lastKick.player : null;
  const by = kicker === p.id ? null : kicker; // off the wall and back in their own face
  p.knockDown({ x: v.x * 0.3, y: 2.4, z: v.z * 0.3 }, 'ball', by, events);
}

/** Coming down on top of the ball, or on somebody's head. */
function landOn(p: Player, players: Player[], ball: Ball, events: GameEvent[]) {
  if (p.approach.y > -1) return;
  const feet = p.pos.y - PLAYER.height / 2;
  const over = (o: { pos: { x: number; z: number } }) => Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
  if (over(ball) < 0.5 && Math.abs(feet - ball.pos.y - BALL.radius) < 0.22) {
    const dir = yawToDir(p.yaw);
    ball.launch({ x: -dir.x * 7, y: 1, z: -dir.z * 7 }, 1); // it squirts out backwards
    ball.touchedBy(p.id);
    p.knockDown({ x: dir.x * 2.5, y: 3.4, z: dir.z * 2.5 }, 'slip', null, events);
    return;
  }
  const under = players.find((o) => o !== p && o.standing && over(o) < 0.6 && p.pos.y - o.pos.y > 1.3 && p.pos.y - o.pos.y < 1.85);
  if (!under) return;
  const dir = yawToDir(p.yaw);
  p.knockDown({ x: dir.x * 3, y: 2.5, z: dir.z * 3 }, 'slip', null, events);
  if (under.vulnerable) under.knockDown({ x: -dir.x * 2, y: 1, z: -dir.z * 2 }, 'collision', under.team === p.team ? null : p.id, events);
}

/** A wall that stops a flying player dead. */
function splat(p: Player, events: GameEvent[]) {
  const lostX = p.approach.x - p.vel.x;
  const lostZ = p.approach.z - p.vel.z;
  if (Math.hypot(lostX, lostZ) < RAGDOLL.splatSpeed) return;
  p.knockDown({ x: -p.approach.x * 0.35, y: 1.5, z: -p.approach.z * 0.35 }, 'splat', null, events);
}
