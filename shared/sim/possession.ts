import { ARENA, BALL, DRIBBLE, PLAYER } from '../tuning.ts';
import { keepInside } from './arenaShape.ts';
import type { Ball } from './Ball.ts';
import { clamp, dirToYaw, lerp, wrapAngle, yawToDir } from './math.ts';
import type { Player } from './Player.ts';
import type { GameEvent } from './types.ts';

const FULL_CYCLE = Math.PI * 2;

/**
 * Decide who has the ball, and let that player's feet carry it along.
 *
 * Whoever gets to a loose ball first has it, and keeps it until they kick it, are knocked over, or
 * somebody takes it off them with a dive or a kick. The ball stays an ordinary physics object the
 * whole time: it rolls, and it can be blocked by walls and by other players.
 */
export function updatePossession(ball: Ball, players: Player[], dt: number, events: GameEvent[]) {
  for (const p of players) if (p.standing && gapTo(p, ball) < 0.06) ball.touchedBy(p.id);

  const holder = ball.owner === null ? null : players[ball.owner];
  let owner = holder && keeps(holder, ball) ? holder : null;
  if (!owner) {
    owner = players.filter((p) => canTake(p, ball, players)).sort((a, b) => flatDistance(a, ball) - flatDistance(b, ball))[0] ?? null;
    if (owner) {
      ball.stride = 0;
      events.push({ type: 'touch', player: owner.id, speed: relativeSpeed(owner, ball), ...ball.pos });
    }
  }
  ball.owner = owner?.id ?? null;
  for (const p of players) p.hasBall = p === owner;
  if (!owner) return;
  ball.touchedBy(owner.id);
  carry(ball, owner, dt, events);
}

/** Free space between the ball's surface and the player's body. */
function gapTo(p: Player, ball: Ball) {
  const reach = PLAYER.height / 2 - PLAYER.radius;
  const dy = Math.max(0, Math.abs(ball.pos.y - p.pos.y) - reach);
  return Math.hypot(ball.pos.x - p.pos.x, dy, ball.pos.z - p.pos.z) - PLAYER.radius - BALL.radius;
}

const flatDistance = (p: Player, ball: Ball) => Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
const relativeSpeed = (p: Player, ball: Ball) => Math.hypot(ball.vel.x - p.vel.x, ball.vel.y, ball.vel.z - p.vel.z);

const keeps = (p: Player, ball: Ball) =>
  p.state === 'playing' && p.kickCooldown === 0 && ball.pos.y < 1.3 && flatDistance(p, ball) < DRIBBLE.keep;

function canTake(p: Player, ball: Ball, players: Player[]) {
  if (p.state !== 'playing' || !p.grounded || p.kickCooldown > 0 || ball.pos.y > 1) return false;
  const distance = flatDistance(p, ball);
  if (distance > DRIBBLE.reach) return false;
  // Players are ready for a pass from their own team. Anything else that fast just bounces off them.
  const { lastKick } = ball;
  const expected = lastKick?.kind === 'pass' && players[lastKick.player].team === p.team;
  if (relativeSpeed(p, ball) > (expected ? DRIBBLE.catchPass : DRIBBLE.catchLoose)) return false;
  const facing = yawToDir(p.yaw);
  const ahead = ((ball.pos.x - p.pos.x) * facing.x + (ball.pos.z - p.pos.z) * facing.z) / (distance || 1);
  return expected || ahead > -0.2 || distance < 0.95;
}

/** How far a running doll's legs swing per metre: 2 PI is one step with each foot. Long strides at a sprint. */
export const strideRate = (speed: number) =>
  lerp(3.3, 2.5, clamp((speed - PLAYER.jogSpeed) / (PLAYER.sprintSpeed - PLAYER.jogSpeed), 0, 1));

/** Roll the ball along in front of the player: one touch with every swing of the right foot. */
function carry(ball: Ball, p: Player, dt: number, events: GameEvent[]) {
  const speed = Math.hypot(p.vel.x, p.vel.z);
  const stride = ball.stride + speed * strideRate(speed) * dt;
  ball.stride = stride % FULL_CYCLE;
  if (stride >= FULL_CYCLE) events.push({ type: 'touch', player: p.id, speed: speed * 0.4, ...ball.pos });

  // Each touch sends the ball a little ahead, then it slows down and the player catches up with it.
  const t = ball.stride / FULL_CYCLE;
  const { jogTouch, sprintTouch } = DRIBBLE;
  const touch = speed < PLAYER.jogSpeed ? (jogTouch * speed) / PLAYER.jogSpeed : lerp(jogTouch, sprintTouch, (speed - PLAYER.jogSpeed) / (DRIBBLE.sprintSpeed - PLAYER.jogSpeed));
  const lead = DRIBBLE.near + (p.charge > 0 ? 0 : touch * 4 * t * (1 - t));

  // Swing it round the body towards the right foot. Working with an angle and a distance, instead of
  // pulling it there in a straight line, keeps it from going through the player in a sharp turn.
  const next = { x: p.pos.x + p.vel.x * dt, z: p.pos.z + p.vel.z * dt };
  const angle = dirToYaw(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
  const distance = flatDistance(p, ball);
  const turn = wrapAngle(freeAngle(next, p.yaw - DRIBBLE.side) - angle);
  const dir = yawToDir(angle + clamp(turn * DRIBBLE.pull, -DRIBBLE.turnSpeed, DRIBBLE.turnSpeed) * dt);
  const reach = distance + (lead - distance) * DRIBBLE.pull * dt;
  const spot = keepInside(next.x + dir.x * reach, next.z + dir.z * reach, BALL.radius);

  const dx = (spot.x - ball.pos.x) / dt - ball.vel.x;
  const dz = (spot.z - ball.pos.z) / dt - ball.vel.z;
  const change = Math.hypot(dx, dz);
  const k = Math.min(1, (DRIBBLE.grip * dt) / (change || 1));
  const vy = ball.vel.y > 0 ? ball.vel.y * 0.7 : ball.vel.y; // take the bounce out of it
  ball.launch({ x: ball.vel.x + dx * k, y: vy, z: ball.vel.z + dz * k }, 1);
}

/** The angle closest to `wanted` at which the ball fits between the player and the walls. */
function freeAngle(at: { x: number; z: number }, wanted: number) {
  const { halfLength, halfWidth, cornerCut } = ARENA;
  if (Math.abs(at.x) < halfLength - cornerCut - 1 && Math.abs(at.z) < halfWidth - cornerCut - 1) return wanted; // nowhere near a wall
  for (let off = 0; off < Math.PI; off += 0.25) {
    for (const angle of [wanted + off, wanted - off]) {
      const dir = yawToDir(angle);
      const x = at.x + dir.x * DRIBBLE.near;
      const z = at.z + dir.z * DRIBBLE.near;
      const inside = keepInside(x, z, BALL.radius);
      if (Math.hypot(inside.x - x, inside.z - z) < 0.05) return angle;
    }
  }
  return wanted;
}
