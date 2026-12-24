import { ARENA, KICK } from '../tuning.ts';
import { clamp, dirToYaw, lerp, wrapAngle } from '../sim/math.ts';
import type { Match } from '../sim/Match.ts';
import type { Player } from '../sim/Player.ts';
import { idleInput, type PlayerInput } from '../sim/types.ts';
import { distance, interception, laneWidth, nearestDistance, predictBall, type BallMemory, type Spot } from './senses.ts';
import type { Skill } from './skills.ts';
import type { Role } from './TeamPlan.ts';

const { halfLength: L, halfWidth: W, goalHalfWidth: G } = ARENA;

/** Everything a bot takes into account for one decision. */
export interface Situation {
  match: Match;
  me: Player;
  role: Role;
  ball: BallMemory;
  /** A human teammate pressing the pass button without the ball: "over here!" */
  caller: Player | null;
  dt: number;
}

/** One bot's head: turns the situation into the same input a human would give. */
export class Brain {
  /** A shot being charged: where to, and for how much longer. */
  private shot: { yaw: number; pitch: number; hold: number } | null = null;
  private untilThought = 0;
  private wander = 0;

  constructor(private readonly skill: Skill, private readonly random: () => number) {}

  think(s: Situation): PlayerInput {
    const { me, match } = s;
    const input = idleInput();
    input.yaw = me.yaw;
    input.pitch = KICK.levelPitch;
    if (!me.standing) {
      this.shot = null;
      return input;
    }
    this.untilThought -= s.dt;
    const deciding = this.untilThought <= 0;
    if (deciding) {
      this.untilThought = this.skill.thinkTime * (0.7 + this.random() * 0.6);
      this.wander = this.random() * 2 - 1;
    }

    const real = match.ball;
    const atFeet = distance(me.pos, real.pos) < KICK.reach - 0.1 && real.pos.y < 1.9;
    if (this.shot) this.keepCharging(s, input);
    else if (me.hasBall || (atFeet && real.owner === null)) this.withBall(s, input, deciding);
    else {
      if (s.role === 'chase') this.chase(s, input);
      else if (s.role === 'support') this.support(s, input);
      else this.guard(s, input);
      if (deciding) this.diveIn(s, input);
    }
    return input;
  }

  // ---- With the ball -------------------------------------------------------------------------

  private withBall(s: Situation, input: PlayerInput, deciding: boolean) {
    const { me, match } = s;
    const goal = this.goalOf(me, true);
    const foes = this.foesOf(s);
    const ball = match.ball.pos;
    const pressure = nearestDistance(me.pos, foes);
    const range = distance(ball, goal);

    if (deciding) {
      const target = this.bestShot(ball, goal, foes);
      const sure = target.room > 0.8 || range < 5.5;
      // With nobody close, carry the ball nearer to the goal first.
      const shootFrom = this.skill.shootRange * (pressure > 3 ? 0.6 : 1);
      if (range < shootFrom && sure) return this.startShot(s, input, target, range);

      const pass = this.bestPass(s, foes, range);
      if (pass && (pass.value > 1.7 || (pressure < 3.2 && pass.value > 0.7))) {
        input.yaw = dirToYaw(pass.mate.pos.x - ball.x, pass.mate.pos.z - ball.z);
        input.pass = true;
        return;
      }
      const nearOwnGoal = distance(me.pos, this.goalOf(me, false)) < 9;
      if (nearOwnGoal && pressure < 2.6) {
        // Get it out of there: long, high and roughly forwards.
        return this.startShot(s, input, { x: goal.x, z: this.wander * 8 }, 14, 0.3);
      }
      if (range < this.skill.shootRange && pressure < 1.8 && target.room > 0.45) return this.startShot(s, input, target, range);
    }
    this.dribble(s, input, goal, foes);
  }

  /** Run at the goal, bending away from opponents and walls. */
  private dribble(s: Situation, input: PlayerInput, goal: Spot, foes: Player[]) {
    const { me } = s;
    const range = distance(me.pos, goal) || 1;
    let x = (goal.x - me.pos.x) / range;
    let z = (goal.z + this.wander * 3 - me.pos.z) / range;
    let clear = true;
    for (const foe of foes) {
      const dx = foe.pos.x - me.pos.x;
      const dz = foe.pos.z - me.pos.z;
      const gap = Math.hypot(dx, dz) || 1;
      if (foe.limp || gap > 5.5 || dx * x + dz * z < 0) continue;
      clear = false;
      // Go round on whichever side already has more room.
      const side = dx * z - dz * x > 0 ? 1 : -1;
      const push = ((5.5 - gap) / 5.5) * 1.7;
      x += (-dz / gap) * side * push;
      z += (dx / gap) * side * push;
    }
    if (Math.abs(me.pos.z) > W - 2.2) z -= Math.sign(me.pos.z) * 0.8;
    this.steer(input, x, z, 1);
    input.sprint = clear && range > 10 && this.skill.sprint > 0.5;
    input.yaw = dirToYaw(input.moveX, input.moveZ);
  }

  private bestShot(ball: Spot, goal: Spot, foes: Player[]) {
    let best = { x: goal.x, z: 0, room: -1 };
    // Straight down the middle unless a corner is clearly more open.
    for (const z of [0, -0.35, 0.35, -0.72, 0.72].map((k) => k * G)) {
      const room = laneWidth(ball, { x: goal.x, z }, foes);
      if (room > best.room + 0.05) best = { x: goal.x, z, room };
    }
    return best;
  }

  private startShot(s: Situation, input: PlayerInput, target: Spot, range: number, extraLoft = 0) {
    const { pos } = s.match.ball;
    const error = (this.random() + this.random() - 1) * this.skill.aimError;
    const power = clamp(range / 15 + 0.15, 0.35, 1);
    // Looking higher lifts the ball: mix up low drives and shots under the bar.
    const lift = extraLoft || (range > 6 ? this.random() * 0.13 : 0);
    this.shot = {
      yaw: dirToYaw(target.x - pos.x, target.z - pos.z) + error,
      pitch: KICK.levelPitch + lift + Math.abs(error) * 0.4,
      hold: power * KICK.chargeTime,
    };
    this.keepCharging(s, input);
  }

  private keepCharging(s: Situation, input: PlayerInput) {
    const shot = this.shot!;
    input.yaw = shot.yaw;
    input.pitch = shot.pitch;
    shot.hold -= s.dt;
    // Stay with the ball while winding up.
    const ball = s.match.ball.pos;
    this.steer(input, ball.x - s.me.pos.x + Math.sin(shot.yaw) * 0.6, ball.z - s.me.pos.z + Math.cos(shot.yaw) * 0.6, 0.8);
    input.shoot = shot.hold > 0;
    if (!input.shoot || distance(s.me.pos, ball) > 3) this.shot = null;
  }

  private bestPass(s: Situation, foes: Player[], myRange: number) {
    const { me, match } = s;
    const goal = this.goalOf(me, true);
    let best: { mate: Player; value: number } | null = null;
    for (const mate of match.players) {
      if (mate === me || mate.team !== me.team || !mate.standing) continue;
      const gap = distance(me.pos, mate.pos);
      const lane = laneWidth(match.ball.pos, mate.pos, foes);
      if (gap < 3.5 || gap > 24 || lane < 0.9) continue;
      const space = Math.min(6, nearestDistance(mate.pos, foes));
      let value = (myRange - distance(mate.pos, goal)) * 0.13 + space * 0.22 + Math.min(3, lane) * 0.15 - 0.6;
      if (mate === s.caller) value += 2;
      if (!best || value > best.value) best = { mate, value };
    }
    return best;
  }

  // ---- Without the ball ----------------------------------------------------------------------

  private chase(s: Situation, input: PlayerInput) {
    const { me, match, ball } = s;
    const foes = this.foesOf(s);
    const carrier = foes.find((f) => f.id === match.ball.owner);
    if (carrier) return this.press(s, input, carrier);

    const meet = interception(me, ball);
    const gap = distance(me.pos, meet);
    const goal = this.goalOf(me, true);
    const attack = { x: (goal.x - meet.x) / (distance(goal, meet) || 1), z: (goal.z - meet.z) / (distance(goal, meet) || 1) };
    // Arrive on the side of the ball that faces the other goal, walking round it if needed.
    const target = { x: meet.x - attack.x * 0.6, z: meet.z - attack.z * 0.6 };
    const wrongSide = (me.pos.x - meet.x) * attack.x + (me.pos.z - meet.z) * attack.z > 0.2;
    if (wrongSide && gap < 3) {
      const side = (me.pos.x - meet.x) * -attack.z + (me.pos.z - meet.z) * attack.x > 0 ? 1 : -1;
      target.x += -attack.z * side * 1.1;
      target.z += attack.x * side * 1.1;
    }
    this.goTo(s, input, target);
    input.sprint = gap > 2.2 && this.skill.sprint > 0.4;
    input.yaw = dirToYaw(goal.x - me.pos.x, goal.z - me.pos.z);

    // Go up for a header.
    const drop = match.ball.pos.y;
    if (distance(me.pos, match.ball.pos) < 1.3 && drop > 1.7 && drop < 3.2 && match.ball.vel.y < 0 && this.skill.sprint > 0.4) {
      input.jump = true;
    }
  }

  /** Close down the player with the ball. */
  private press(s: Situation, input: PlayerInput, carrier: Player) {
    const { me } = s;
    const ownGoal = this.goalOf(me, false);
    const ahead = { x: carrier.pos.x + carrier.vel.x * 0.25, z: carrier.pos.z + carrier.vel.z * 0.25 };
    const back = distance(ownGoal, ahead) || 1;
    const target = { x: ahead.x + ((ownGoal.x - ahead.x) / back) * 0.9, z: ahead.z + ((ownGoal.z - ahead.z) / back) * 0.9 };
    this.goTo(s, input, target);
    input.sprint = distance(me.pos, ahead) > 3 && this.skill.sprint > 0.4;
  }

  /**
   * Throw a tackle when whoever has the ball comes within range. The last man cannot afford to wait for a good moment,
   * and nobody has to wait for somebody who just stands there.
   */
  private diveIn(s: Situation, input: PlayerInput) {
    const { me, match } = s;
    const carrier = this.foesOf(s).find((f) => f.hasBall);
    if (!carrier || !carrier.vulnerable || me.tackleCooldown > 0) return;
    const ahead = { x: carrier.pos.x + carrier.vel.x * 0.2, z: carrier.pos.z + carrier.vel.z * 0.2 };
    const gap = distance(me.pos, ahead);
    const towards = dirToYaw(ahead.x - me.pos.x, ahead.z - me.pos.z);
    const lastMan = s.role === 'anchor' && distance(match.ball.pos, this.goalOf(me, false)) < 9;
    const wait = !lastMan && Math.hypot(carrier.vel.x, carrier.vel.z) > 1;
    if (gap > 3.1 || (wait && (gap < 1 || Math.abs(wrapAngle(towards - me.yaw)) > 0.5))) return;
    if (this.random() > this.skill.tackle * (lastMan || carrier.charge > 0 ? 2 : 1)) return;
    input.moveX = Math.sin(towards);
    input.moveZ = Math.cos(towards);
    input.tackle = true;
  }

  private support(s: Situation, input: PlayerInput) {
    const { me, match, ball } = s;
    const foes = this.foesOf(s);
    const dir = me.team === 0 ? 1 : -1;
    const weHaveIt = match.ball.owner !== null && match.players[match.ball.owner].team === me.team;
    const theyHaveIt = foes.some((f) => f.id === match.ball.owner);

    if (theyHaveIt) {
      // Mark whoever they would like to pass to, from the goal side.
      const ownGoal = this.goalOf(me, false);
      const threat = foes
        .filter((f) => f.id !== match.ball.owner && !f.limp)
        .reduce<Player | null>((a, b) => (a && distance(a.pos, ownGoal) < distance(b.pos, ownGoal) ? a : b), null);
      if (threat) {
        const back = distance(ownGoal, threat.pos) || 1;
        const k = Math.min(1, 1.8 / back);
        this.goTo(s, input, { x: lerp(threat.pos.x, ownGoal.x, k), z: lerp(threat.pos.z, ownGoal.z, k) });
        input.sprint = distance(me.pos, threat.pos) > 5 && this.skill.sprint > 0.4;
        return;
      }
    }
    // Get open: ahead of the ball, on the side with the clearest line to it.
    const aheadBy = weHaveIt ? 7 : 3.5;
    let best: Spot = me.pos;
    let bestValue = -Infinity;
    for (const z of [-7, -3.5, 0, 3.5, 7]) {
      const spot = { x: clamp(ball.pos.x + dir * aheadBy, -L + 4, L - 4), z };
      const value =
        Math.min(3, laneWidth(ball.pos, spot, foes)) +
        Math.min(5, nearestDistance(spot, foes)) * 0.5 -
        distance(spot, me.pos) * 0.12 -
        (Math.abs(z - ball.pos.z) < 3 ? 1.5 : 0);
      if (value > bestValue) {
        best = spot;
        bestValue = value;
      }
    }
    this.goTo(s, input, best);
    input.sprint = distance(me.pos, best) > 6 && this.skill.sprint > 0.6;
  }

  /** Stay between the ball and the goal, and throw a body in the way of shots. */
  private guard(s: Situation, input: PlayerInput) {
    const { me, ball } = s;
    const goal = this.goalOf(me, false);
    const dir = me.team === 0 ? 1 : -1;

    const incoming = -ball.vel.x * dir;
    if (incoming > 7) {
      const time = (ball.pos.x - (goal.x + dir * 0.9)) * dir / incoming;
      const cross = predictBall(ball, Math.max(0, time));
      if (time > 0 && time < 1.3 && Math.abs(cross.z) < G + 1) {
        this.goTo(s, input, { x: goal.x + dir * 0.9, z: clamp(cross.z, -G, G) });
        input.sprint = this.skill.sprint > 0.4;
        input.jump = time < 0.35 && cross.y > 1.5 && Math.abs(me.pos.z - cross.z) < 1.5;
        return;
      }
    }
    const away = distance(ball.pos, goal) || 1;
    const depth = clamp(away * 0.36, 1.4, 11);
    const spot = { x: goal.x + ((ball.pos.x - goal.x) / away) * depth, z: ((ball.pos.z - goal.z) / away) * depth };
    this.goTo(s, input, spot);
    input.sprint = distance(me.pos, spot) > 4 && this.skill.sprint > 0.4;
  }

  // ---- Helpers -------------------------------------------------------------------------------

  private goalOf(me: Player, theirs: boolean): Spot {
    return { x: (me.team === 0) === theirs ? L : -L, z: 0 };
  }

  private foesOf(s: Situation) {
    return s.match.players.filter((p) => p.team !== s.me.team);
  }

  /** Run to a spot, easing in at the end and giving teammates some room. */
  private goTo(s: Situation, input: PlayerInput, spot: Spot) {
    const { me } = s;
    const dx = spot.x - me.pos.x;
    const dz = spot.z - me.pos.z;
    const gap = Math.hypot(dx, dz);
    if (gap < 0.25) return;
    let x = dx / gap;
    let z = dz / gap;
    for (const mate of s.match.players) {
      if (mate === me || mate.team !== me.team || mate.limp) continue;
      const d = distance(mate.pos, me.pos);
      if (d > 2 || d < 0.01) continue;
      x += ((me.pos.x - mate.pos.x) / d) * (2 - d) * 0.7;
      z += ((me.pos.z - mate.pos.z) / d) * (2 - d) * 0.7;
    }
    this.steer(input, x, z, clamp(gap / 1.2, 0.35, 1));
  }

  private steer(input: PlayerInput, x: number, z: number, effort: number) {
    const length = Math.hypot(x, z);
    if (length < 0.01) return;
    const k = (effort * this.skill.pace) / length;
    input.moveX = x * k;
    input.moveZ = z * k;
  }
}
