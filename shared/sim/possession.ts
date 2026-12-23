import { BALL, DRIBBLE, PLAYER } from '../tuning.ts';
import type { Ball } from './Ball.ts';
import { yawToDir } from './math.ts';
import type { Player } from './Player.ts';

/**
 * Decide who has the ball, and let that player steer it with small touches.
 *
 * There is no glue: the ball stays an ordinary physics object, and a dribbling player can only
 * change its speed by a limited amount per second. Turn too sharply, sprint, or get crowded, and it
 * rolls away.
 */
export function updatePossession(ball: Ball, players: Player[], dt: number) {
  for (const p of players) if (p.standing && gapTo(p, ball) < 0.06) ball.touchedBy(p.id);

  const close = players.filter((p) => canControl(p, ball));
  const contested = close.some((p) => p.team !== close[0].team);
  if (!close.length || contested) {
    ball.owner = null;
    return;
  }
  const owner = close.reduce((a, b) => (flatDistance(a, ball) <= flatDistance(b, ball) ? a : b));
  ball.owner = owner.id;
  ball.touchedBy(owner.id);
  nudge(ball, owner, dt);
}

/** Free space between the ball's surface and the player's body. */
function gapTo(p: Player, ball: Ball) {
  const reach = PLAYER.height / 2 - PLAYER.radius;
  const dy = Math.max(0, Math.abs(ball.pos.y - p.pos.y) - reach);
  return Math.hypot(ball.pos.x - p.pos.x, dy, ball.pos.z - p.pos.z) - PLAYER.radius - BALL.radius;
}

const flatDistance = (p: Player, ball: Ball) => Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);

function canControl(p: Player, ball: Ball) {
  if (p.state !== 'playing' || !p.grounded || p.kickCooldown > 0 || ball.pos.y > 1) return false;
  const distance = flatDistance(p, ball);
  if (distance > DRIBBLE.radius) return false;
  const relative = Math.hypot(ball.vel.x - p.vel.x, ball.vel.y, ball.vel.z - p.vel.z);
  if (relative > DRIBBLE.maxRelativeSpeed) return false;
  const facing = yawToDir(p.yaw);
  const ahead = ((ball.pos.x - p.pos.x) * facing.x + (ball.pos.z - p.pos.z) * facing.z) / (distance || 1);
  return ahead > -0.2 || distance < 0.85;
}

function nudge(ball: Ball, p: Player, dt: number) {
  const facing = yawToDir(p.yaw);
  const lead = p.input.sprint ? DRIBBLE.sprintLead : DRIBBLE.lead;
  const grip = p.input.sprint ? DRIBBLE.sprintTouch : DRIBBLE.touch;
  const footX = p.pos.x + facing.x * lead - facing.z * DRIBBLE.side;
  const footZ = p.pos.z + facing.z * lead + facing.x * DRIBBLE.side;
  const dx = p.vel.x + (footX - ball.pos.x) * 6 - ball.vel.x;
  const dz = p.vel.z + (footZ - ball.pos.z) * 6 - ball.vel.z;
  const change = Math.hypot(dx, dz);
  const k = change > grip * dt ? (grip * dt) / change : 1;
  ball.vel.x += dx * k;
  ball.vel.z += dz * k;
  ball.body.setLinvel(ball.vel, true);
}
