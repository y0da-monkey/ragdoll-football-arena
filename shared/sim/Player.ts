import { DRIBBLE, KICK, PLAYER, RAGDOLL, TACKLE } from '../tuning.ts';
import { keepInside } from './arenaShape.ts';
import { dirToYaw, turnTowards, yawToDir, type Quat } from './math.ts';
import { GROUPS, RAPIER } from './physics.ts';
import { Ragdoll } from './Ragdoll.ts';
import { PELVIS_HEIGHT } from './skeleton.ts';
import { idleInput, type FallCause, type GameEvent, type KickKind, type MotionState, type Team, type Vec3 } from './types.ts';

const HALF_HEIGHT = PLAYER.height / 2;
/** How far a diving player is tipped forward when they hit the floor. */
const DIVE_PITCH = 1.25;

/** Everything the rules know about a player's movement, for sending to another copy of the match. */
export interface PlayerState {
  state: MotionState;
  stateTime: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  grounded: boolean;
  moveX: number;
  moveZ: number;
  sprint: boolean;
  shoot: boolean;
  charge: number;
  kickCooldown: number;
  wantedKick: Player['wantedKick'];
  tackleCooldown: number;
  diveHit: boolean;
  diveBall: boolean;
  airTime: number;
  jumpQueued: number;
  jumpHeld: boolean;
  passHeld: boolean;
  tackleHeld: boolean;
}

/**
 * One footballer, in one of two bodies.
 *
 * While playing it is a single upright capsule that is steered directly, which keeps the controls
 * crisp. When something knocks it over, the capsule is switched off and a jointed ragdoll takes its
 * place until the doll has settled and gets up again.
 */
export class Player {
  readonly body: RAPIER.RigidBody;
  input = idleInput();

  state: MotionState = 'playing';
  /** Seconds spent in the current state. */
  stateTime = 0;
  /** Middle of the capsule while standing, the pelvis while limp. Copied out after every physics step. */
  readonly pos: Vec3 = { x: 0, y: HALF_HEIGHT, z: 0 };
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  /** Velocity just before the latest physics step, so contacts can tell how hard they were. */
  readonly approach: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  grounded = true;

  /** Seconds the shoot button has been held. */
  charge = 0;
  kickCooldown = 0;
  passHeld = false;
  /** A kick that was asked for but is still waiting for the ball to come within reach. */
  wantedKick: { kind: KickKind; power: number; timeLeft: number } | null = null;

  /** Dribbling the ball at the moment. */
  hasBall = false;

  tackleCooldown = 0;
  /** What the current dive has connected with. */
  dive = { hit: false, ball: false };
  bumpCooldown = 0;

  /** Online clients draw a player this far from `pos`, and shrink it to nothing, to hide small corrections. */
  readonly drawOffset: Vec3 = { x: 0, y: 0, z: 0 };
  /** Online clients have no ragdolls of their own: the server says how the limbs lie. */
  remoteLimbs: Quat[] | null = null;

  private immunity = 0;
  private minDown = 0;
  private maxDown = 0;
  private thudCooldown = 0;
  private airTime = 0;
  private fallSpeed = 0;
  private jumpQueued = 0;
  private jumpHeld = false;
  private tackleHeld = false;

  /** Exists only while the player is limp, and never in a match that just predicts what the server will say. */
  ragdoll: Ragdoll | null = null;

  constructor(
    private readonly world: RAPIER.World,
    readonly id: number,
    readonly team: Team,
    private readonly predicted: boolean,
  ) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().lockRotations().setCanSleep(false));
    world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_HEIGHT - PLAYER.radius, PLAYER.radius)
        .setMass(PLAYER.mass)
        .setCollisionGroups(GROUPS.player)
        // Grip and bounce are handled by the movement code below, not by contact friction.
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min),
      this.body,
    );
  }

  get limp() {
    return this.state === 'ragdoll';
  }

  get standing() {
    return this.state === 'playing' || this.state === 'recovering';
  }

  get vulnerable() {
    return this.state === 'playing' && this.immunity <= 0;
  }

  /** How each limb is turned in the world while the player is limp. */
  limbTurns(): Quat[] | null {
    if (!this.limp) return null;
    return this.ragdoll ? this.ragdoll.bodies.map((b) => b.rotation()) : this.remoteLimbs;
  }

  save(): PlayerState {
    const { state, stateTime, pos, vel, yaw, grounded, charge, kickCooldown, wantedKick, tackleCooldown } = this;
    const { airTime, jumpHeld, passHeld, tackleHeld, dive, input } = this;
    return {
      state, stateTime, yaw, grounded, charge, kickCooldown, tackleCooldown, airTime, jumpHeld, passHeld, tackleHeld,
      pos: { ...pos },
      vel: { ...vel },
      wantedKick: wantedKick && { ...wantedKick },
      jumpQueued: Math.max(0, this.jumpQueued),
      diveHit: dive.hit,
      diveBall: dive.ball,
      moveX: input.moveX,
      moveZ: input.moveZ,
      sprint: input.sprint,
      shoot: input.shoot,
    };
  }

  load(s: PlayerState) {
    const { state, stateTime, pos, vel, yaw, grounded, charge, kickCooldown, tackleCooldown, airTime, jumpQueued } = s;
    const { jumpHeld, passHeld, tackleHeld, moveX, moveZ, sprint, shoot } = s;
    Object.assign(this, { state, stateTime, yaw, grounded, charge, kickCooldown, tackleCooldown, airTime, jumpQueued });
    Object.assign(this, { jumpHeld, passHeld, tackleHeld });
    this.wantedKick = s.wantedKick && { ...s.wantedKick };
    this.dive = { hit: s.diveHit, ball: s.diveBall };
    this.input = { ...idleInput(), moveX, moveZ, sprint, shoot, yaw, jump: jumpHeld, pass: passHeld, tackle: tackleHeld };
    this.body.setEnabled(!this.limp);
    this.body.setTranslation(pos, true);
    this.body.setLinvel(vel, true);
    Object.assign(this.pos, pos);
    Object.assign(this.vel, vel);
  }

  /** Put the player on the ground at a spot, standing still and unhurt. */
  place(x: number, z: number, yaw: number) {
    this.standUp(x, HALF_HEIGHT + 0.01, z);
    this.setState('playing');
    this.yaw = yaw;
    this.charge = this.kickCooldown = this.tackleCooldown = 0;
    this.airTime = this.jumpQueued = this.immunity = this.bumpCooldown = 0;
    this.wantedKick = null;
    this.sync();
  }

  /** Turn the input into velocity. Runs before every physics step. */
  control(dt: number, events: GameEvent[]) {
    this.stateTime += dt;
    this.tackleCooldown = Math.max(0, this.tackleCooldown - dt);
    this.bumpCooldown -= dt;
    this.immunity -= dt;
    const tacklePressed = this.input.tackle && !this.tackleHeld;
    this.tackleHeld = this.input.tackle;

    if (this.limp) {
      this.jumpHeld = this.input.jump;
      if (this.predicted) return; // the server decides when they get up
      const settled = Math.hypot(this.vel.x, this.vel.y, this.vel.z) < RAGDOLL.settleSpeed;
      if (this.stateTime > (settled ? this.minDown : this.maxDown)) this.getUp(events);
      return;
    }
    if (this.state === 'recovering' && this.stateTime > RAGDOLL.recoverTime) this.setState('playing');

    this.updateGrounded(dt, events);
    if (this.state === 'diving') {
      if (this.stateTime > TACKLE.duration) {
        const down = this.dive.hit ? TACKLE.downAfterHit : TACKLE.downAfterMiss;
        this.goLimp(this.vel, { x: 0, y: 0, z: 0 }, down, down + 0.3, DIVE_PITCH);
      }
    } else if (tacklePressed && this.state === 'playing' && this.tackleCooldown === 0) {
      this.startDive(events);
    } else {
      this.run(dt);
      this.jump(dt, events);
    }
    if (!this.limp) this.body.setLinvel(this.vel, true);
    Object.assign(this.approach, this.vel);
  }

  /** Read the results of the physics step back. */
  sync(events?: GameEvent[]) {
    const body = this.ragdoll?.bodies[0] ?? this.body;
    Object.assign(this.pos, body.translation());
    const v = body.linvel();
    if (this.ragdoll && events) this.noticeThud(v, events);
    Object.assign(this.vel, v);
  }

  /**
   * Knock the player over. `push` is added to their own speed. A tackle sweeps the feet away, so the
   * body flips backwards over the tackler; anything else topples them the way they were pushed.
   */
  knockDown(push: Vec3, cause: FallCause, by: number | null, events: GameEvent[]) {
    const strength = Math.hypot(push.x, push.z);
    const topple = (Math.min(9, 2 + strength * 0.7) * (cause === 'tackle' || cause === 'slip' ? -1 : 1)) / (strength || 1);
    const spin = { x: push.z * topple, y: 0, z: -push.x * topple };
    const velocity = { x: this.vel.x * 0.4 + push.x, y: Math.max(0, this.vel.y) + push.y, z: this.vel.z * 0.4 + push.z };
    this.goLimp(velocity, spin, Math.min(1.2, RAGDOLL.minDown + strength * 0.03), RAGDOLL.maxDown, 0);
    events.push({ type: 'knockdown', player: this.id, by, cause, ...this.pos });
  }

  private setState(state: MotionState) {
    this.state = state;
    this.stateTime = 0;
  }

  private goLimp(velocity: Vec3, spin: Vec3, minDown: number, maxDown: number, pitch: number) {
    this.setState('ragdoll');
    this.minDown = minDown;
    this.maxDown = maxDown;
    this.charge = 0;
    this.wantedKick = null;
    this.body.setEnabled(false);
    this.ragdoll?.remove();
    const pelvis = { x: this.pos.x, y: Math.max(0.35, this.pos.y - HALF_HEIGHT + PELVIS_HEIGHT), z: this.pos.z };
    if (!this.predicted) this.ragdoll = new Ragdoll(this.world, this.id, { pelvis, yaw: this.yaw, pitch, velocity, spin });
    Object.assign(this.pos, pelvis);
    Object.assign(this.vel, velocity);
  }

  /** Swap back to the capsule exactly where the ragdoll's hips are. The view blends the two poses. */
  private getUp(events: GameEvent[]) {
    const { x, z } = keepInside(this.pos.x, this.pos.z, PLAYER.radius + 0.02);
    const vel = { x: this.vel.x * 0.5, y: 0, z: this.vel.z * 0.5 };
    this.standUp(x, Math.max(HALF_HEIGHT + 0.01, this.pos.y), z);
    this.body.setLinvel(vel, true);
    this.setState('recovering');
    this.immunity = RAGDOLL.recoverTime + RAGDOLL.immunity;
    this.sync();
    events.push({ type: 'getup', player: this.id });
  }

  private standUp(x: number, y: number, z: number) {
    this.ragdoll?.remove();
    this.ragdoll = null;
    this.body.setEnabled(true);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.grounded = true;
    this.fallSpeed = 0;
  }

  private startDive(events: GameEvent[]) {
    const { input } = this;
    if (Math.hypot(input.moveX, input.moveZ) > 0.1) this.yaw = dirToYaw(input.moveX, input.moveZ);
    const dir = yawToDir(this.yaw);
    Object.assign(this.vel, { x: dir.x * TACKLE.speed, y: TACKLE.lift, z: dir.z * TACKLE.speed });
    this.setState('diving');
    this.dive = { hit: false, ball: false };
    this.tackleCooldown = TACKLE.cooldown;
    events.push({ type: 'dive', player: this.id });
  }

  private noticeThud(v: Vec3, events: GameEvent[]) {
    this.thudCooldown -= 1 / 60;
    const jolt = Math.hypot(v.x - this.vel.x, v.y - this.vel.y, v.z - this.vel.z);
    if (jolt < 2.6 || this.thudCooldown > 0) return;
    this.thudCooldown = 0.16;
    events.push({ type: 'thud', player: this.id, speed: jolt, ...this.pos });
  }

  private updateGrounded(dt: number, events: GameEvent[]) {
    const wasGrounded = this.grounded;
    // The pitch is flat, so height is all there is to check. Somebody's head does not count as ground.
    this.grounded = this.pos.y < HALF_HEIGHT + 0.08 && this.vel.y < 1.5;
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    if (!this.grounded) this.fallSpeed = Math.max(0, -this.vel.y);
    if (!this.grounded || wasGrounded || this.state === 'diving') return;
    if (this.fallSpeed > RAGDOLL.landingSpeed && this.vulnerable && !this.predicted) {
      const dir = yawToDir(this.yaw);
      this.knockDown({ x: dir.x * 2, y: 1.5, z: dir.z * 2 }, 'landing', null, events);
    } else {
      events.push({ type: 'land', player: this.id, speed: this.fallSpeed });
    }
  }

  private run(dt: number) {
    if (this.limp) return; // the landing just went wrong
    const { input, vel } = this;
    const length = Math.hypot(input.moveX, input.moveZ);
    const scale = length > 1 ? 1 / length : 1;
    const aiming = this.charge > 0.12;
    const sprintSpeed = this.hasBall ? DRIBBLE.sprintSpeed : PLAYER.sprintSpeed;
    let topSpeed = aiming ? PLAYER.jogSpeed * KICK.chargeSlowdown : input.sprint ? sprintSpeed : PLAYER.jogSpeed;
    if (this.state === 'recovering') topSpeed *= RAGDOLL.recoverSpeedFactor;
    const wantX = input.moveX * topSpeed * scale;
    const wantZ = input.moveZ * topSpeed * scale;

    // Move the current velocity towards the wanted one, limited by how much grip there is.
    const moving = length > 0.05;
    const grip = !this.grounded ? PLAYER.airControl : moving ? PLAYER.acceleration : PLAYER.braking;
    const dx = wantX - vel.x;
    const dz = wantZ - vel.z;
    const change = Math.hypot(dx, dz);
    const k = change > grip * dt ? (grip * dt) / change : 1;
    vel.x += dx * k;
    vel.z += dz * k;

    if (aiming) {
      this.yaw = turnTowards(this.yaw, input.yaw, PLAYER.turnSpeed * dt);
    } else if (moving) {
      const rate = input.sprint ? PLAYER.sprintTurnSpeed : PLAYER.turnSpeed;
      this.yaw = turnTowards(this.yaw, dirToYaw(input.moveX, input.moveZ), rate * dt);
    }
  }

  private jump(dt: number, events: GameEvent[]) {
    const pressed = this.input.jump && !this.jumpHeld;
    this.jumpHeld = this.input.jump;
    this.jumpQueued = pressed ? PLAYER.jumpBuffer : this.jumpQueued - dt;
    if (this.jumpQueued > 0 && this.airTime < PLAYER.coyoteTime && this.state === 'playing') {
      this.vel.y = PLAYER.jumpSpeed;
      this.jumpQueued = 0;
      this.airTime = PLAYER.coyoteTime; // used up: no second jump in mid-air
      this.grounded = false;
      events.push({ type: 'jump', player: this.id });
    }
  }
}
