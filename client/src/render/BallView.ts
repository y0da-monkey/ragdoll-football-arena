import * as THREE from 'three';
import { BALL } from '../../../shared/tuning.ts';
import type { Ball } from '../../../shared/sim/Ball.ts';
import { cloth, merge, piece, stitches } from './geometry.ts';
import { COLORS, TEAMS } from './palette.ts';

const TRAIL_POINTS = 26;

/** The patchwork football, its ground marker and the loose thread that trails behind hard shots. */
export class BallView {
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  private readonly mesh: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly trail: Trail;
  private readonly from = { pos: new THREE.Vector3(), rot: new THREE.Quaternion() };
  private readonly to = { pos: new THREE.Vector3(), rot: new THREE.Quaternion() };

  constructor(private readonly ball: Ball) {
    // Drawn last, straight after its own ghost (see below), so the ghost never tints the ball itself.
    this.mesh = new THREE.Mesh(patchworkBall(), cloth({ transparent: true }, 0.35));
    this.mesh.castShadow = true;
    this.mesh.renderOrder = 6;
    // Wherever something covers the ball, a flat yellow disc shines through, so it is never lost.
    const ghost = new THREE.Mesh(
      new THREE.SphereGeometry(BALL.radius * 0.96, 20, 14),
      new THREE.MeshBasicMaterial({ color: COLORS.tape, transparent: true, opacity: 0.5, depthFunc: THREE.GreaterDepth, depthWrite: false }),
    );
    ghost.renderOrder = 5;
    this.mesh.add(ghost);
    this.marker = new THREE.Mesh(
      stitches(circle(BALL.radius * 0.95), 9, '#fff', 0.035, 0.62).scale(1, 0.4, 1),
      new THREE.MeshBasicMaterial({ color: COLORS.tape, transparent: true, depthWrite: false }),
    );
    this.trail = new Trail();
    this.group.add(this.mesh, this.marker, this.trail.mesh);
    this.remember();
    this.remember();
  }

  remember() {
    this.from.pos.copy(this.to.pos);
    this.from.rot.copy(this.to.rot);
    this.to.pos.copy(this.ball.pos).add(this.ball.drawOffset as THREE.Vector3);
    this.to.rot.copy(this.ball.body.rotation());
    // A reset is a jump, not a very fast shot.
    if (this.from.pos.distanceTo(this.to.pos) > 3) {
      this.from.pos.copy(this.to.pos);
      this.trail.clear();
    }
  }

  update(alpha: number, camera: THREE.Vector3, kickerTeam: number | null) {
    this.pos.lerpVectors(this.from.pos, this.to.pos, alpha);
    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.slerpQuaternions(this.from.rot, this.to.rot, alpha);

    // While the ball is in the air, a stitched ring shows where it is above the ground.
    const height = this.pos.y - BALL.radius;
    this.marker.position.set(this.pos.x, 0.03, this.pos.z);
    this.marker.scale.setScalar(1 + height * 0.16);
    (this.marker.material as THREE.MeshBasicMaterial).opacity = Math.min(0.95, Math.max(0, (height - 0.25) * 1.5));

    const { x, y, z } = this.ball.vel;
    this.trail.update(this.pos, Math.hypot(x, y, z), camera, kickerTeam === null ? COLORS.thread : TEAMS[kickerTeam].light);
  }
}

const circle = (radius: number) =>
  new THREE.CatmullRomCurve3(
    Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    }),
    true,
  );

/** Twelve bright patches sewn onto a cream ball, in the classic football arrangement. */
function patchworkBall() {
  const g = new THREE.IcosahedronGeometry(BALL.radius, 5);
  const corners = [...uniqueVertices(new THREE.IcosahedronGeometry(1, 0))];
  const patchColors = [COLORS.tape, '#ff7ab8', '#38b6a0', '#7b4bb8', '#ff7a4d', '#4b8dff'].map((c) => new THREE.Color(c));
  const cream = new THREE.Color('#fff4de');
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const middle = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    middle.set(0, 0, 0);
    for (let k = 0; k < 3; k++) middle.add(v.fromBufferAttribute(pos, i + k));
    middle.normalize();
    const patch = corners.findIndex((c) => c.angleTo(middle) < 0.37);
    const color = patch < 0 ? cream : patchColors[patch % 6];
    for (let k = 0; k < 3; k++) color.toArray(colors, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const seam = stitches(circle(BALL.radius * Math.sin(0.4)), 11, COLORS.ink, 0.011, 0.62);
  const up = new THREE.Vector3(0, 1, 0);
  const seams = corners.map((c) => {
    const s = seam.clone().translate(0, BALL.radius * Math.cos(0.4) + 0.003, 0);
    return s.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, c));
  });
  const ball = piece(g, '#fff');
  ball.setAttribute('color', g.attributes.color);
  return merge([ball, ...seams]);
}

function uniqueVertices(g: THREE.BufferGeometry) {
  const found: THREE.Vector3[] = [];
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i).normalize();
    if (!found.some((f) => f.distanceTo(p) < 0.01)) found.push(p);
  }
  return found;
}

/** A ribbon that always faces the camera. */
class Trail {
  readonly mesh: THREE.Mesh;
  private points: THREE.Vector3[] = [];
  private readonly positions = new Float32Array(TRAIL_POINTS * 2 * 3);
  private strength = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const fade = new Float32Array(TRAIL_POINTS * 2 * 4).fill(1);
    const index: number[] = [];
    for (let i = 0; i < TRAIL_POINTS; i++) {
      fade[i * 8 + 3] = fade[i * 8 + 7] = (1 - i / (TRAIL_POINTS - 1)) ** 1.5;
      if (i < TRAIL_POINTS - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('color', new THREE.BufferAttribute(fade, 4));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, opacity: 0 }),
    );
    this.mesh.frustumCulled = false;
  }

  clear() {
    this.points = [];
  }

  update(head: THREE.Vector3, speed: number, camera: THREE.Vector3, color: string) {
    const material = this.mesh.material as THREE.MeshBasicMaterial;
    if (speed > 15) {
      this.strength = Math.min(1, (speed - 15) / 9);
      material.color.set(color);
    } else {
      this.strength *= 0.86;
    }
    material.opacity = this.strength * 0.85;
    this.mesh.visible = this.strength > 0.02;
    this.points.unshift(head.clone());
    this.points.length = Math.min(this.points.length, TRAIL_POINTS);

    const along = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const p = this.points[Math.min(i, this.points.length - 1)];
      const next = this.points[Math.min(i + 1, this.points.length - 1)];
      along.subVectors(p, next);
      if (along.lengthSq() > 1e-6) side.crossVectors(along, camera.clone().sub(p)).normalize();
      const width = BALL.radius * 0.55 * (1 - i / TRAIL_POINTS);
      p.clone().addScaledVector(side, width).toArray(this.positions, i * 6);
      p.clone().addScaledVector(side, -width).toArray(this.positions, i * 6 + 3);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}
