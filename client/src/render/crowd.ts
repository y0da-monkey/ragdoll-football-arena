import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA } from '../../../shared/tuning.ts';
import { merge, piece } from './geometry.ts';
import { COLORS, TEAMS } from './palette.ts';
import { printedCotton } from './textures.ts';

const ROW_HEIGHT = 1.15;
const ROW_DEPTH = 1.8;
const { halfLength: L, halfWidth: W } = ARENA;

/** Stands made of folded fabric, packed with pom-poms that hop when they get excited. */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly uniforms = { uTime: { value: 0 }, uHype: { value: 0 } };
  private hype = 0;

  constructor() {
    const seats: { x: number; y: number; z: number; yaw: number }[] = [];
    this.addStand(0, W + 6.3, 34, 4, 0, seats);
    this.addStand(0, -(W + 6.3), 34, 4, Math.PI, seats);
    this.addStand(L + 7.6, 0, 19, 3, Math.PI / 2, seats);
    this.addStand(-(L + 7.6), 0, 19, 3, -Math.PI / 2, seats);
    this.addPomPoms(seats);
  }

  /** Make the crowd jump. 1 is a goal, 0.3 is a near miss. */
  cheer(amount: number) {
    this.hype = Math.max(this.hype, amount);
  }

  update(dt: number) {
    this.hype = Math.max(0, this.hype - dt * 0.22);
    this.uniforms.uTime.value += dt * (1 + this.hype * 1.6);
    this.uniforms.uHype.value = this.hype;
  }

  /** `yaw` turns the stand so that its front row faces the pitch. */
  private addStand(x: number, z: number, length: number, rows: number, yaw: number, seats: { x: number; y: number; z: number; yaw: number }[]) {
    const stand = new THREE.Group();
    stand.position.set(x, 0, z);
    stand.rotation.y = yaw;
    const cottons = [
      ['gingham', '#fff2dc', '#ff7a66'],
      ['dots', '#7b4bb8', '#ffd76a'],
      ['stripes', '#ffd76a', '#ff9f43'],
      ['plain', '#3f8fd0', '#fff'],
    ] as const;
    for (let r = 0; r < rows; r++) {
      const depth = (rows - r) * ROW_DEPTH;
      const [kind, base, accent] = cottons[r % cottons.length];
      const slab = new THREE.Mesh(
        new RoundedBoxGeometry(length + (rows - r) * 0.5, ROW_HEIGHT, depth, 3, 0.42),
        new THREE.MeshLambertMaterial({ map: printedCotton(kind, base, accent, [length / 2, ROW_HEIGHT]) }),
      );
      slab.position.set(0, ROW_HEIGHT * (r + 0.5), r * ROW_DEPTH + depth / 2);
      slab.receiveShadow = true;
      stand.add(slab);
    }
    this.group.add(stand);

    stand.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    for (let r = 0; r < rows; r++) {
      const count = Math.floor(length / 1.2);
      for (let i = 0; i < count; i++) {
        const n = r * 100 + i + Math.round(x + z * 3);
        if (rand(n) < 0.1) continue; // a few empty seats look more natural
        p.set((i - (count - 1) / 2) * 1.2 + (rand(n + 7) - 0.5) * 0.35, ROW_HEIGHT * (r + 1), r * ROW_DEPTH + 0.85);
        stand.localToWorld(p);
        seats.push({ x: p.x, y: p.y, z: p.z, yaw: yaw + Math.PI + (rand(n + 3) - 0.5) * 0.5 });
      }
    }
  }

  private addPomPoms(seats: { x: number; y: number; z: number; yaw: number }[]) {
    // Push every corner in or out a little: a low-poly ball becomes a fluffy one.
    const fluff = mergeVertices(new THREE.IcosahedronGeometry(0.5, 2));
    const pos = fluff.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.multiplyScalar(0.9 + rand(Math.round(v.x * 50) + Math.round(v.y * 50) * 7 + Math.round(v.z * 50) * 13) * 0.24);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    const pom = merge([
      piece(fluff, '#ffffff', { at: [0, 0.48, 0] }),
      ...[-1, 1].flatMap((s) => [
        piece(new THREE.SphereGeometry(0.13, 7, 4), '#fffdf7', { at: [s * 0.17, 0.62, 0.42] }),
        piece(new THREE.SphereGeometry(0.075, 5, 4), '#150a1e', { at: [s * 0.17, 0.62, 0.53] }),
      ]),
    ]);

    const phases = new Float32Array(seats.length).map((_, i) => rand(i + 0.5) * Math.PI * 2);
    pom.setAttribute('phase', new THREE.InstancedBufferAttribute(phases, 1));
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float phase; uniform float uTime; uniform float uHype;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float beat = sin(uTime * (3.0 + sin(phase) * 0.8) + phase);
           transformed.y *= 1.0 + 0.05 * beat;
           transformed.y += max(0.0, beat) * (0.06 + uHype * 1.1);
           transformed.x += sin(uTime * 1.7 + phase) * 0.05;`,
        );
    };

    const mesh = new THREE.InstancedMesh(pom, material, seats.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const color = new THREE.Color();
    seats.forEach((seat, i) => {
      const size = 0.85 + rand(i * 3) * 0.45;
      m.compose(new THREE.Vector3(seat.x, seat.y, seat.z), q.setFromAxisAngle(up, seat.yaw), new THREE.Vector3(size, size, size));
      mesh.setMatrixAt(i, m);
      // Home fans fill the -x half, away fans the +x half, with a few neutrals everywhere.
      const team = TEAMS[seat.x < 0 ? 0 : 1];
      const shades = [team.color, team.color, team.light, COLORS.thread, COLORS.tape, '#b98cff'];
      mesh.setColorAt(i, color.set(shades[Math.floor(rand(i + 11) * shades.length)]));
    });
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }
}

/** Repeatable pseudo-random number, so the stands look the same on every visit. */
function rand(n: number) {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
}
