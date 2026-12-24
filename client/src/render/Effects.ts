import * as THREE from 'three';
import { cloth, piece, stitches } from './geometry.ts';
import { COLORS, TEAMS } from './palette.ts';
import { buttonGeometry } from './props.ts';

interface Particle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  turn: THREE.Euler;
  spin: number;
  size: number;
  age: number;
  life: number;
}

/** A fixed pool of small flying things, drawn in one call. The oldest gets reused when it runs out. */
class Particles {
  readonly mesh: THREE.InstancedMesh;
  private readonly items: Particle[];
  private next = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();

  constructor(
    geometry: THREE.BufferGeometry,
    count: number,
    private readonly gravity: number,
    private readonly drag: number,
    private readonly bounce: number,
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, cloth({}, 0.4), count);
    this.mesh.frustumCulled = false;
    this.items = Array.from({ length: count }, (_, i) => {
      this.mesh.setColorAt(i, new THREE.Color('#fff'));
      return { pos: new THREE.Vector3(), vel: new THREE.Vector3(), turn: new THREE.Euler(), spin: 0, size: 0, age: 1, life: 1 };
    });
    this.update(0);
  }

  emit(at: { x: number; y: number; z: number }, push: THREE.Vector3, spread: number, size: number, life: number, color: THREE.Color) {
    const p = this.items[this.next];
    p.pos.copy(at);
    p.vel.randomDirection().multiplyScalar(spread * (0.4 + Math.random() * 0.6)).add(push);
    p.turn.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    p.spin = (Math.random() - 0.5) * 14;
    p.size = size * (0.6 + Math.random() * 0.7);
    p.age = 0;
    p.life = life * (0.7 + Math.random() * 0.6);
    this.mesh.setColorAt(this.next, color);
    this.mesh.instanceColor!.needsUpdate = true;
    this.next = (this.next + 1) % this.items.length;
  }

  update(dt: number) {
    this.mesh.visible = this.items.some((p) => p.age < p.life);
    if (!this.mesh.visible) return;
    this.items.forEach((p, i) => {
      p.age += dt;
      let size = 0;
      if (p.age < p.life) {
        p.vel.y -= this.gravity * dt;
        p.vel.multiplyScalar(Math.exp(-this.drag * dt));
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < 0.06) {
          p.pos.y = 0.06;
          p.vel.set(p.vel.x * 0.6, Math.abs(p.vel.y) * this.bounce, p.vel.z * 0.6);
          p.spin *= 0.5;
        }
        p.turn.x += p.spin * dt;
        p.turn.z += p.spin * 0.7 * dt;
        const t = p.age / p.life;
        size = p.size * Math.min(1, t * 12) * (1 - t * t);
      }
      this.mesh.setMatrixAt(i, this.matrix.compose(p.pos, this.quat.setFromEuler(p.turn), this.scale.setScalar(size)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const COTTON = [new THREE.Color('#fffaf0'), new THREE.Color('#f3e8ff'), new THREE.Color('#ffeef4')];
const LINT = [new THREE.Color('#5fc2a2'), new THREE.Color('#8fdcc2')];
const none = new THREE.Vector3();

/** Cotton stuffing, lint, confetti buttons and impact rings. */
export class Effects {
  readonly group = new THREE.Group();
  private readonly cotton: Particles;
  private readonly buttons: Particles;
  private readonly rings: { mesh: THREE.Mesh; age: number; size: number }[];

  constructor() {
    const tuft = new THREE.IcosahedronGeometry(1, 1);
    const pos = tuft.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const k = 0.85 + 0.3 * Math.abs(Math.sin(pos.getX(i) * 9 + pos.getY(i) * 7 + pos.getZ(i) * 5));
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
    }
    tuft.computeVertexNormals();
    this.cotton = new Particles(piece(tuft, '#fff'), 150, 3, 2.6, 0.1);
    this.buttons = new Particles(buttonGeometry('#ffffff', 8), 130, 13, 0.5, 0.45);

    const points = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
    });
    const ring = stitches(new THREE.CatmullRomCurve3(points, true), 14, '#fff', 0.07, 0.62);
    this.rings = Array.from({ length: 6 }, () => {
      const mesh = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      mesh.visible = false;
      return { mesh, age: 9, size: 1 };
    });
    this.group.add(this.cotton.mesh, this.buttons.mesh, ...this.rings.map((r) => r.mesh));
  }

  /** Stuffing knocked out of a doll. */
  stuffing(at: { x: number; y: number; z: number }, amount: number, push = none) {
    for (let i = 0; i < amount; i++) this.cotton.emit(at, push, 4.2, 0.14, 0.9, COTTON[i % COTTON.length]);
  }

  /** Bits of green lint scuffed up from the mat. */
  dust(x: number, z: number, amount: number, speed = 1.4) {
    const up = new THREE.Vector3(0, speed * 0.6, 0);
    for (let i = 0; i < amount; i++) this.cotton.emit({ x, y: 0.1, z }, up, speed, 0.09, 0.45, LINT[i % LINT.length]);
  }

  /** An expanding stitched ring, facing the camera. */
  ring(at: { x: number; y: number; z: number }, size: number, color: string, camera: THREE.Vector3) {
    const r = this.rings.reduce((a, b) => (a.age > b.age ? a : b));
    r.age = 0;
    r.size = size;
    r.mesh.position.copy(at);
    r.mesh.lookAt(camera);
    r.mesh.visible = true;
    (r.mesh.material as THREE.MeshBasicMaterial).color.set(color);
  }

  /** A goal: buttons everywhere. */
  confetti(at: { x: number; y: number; z: number }, team: number) {
    const colors = [TEAMS[team].color, TEAMS[team].light, COLORS.tape, COLORS.thread].map((c) => new THREE.Color(c));
    const inward = new THREE.Vector3(-Math.sign(at.x) * 6, 9, 0);
    for (let i = 0; i < 110; i++) this.buttons.emit(at, inward, 8, 0.17, 3.2, colors[i % colors.length]);
    this.stuffing(at, 40, inward.clone().multiplyScalar(0.5));
  }

  update(dt: number) {
    this.cotton.update(dt);
    this.buttons.update(dt);
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const t = r.age / 0.32;
      r.mesh.visible = t < 1;
      r.mesh.scale.setScalar(r.size * (0.3 + 0.7 * Math.sqrt(t)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }
  }
}
