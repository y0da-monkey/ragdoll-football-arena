import { KICK, PLAYER } from '../tuning.ts';
import { dirToYaw, turnTowards } from './math.ts';
import { GROUPS, RAPIER } from './physics.ts';
import { idleInput, type GameEvent, type KickKind, type Team, type Vec3 } from './types.ts';

const HALF_HEIGHT = PLAYER.height / 2;

/**
 * One footballer. While playing normally this is a single upright capsule that is steered directly,
 * which is what keeps the controls crisp.
 */
export class Player {
  readonly body: RAPIER.RigidBody;
  input = idleInput();

  /** Centre of the capsule, copied out of the physics engine after every step. */
  readonly pos: Vec3 = { x: 0, y: HALF_HEIGHT, z: 0 };
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  grounded = true;

  /** Seconds the shoot button has been held. */
  charge = 0;
  kickCooldown = 0;
  passHeld = false;
  /** A kick that was asked for but is still waiting for the ball to come within reach. */
  wantedKick: { kind: KickKind; power: number; timeLeft: number } | null = null;

  private airTime = 0;
  private fallSpeed = 0;
  private jumpQueued = 0;
  private jumpHeld = false;

  constructor(
    private readonly world: RAPIER.World,
    readonly id: number,
    readonly team: Team,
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

  /** Put the player on the ground at a spot, standing still. */
  place(x: number, z: number, yaw: number) {
    this.body.setTranslation({ x, y: HALF_HEIGHT + 0.01, z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.yaw = yaw;
    this.grounded = true;
    this.airTime = 0;
    this.jumpQueued = 0;
    this.charge = 0;
    this.kickCooldown = 0;
    this.wantedKick = null;
    this.sync();
  }

  /** Turn the input into velocity. Runs before every physics step. */
  control(dt: number, events: GameEvent[]) {
    this.updateGrounded(dt, events);
    this.run(dt);
    this.jump(dt, events);
    this.body.setLinvel(this.vel, true);
  }

  /** Read the results of the physics step back. */
  sync() {
    Object.assign(this.pos, this.body.translation());
    Object.assign(this.vel, this.body.linvel());
  }

  private updateGrounded(dt: number, events: GameEvent[]) {
    const ray = new RAPIER.Ray(this.pos, { x: 0, y: -1, z: 0 });
    const reach = HALF_HEIGHT + 0.08;
    const hit = this.world.castRay(ray, reach, true, undefined, GROUPS.groundRay, undefined, this.body);
    const wasGrounded = this.grounded;
    this.grounded = hit !== null && this.vel.y < 1.5;
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    if (this.grounded && !wasGrounded) events.push({ type: 'land', player: this.id, speed: this.fallSpeed });
    if (!this.grounded) this.fallSpeed = Math.max(0, -this.vel.y);
  }

  private run(dt: number) {
    const { input, vel } = this;
    const length = Math.hypot(input.moveX, input.moveZ);
    const scale = length > 1 ? 1 / length : 1;
    const aiming = this.charge > 0.12;
    const topSpeed = aiming ? PLAYER.jogSpeed * KICK.chargeSlowdown : input.sprint ? PLAYER.sprintSpeed : PLAYER.jogSpeed;
    const speed = topSpeed * scale;
    const wantX = input.moveX * speed;
    const wantZ = input.moveZ * speed;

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
    if (this.jumpQueued > 0 && this.airTime < PLAYER.coyoteTime) {
      this.vel.y = PLAYER.jumpSpeed;
      this.jumpQueued = 0;
      this.airTime = PLAYER.coyoteTime; // used up: no second jump in mid-air
      this.grounded = false;
      events.push({ type: 'jump', player: this.id });
    }
  }
}
