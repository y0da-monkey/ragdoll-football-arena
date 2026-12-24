import { ARENA, BALL } from '../tuning.ts';
import { GROUPS, RAPIER } from './physics.ts';
import type { GameEvent, KickKind, Vec3 } from './types.ts';

/** The football: a real rigid body that rolls, spins and bounces, plus a memory of who touched it. */
export class Ball {
  readonly body: RAPIER.RigidBody;
  readonly pos: Vec3 = { x: 0, y: BALL.radius, z: 0 };
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  /** Velocity just before the latest physics step, so contacts can tell how hard they were. */
  readonly approach: Vec3 = { x: 0, y: 0, z: 0 };

  /** See `Player.drawOffset`. */
  readonly drawOffset: Vec3 = { x: 0, y: 0, z: 0 };

  /** Id of the player dribbling it, or null while the ball is loose. */
  owner: number | null = null;
  /** Where the dribbler is in their run, 0 to 2 PI. The right foot touches the ball at 0. */
  stride = 0;
  /** The last players to touch it, most recent first. Decides goals and assists. */
  touches: number[] = [];
  lastKick: { player: number; kind: KickKind; target: number | null; age: number } | null = null;

  constructor(world: RAPIER.World) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, BALL.radius, 0)
        .setGravityScale(BALL.gravityScale)
        .setAngularDamping(BALL.spinDrag)
        .setCcdEnabled(true) // a hard shot covers more than its own radius in one tick
        .setCanSleep(false),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(BALL.radius).setMass(BALL.mass).setFriction(0.7).setRestitution(0.75).setCollisionGroups(GROUPS.ball),
      this.body,
    );
  }

  /** What the ball is doing, in football terms. */
  get state(): 'controlled' | 'loose' | KickKind {
    if (this.owner !== null) return 'controlled';
    const inFlight = this.lastKick && this.lastKick.age < 1.5 && Math.hypot(this.vel.x, this.vel.y, this.vel.z) > 5;
    return inFlight ? this.lastKick!.kind : 'loose';
  }

  /** Put the ball somewhere at rest and forget who touched it. */
  place(x: number, z: number, y = BALL.radius) {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.launch({ x: 0, y: 0, z: 0 });
    this.owner = null;
    this.touches = [];
    this.lastKick = null;
    this.sync();
  }

  /** Send the ball off with a velocity. `roll` is how much it spins: 1 is a pure roll, 0 is a dead knuckleball. */
  launch(velocity: Vec3, roll = 0) {
    this.body.setLinvel(velocity, true);
    this.body.setAngvel({ x: (velocity.z / BALL.radius) * roll, y: 0, z: (-velocity.x / BALL.radius) * roll }, true);
    Object.assign(this.vel, velocity);
  }

  touchedBy(player: number) {
    if (this.touches[0] !== player) this.touches = [player, ...this.touches.filter((id) => id !== player)].slice(0, 3);
  }

  /** Runs before every physics step. */
  applyDrag(dt: number) {
    if (this.lastKick) this.lastKick.age += dt;
    const rolling = this.pos.y < BALL.radius + 0.04 && Math.abs(this.vel.y) < 0.8;
    this.body.setLinearDamping(rolling ? BALL.rollDrag : BALL.airDrag);
    const speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    if (speed > BALL.maxSpeed) {
      const k = BALL.maxSpeed / speed;
      this.body.setLinvel({ x: this.vel.x * k, y: this.vel.y * k, z: this.vel.z * k }, true);
    }
    Object.assign(this.vel, this.body.linvel());
    Object.assign(this.approach, this.vel);
  }

  /** Runs after every physics step: read the result back and notice bounces. */
  sync(events?: GameEvent[]) {
    const before = this.approach;
    Object.assign(this.pos, this.body.translation());
    Object.assign(this.vel, this.body.linvel());
    const jolt = Math.hypot(this.vel.x - before.x, this.vel.y - before.y, this.vel.z - before.z);
    if (events && jolt > 2.5 && this.owner === null) events.push({ type: 'bounce', speed: jolt, ...this.pos });
  }

  /** Which team just scored, if the whole ball is over a goal line. The walls leave no other way there. */
  scoredFor(): 0 | 1 | null {
    if (Math.abs(this.pos.x) < ARENA.halfLength + BALL.radius) return null;
    return this.pos.x > 0 ? 0 : 1;
  }
}
