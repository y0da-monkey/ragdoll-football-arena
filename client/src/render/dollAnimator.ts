import * as THREE from 'three';
import { PLAYER } from '../../../shared/tuning.ts';
import { clamp, lerp, wrapAngle } from '../../../shared/sim/math.ts';
import { strideRate } from '../../../shared/sim/possession.ts';
import { B, BONES, PELVIS_HEIGHT } from '../../../shared/sim/skeleton.ts';
import { Pose } from './Doll.ts';

/** What the animator needs to know about a player each frame. */
export interface Motion {
  /** Middle of the player's capsule. */
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  grounded: boolean;
  diving: boolean;
  /** 0 when not shooting, up to 1 for a fully charged shot. */
  charge: number;
  /** Where in its run the doll is while dribbling (see `Ball.stride`), or null without the ball. */
  dribble: number | null;
  lookAt: THREE.Vector3;
}

/** A bouncy follower. Under-damped on purpose: the overshoot is what makes the dolls feel stuffed. */
class Spring {
  value = 0;
  private speed = 0;
  constructor(private readonly stiffness: number, private readonly damping: number) {}

  update(target: number, dt: number) {
    this.speed += ((target - this.value) * this.stiffness - this.speed * this.damping) * dt;
    this.value += this.speed * dt;
    return this.value;
  }

  push(amount: number) {
    this.speed += amount;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const yawTurn = new THREE.Quaternion();
const euler = new THREE.Euler();
const KICK_TIME = 0.34;
/** Point in the run cycle where the right foot is furthest forward. */
const RIGHT_FOOT_FORWARD = Math.PI * 1.5;

/** Turns movement into a pose with code instead of recorded animation clips. */
export class DollAnimator {
  readonly pose = new Pose();
  mood: 'play' | 'cheer' | 'sulk' = 'play';

  private readonly bends = BONES.map(() => new THREE.Vector3());
  private stride = 0;
  private clock = Math.random() * 10;
  private kickAge = 9;
  private readonly lean = new Spring(150, 11);
  private readonly tilt = new Spring(150, 11);
  private readonly flopX = new Spring(90, 6);
  private readonly flopZ = new Spring(90, 6);
  private readonly squash = new Spring(260, 13);
  private readonly lastVel = new THREE.Vector3();
  private headYaw = 0;
  private headPitch = 0;
  private air = 0;
  private dive = 0;
  private withBall = 0;

  /** Swing the leg. */
  kick() {
    this.kickAge = 0;
  }

  /** Knees give way for a moment after landing. */
  land(speed: number) {
    this.squash.push(-Math.min(3.4, speed * 0.42));
  }

  /** Wobble from a knock, in world space. */
  bump(x: number, z: number, yaw: number) {
    this.lean.push((x * Math.sin(yaw) + z * Math.cos(yaw)) * 1.2);
    this.tilt.push((x * Math.cos(yaw) - z * Math.sin(yaw)) * 1.2);
  }

  update(m: Motion, dt: number): Pose {
    this.clock += dt;
    this.kickAge += dt;
    const sin = Math.sin(m.yaw);
    const cos = Math.cos(m.yaw);

    // Speed and acceleration as the doll feels them: forwards and to its left.
    const forward = m.vel.x * sin + m.vel.z * cos;
    const sideways = m.vel.x * cos - m.vel.z * sin;
    const speed = Math.hypot(forward, sideways);
    const ax = clamp((m.vel.x - this.lastVel.x) / Math.max(dt, 1e-3), -60, 60);
    const az = clamp((m.vel.z - this.lastVel.z) / Math.max(dt, 1e-3), -60, 60);
    this.lastVel.copy(m.vel);
    const pushForward = ax * sin + az * cos;
    const pushSide = ax * cos - az * sin;

    const effort = clamp(speed / PLAYER.jogSpeed, 0, 1);
    const sprint = clamp((speed - PLAYER.jogSpeed) / (PLAYER.sprintSpeed - PLAYER.jogSpeed), 0, 1);
    this.lean.update(clamp(pushForward * 0.009, -0.4, 0.4) + 0.1 * effort + 0.17 * sprint, dt);
    this.tilt.update(clamp(-pushSide * 0.008, -0.35, 0.35), dt);
    this.flopX.update(clamp(pushForward * 0.022, -0.9, 0.9), dt);
    this.flopZ.update(clamp(pushSide * 0.018, -0.7, 0.7), dt);
    this.squash.update(0, dt);
    this.air += ((m.grounded ? 0 : 1) - this.air) * Math.min(1, dt * 14);

    for (const b of this.bends) b.set(0, 0, 0);
    let height = PELVIS_HEIGHT;
    height += this.runCycle(forward, sideways, speed, effort, sprint, dt, m.dribble);
    height -= this.dribble(m.dribble, effort, dt);
    this.inTheAir(m.vel.y);
    if (m.charge > 0) this.windUp(m.charge);
    if (this.kickAge < KICK_TIME) this.swing(this.kickAge / KICK_TIME);
    this.lookAt(m, dt);
    this.dive += ((m.diving ? 1 : 0) - this.dive) * Math.min(1, dt * (m.diving ? 22 : 12));
    if (this.dive > 0.02) height -= this.fly();
    if (this.mood !== 'play') height += this.celebrate(effort);

    // Landing squash: drop the hips and bend the knees to match.
    const crouch = clamp(-this.squash.value, -0.04, 0.24);
    height -= crouch;
    for (const [thigh, shin] of [[B.thighL, B.shinL], [B.thighR, B.shinR]]) {
      this.bends[thigh].x -= crouch * 3.4;
      this.bends[shin].x += crouch * 6.2;
    }

    const pelvis = this.bends[B.pelvis];
    pelvis.x += this.lean.value * 0.55;
    pelvis.z += this.tilt.value * 0.6;
    const chest = this.bends[B.chest];
    chest.x += this.lean.value * 0.7;
    chest.z += this.tilt.value * 0.7;
    this.bends[B.head].x -= this.lean.value * 0.8;

    this.bends.forEach((b, i) => this.pose.turns[i].setFromEuler(euler.set(b.x, b.y, b.z)));
    this.pose.turns[0].premultiply(yawTurn.setFromAxisAngle(UP, m.yaw));
    this.pose.pelvis.set(m.pos.x, m.pos.y - PLAYER.height / 2 + height, m.pos.z);
    return this.pose;
  }

  private runCycle(forward: number, sideways: number, speed: number, effort: number, sprint: number, dt: number, ball: number | null) {
    const b = this.bends;
    this.stride += speed * dt * strideRate(speed);
    // Fall into step with the ball, so that the foot is there at the moment it gets pushed.
    if (ball !== null) this.stride += wrapAngle(ball + RIGHT_FOOT_FORWARD - this.stride) * Math.min(1, dt * 12);
    const ahead = speed > 0.1 ? forward / speed : 0;
    const side = speed > 0.1 ? sideways / speed : 0;
    const reach = effort * lerp(0.85, 1.15, sprint);

    for (const [thigh, shin, upper, fore, phase, d] of [
      [B.thighL, B.shinL, B.upperArmL, B.foreArmL, 0, 1],
      [B.thighR, B.shinR, B.upperArmR, B.foreArmR, Math.PI, -1],
    ]) {
      const swing = Math.sin(this.stride + phase);
      const lift = Math.max(0, Math.cos(this.stride + phase));
      b[thigh].x = -swing * reach * ahead - lift * effort * 0.25;
      b[thigh].z = swing * reach * side * 0.6;
      b[shin].x = (0.2 + lift * 1.35) * effort;
      b[upper].x = swing * reach * 0.95 * ahead + this.flopX.value;
      b[upper].z = d * (0.24 + 0.14 * effort + 0.3 * sprint) + this.flopZ.value + d * Math.sin(this.clock * 1.8) * 0.03 * (1 - effort);
      b[fore].x = -(0.3 + effort * 0.75) + this.flopX.value * 0.6;
    }
    b[B.pelvis].y = Math.sin(this.stride) * 0.16 * reach;
    b[B.chest].y = -Math.sin(this.stride) * 0.34 * reach;
    b[B.chest].x = Math.sin(this.clock * 2.1) * 0.018;
    b[B.head].z = Math.sin(this.stride) * 0.07 * effort;
    return Math.abs(Math.sin(this.stride)) * 0.075 * effort - 0.03 * effort;
  }

  /** Low over the ball, arms out for balance, and a push from the right foot at every touch. */
  private dribble(stride: number | null, effort: number, dt: number) {
    this.withBall += ((stride === null ? 0 : 1) - this.withBall) * Math.min(1, dt * 9);
    const amount = this.withBall;
    const b = this.bends;
    const touch = stride === null ? 0 : Math.max(0, Math.cos(stride)) ** 6 * effort * amount;
    b[B.thighR].x -= touch * 0.3;
    b[B.shinR].x -= touch * 0.45;
    b[B.chest].x += amount * 0.1;
    for (const [upper, d] of [[B.upperArmL, 1], [B.upperArmR, -1]]) b[upper].z += d * amount * 0.34;
    for (const [thigh, shin] of [[B.thighL, B.shinL], [B.thighR, B.shinR]]) {
      b[thigh].x -= amount * 0.14;
      b[shin].x += amount * 0.26;
    }
    return amount * 0.035;
  }

  private inTheAir(vy: number) {
    if (this.air < 0.02) return;
    const b = this.bends;
    const falling = clamp(-vy / 7, -1, 1);
    const mix = (v: THREE.Vector3, x: number, z: number) => {
      v.x = lerp(v.x, x, this.air);
      v.z = lerp(v.z, z, this.air);
    };
    for (const [thigh, shin, upper, fore, d] of [
      [B.thighL, B.shinL, B.upperArmL, B.foreArmL, 1],
      [B.thighR, B.shinR, B.upperArmR, B.foreArmR, -1],
    ]) {
      mix(b[thigh], d > 0 ? -0.95 : 0.35, d * 0.12);
      mix(b[shin], d > 0 ? 1.1 : 0.7, 0);
      mix(b[upper], -0.3, d * (1.7 + falling * 0.8 + Math.sin(this.clock * 22 + d) * 0.12));
      mix(b[fore], -0.5, 0);
    }
  }

  /** Full stretch, arms first. Ends at the angle the ragdoll takes over from. */
  private fly() {
    const b = this.bends;
    const mix = (i: number, x: number, z = 0) => {
      b[i].x = lerp(b[i].x, x, this.dive);
      b[i].z = lerp(b[i].z, z, this.dive);
    };
    b[B.pelvis].x = lerp(b[B.pelvis].x, 1.25, this.dive);
    mix(B.chest, -0.12);
    mix(B.head, -0.75);
    mix(B.upperArmL, -2.85, 0.25);
    mix(B.upperArmR, -2.85, -0.25);
    mix(B.foreArmL, -0.1);
    mix(B.foreArmR, -0.1);
    mix(B.thighL, 0.3, 0.12);
    mix(B.thighR, 0.05, -0.12);
    mix(B.shinL, 0.25);
    mix(B.shinR, 0.6);
    return 0.12 * this.dive;
  }

  private windUp(charge: number) {
    const b = this.bends;
    const shake = charge > 0.95 ? Math.sin(this.clock * 45) * 0.03 : 0;
    b[B.thighR].x = lerp(b[B.thighR].x, 1.15, charge) + shake;
    b[B.shinR].x = lerp(b[B.shinR].x, 1.35, charge);
    b[B.chest].y += -0.5 * charge;
    b[B.chest].x += 0.16 * charge;
    b[B.upperArmL].x = lerp(b[B.upperArmL].x, -1.1, charge);
    b[B.upperArmR].x = lerp(b[B.upperArmR].x, 0.9, charge);
  }

  private swing(t: number) {
    const b = this.bends;
    // Fast through the ball, slow on the way back.
    const through = t < 0.35 ? t / 0.35 : 1;
    const back = t < 0.35 ? 0 : (t - 0.35) / 0.65;
    const weight = 1 - back * back;
    b[B.thighR].x = lerp(b[B.thighR].x, lerp(1, -1.75, through), weight);
    b[B.shinR].x = lerp(b[B.shinR].x, lerp(1.2, 0.05, through), weight);
    b[B.chest].x -= 0.3 * weight * through;
    b[B.chest].y += 0.45 * weight * through;
    b[B.upperArmL].z = lerp(b[B.upperArmL].z, 1.3, weight);
    b[B.upperArmR].z = lerp(b[B.upperArmR].z, -1.3, weight);
  }

  /** Heads follow the ball, as far as a neck allows. */
  private lookAt(m: Motion, dt: number) {
    const dx = m.lookAt.x - m.pos.x;
    const dz = m.lookAt.z - m.pos.z;
    const wantYaw = clamp(wrapAngle(Math.atan2(dx, dz) - m.yaw), -1.1, 1.1);
    const wantPitch = clamp(Math.atan2(m.lookAt.y - m.pos.y - 0.6, Math.hypot(dx, dz)), -0.45, 0.6);
    this.headYaw += (wantYaw - this.headYaw) * Math.min(1, dt * 9);
    this.headPitch += (wantPitch - this.headPitch) * Math.min(1, dt * 9);
    this.bends[B.head].y += this.headYaw - this.bends[B.chest].y - this.bends[B.pelvis].y;
    this.bends[B.head].x -= this.headPitch;
  }

  private celebrate(effort: number) {
    const b = this.bends;
    const still = 1 - effort * 0.6;
    if (this.mood === 'sulk') {
      b[B.chest].x += 0.42 * still;
      b[B.head].x = 0.5;
      b[B.head].y = Math.sin(this.clock * 3) * 0.25;
      b[B.upperArmL].z = 0.08;
      b[B.upperArmR].z = -0.08;
      return -0.02;
    }
    const wave = Math.sin(this.clock * 11);
    b[B.upperArmL].set(-0.2, 0, 2.6 + wave * 0.3);
    b[B.upperArmR].set(-0.2, 0, -2.6 + wave * 0.3);
    b[B.foreArmL].x = b[B.foreArmR].x = -0.3;
    b[B.pelvis].y += Math.sin(this.clock * 5.5) * 0.5 * still;
    const hop = Math.abs(Math.sin(this.clock * 7));
    b[B.shinL].x += (1 - hop) * 0.5;
    b[B.shinR].x += (1 - hop) * 0.5;
    return hop * 0.28 * still;
  }
}
