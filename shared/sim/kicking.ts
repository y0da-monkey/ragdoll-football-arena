import { ARENA, BALL, DRIBBLE, KICK, PASS, PLAYER } from '../tuning.ts';
import { keepInside } from './arenaShape.ts';
import type { Ball } from './Ball.ts';
import { clamp, lerp, wrapAngle, yawToDir } from './math.ts';
import type { Player } from './Player.ts';
import type { GameEvent } from './types.ts';

/** Read a player's shoot and pass buttons and kick the ball when it is within reach. */
export function updateKicking(p: Player, players: Player[], ball: Ball, dt: number, events: GameEvent[]) {
  p.kickCooldown = Math.max(0, p.kickCooldown - dt);
  const { input } = p;
  if (p.state !== 'playing') {
    p.charge = 0;
    p.wantedKick = null;
    p.passHeld = input.pass;
    return;
  }

  if (input.shoot && p.kickCooldown === 0) {
    p.charge = Math.min(KICK.chargeTime, p.charge + dt);
  } else if (p.charge > 0) {
    if (!input.shoot) p.wantedKick = { kind: 'shot', power: p.charge / KICK.chargeTime, timeLeft: KICK.buffer };
    p.charge = 0;
  }
  if (input.pass && !p.passHeld) p.wantedKick = { kind: 'pass', power: 0, timeLeft: KICK.buffer };
  p.passHeld = input.pass;

  const want = p.wantedKick;
  if (!want) return;
  if (canKick(p, ball)) {
    if (ball.owner !== null) players[ball.owner].kickCooldown = DRIBBLE.robbed;
    if (want.kind === 'shot') shoot(p, ball, want.power, events);
    else pass(p, players, ball, events);
    p.kickCooldown = want.kind === 'shot' ? KICK.cooldown : PASS.cooldown;
    p.wantedKick = null;
    return;
  }
  want.timeLeft -= dt;
  if (want.timeLeft <= 0) {
    events.push({ type: 'swing', player: p.id }); // kicked thin air
    p.wantedKick = null;
  }
}

/** Is the ball close enough to kick right now? The HUD lights up the crosshair with this too. */
export function canKick(p: Player, ball: Ball) {
  if (p.state !== 'playing' || p.kickCooldown > 0) return false;
  if (ball.owner === p.id) return true;
  const dx = ball.pos.x - p.pos.x;
  const dz = ball.pos.z - p.pos.z;
  // Measure from the nearest point of the body, so headers and low balls both count.
  const dy = ball.pos.y - clamp(ball.pos.y, p.pos.y - 0.6, p.pos.y + 0.7);
  const distance = Math.hypot(dx, dy, dz);
  if (distance > KICK.reach) return false;
  const aim = yawToDir(p.input.yaw);
  // A ball behind your back can only be kicked when it is right at your feet.
  return dx * aim.x + dz * aim.z > -0.45 * distance || distance < 0.95;
}

function shoot(p: Player, ball: Ball, power: number, events: GameEvent[]) {
  const lookUp = (p.input.pitch - KICK.levelPitch) * KICK.pitchToLoft;
  const loft = clamp(lerp(KICK.minLoft, KICK.maxLoft, power) + lookUp, 0, 0.95);
  strike(p, ball, p.input.yaw, loft, lerp(KICK.minSpeed, KICK.maxSpeed, power), 0.35);
  ball.lastKick = { player: p.id, kind: 'shot', target: null, age: 0 };
  events.push({ type: 'kick', player: p.id, kind: 'shot', power, target: null, ...ball.pos });
}

function pass(p: Player, players: Player[], ball: Ball, events: GameEvent[]) {
  const mate = bestReceiver(p, players);
  let yaw = p.input.yaw;
  let speed = 12;
  if (mate) {
    // Play it into their path rather than to where they are now. How long it takes depends on where
    // that is, and the other way round, so work it out in a few rounds.
    let spot = { x: mate.pos.x, z: mate.pos.z };
    for (let round = 0; round < 3; round++) {
      const distance = Math.hypot(spot.x - ball.pos.x, spot.z - ball.pos.z);
      speed = clamp(5.5 + distance * 0.85, PASS.minSpeed, PASS.maxSpeed);
      const time = -Math.log(Math.max(0.1, 1 - (distance * BALL.rollDrag) / speed)) / BALL.rollDrag; // it slows down on the way
      spot = keepInside(mate.pos.x + mate.vel.x * time, mate.pos.z + mate.vel.z * time, 1);
    }
    yaw = Math.atan2(spot.x - ball.pos.x, spot.z - ball.pos.z);
  }
  strike(p, ball, yaw, PASS.loft, speed, 1);
  const target = mate?.id ?? null;
  ball.lastKick = { player: p.id, kind: 'pass', target, age: 0 };
  events.push({ type: 'kick', player: p.id, kind: 'pass', power: speed / PASS.maxSpeed, target, ...ball.pos });
}

/** The teammate closest to where the player is looking; near ones win ties. */
function bestReceiver(p: Player, players: Player[]) {
  let best: Player | null = null;
  let bestScore = PASS.cone;
  for (const mate of players) {
    if (mate === p || mate.team !== p.team || !mate.standing) continue;
    const dx = mate.pos.x - p.pos.x;
    const dz = mate.pos.z - p.pos.z;
    const angle = Math.abs(wrapAngle(Math.atan2(dx, dz) - p.input.yaw));
    const score = angle + Math.hypot(dx, dz) * 0.008;
    if (angle < PASS.cone && score < bestScore) {
      best = mate;
      bestScore = score;
    }
  }
  return best;
}

function strike(p: Player, ball: Ball, yaw: number, loft: number, speed: number, roll: number) {
  const dir = yawToDir(yaw);
  const ahead = (ball.pos.x - p.pos.x) * dir.x + (ball.pos.z - p.pos.z) * dir.z;
  if (ahead < 0.3) {
    // The kicker's own body is in the way: hook the ball round to the front foot first.
    const step = PLAYER.radius + 0.42;
    const x = clamp(p.pos.x + dir.x * step, -ARENA.halfLength + 0.4, ARENA.halfLength - 0.4);
    const z = clamp(p.pos.z + dir.z * step, -ARENA.halfWidth + 0.4, ARENA.halfWidth - 0.4);
    ball.body.setTranslation({ x, y: ball.pos.y, z }, true);
    Object.assign(ball.pos, { x, z });
  }
  const flat = Math.cos(loft) * speed;
  ball.launch({ x: dir.x * flat + p.vel.x * 0.15, y: Math.sin(loft) * speed, z: dir.z * flat + p.vel.z * 0.15 }, roll);
  ball.owner = null;
  ball.touchedBy(p.id);
}
