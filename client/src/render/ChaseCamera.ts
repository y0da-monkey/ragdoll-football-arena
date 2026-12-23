import * as THREE from 'three';
import { ARENA, KICK } from '../../../shared/tuning.ts';
import { clamp, dirToYaw, wrapAngle } from '../../../shared/sim/math.ts';

const DISTANCE = 6.2;
/** How far above and to the right of the player the camera aims, so the doll hides neither the ball nor the target. */
const RISE = 1.4;
const SHOULDER = 0.85;
/** Shots are lined up with whatever is this far away in the middle of the screen. */
const AIM_DISTANCE = 22;
const REST_PITCH = KICK.levelPitch;
const MIN_PITCH = -1.1;
const MAX_PITCH = 0.55;
/** The camera may float outside the walls (they fade), but not into the stands. */
const LIMIT_X = ARENA.halfLength + 5.4;
const LIMIT_Z = ARENA.halfWidth + 5.4;
const FLOOR = 0.45;

/** Third-person camera: glued to the mouse for turning, softly sprung for following. */
export class ChaseCamera {
  yaw = Math.PI / 2;
  pitch = REST_PITCH;
  /** When set, the camera keeps turning towards this point instead of waiting for the mouse. */
  track: THREE.Vector3 | null = null;
  shakeScale = 1;

  private readonly focus = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private trauma = 0;
  private time = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  look(dYaw: number, dPitch: number) {
    this.yaw = wrapAngle(this.yaw + dYaw);
    this.pitch = clamp(this.pitch + dPitch, MIN_PITCH, MAX_PITCH);
  }

  /** Jump straight to a new view, for kick-offs. */
  snap(target: THREE.Vector3, yaw: number) {
    this.yaw = yaw;
    this.pitch = REST_PITCH;
    this.focus.copy(target);
    this.focus.y += RISE;
  }

  /** Direction from the player to what the crosshair points at. */
  aimFrom(player: { x: number; z: number }) {
    const p = this.camera.position;
    return dirToYaw(p.x + this.dir.x * AIM_DISTANCE - player.x, p.z + this.dir.z * AIM_DISTANCE - player.z);
  }

  shake(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number, target: THREE.Vector3, speed: number) {
    this.time += dt;
    if (this.track) this.turnTo(this.track, target, dt);

    // Follow tightly along the ground, but let jumps and tumbles move the view more gently.
    const ground = 1 - Math.exp(-dt * 20);
    this.focus.x += (target.x - this.focus.x) * ground;
    this.focus.z += (target.z - this.focus.z) * ground;
    this.focus.y += (target.y + RISE - this.focus.y) * (1 - Math.exp(-dt * 7));

    const flat = Math.cos(this.pitch);
    this.dir.set(Math.sin(this.yaw) * flat, Math.sin(this.pitch), Math.cos(this.yaw) * flat);
    this.anchor.copy(this.focus);
    this.anchor.x -= Math.cos(this.yaw) * SHOULDER;
    this.anchor.z += Math.sin(this.yaw) * SHOULDER;
    this.camera.position.copy(this.anchor).addScaledVector(this.dir, -this.clearDistance());

    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const s = this.trauma * this.trauma * this.shakeScale * 0.05;
    const wobble = (n: number) => Math.sin(this.time * 47 + n * 13) * Math.cos(this.time * 31 + n * 7) * s;
    this.camera.rotation.set(this.pitch + wobble(1), this.yaw + Math.PI + wobble(2), wobble(3) * 1.4, 'YXZ');

    const fov = 62 + clamp((speed - 6) / 3, 0, 1) * 5;
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld(); // name tags are placed before the next frame is drawn
  }

  /** Shorten the camera arm so that it stops at the floor and in front of the stands. */
  private clearDistance() {
    const { anchor: focus, dir } = this;
    let reach = DISTANCE;
    if (dir.y > 0) reach = Math.min(reach, (focus.y - FLOOR) / dir.y);
    if (Math.abs(dir.x) > 1e-4) reach = Math.min(reach, (LIMIT_X + Math.sign(dir.x) * focus.x) / Math.abs(dir.x));
    if (Math.abs(dir.z) > 1e-4) reach = Math.min(reach, (LIMIT_Z + Math.sign(dir.z) * focus.z) / Math.abs(dir.z));
    return Math.max(1.2, reach);
  }

  private turnTo(point: THREE.Vector3, target: THREE.Vector3, dt: number) {
    const dx = point.x - target.x;
    const dz = point.z - target.z;
    const distance = Math.hypot(dx, dz);
    // Right on top of the ball the direction flips wildly, so ease off when close.
    const pull = clamp((distance - 0.8) / 3, 0, 1);
    this.yaw = wrapAngle(this.yaw + wrapAngle(dirToYaw(dx, dz) - this.yaw) * (1 - Math.exp(-dt * 6 * pull)));
    this.pitch += (REST_PITCH - this.pitch) * (1 - Math.exp(-dt * 3));
  }
}
