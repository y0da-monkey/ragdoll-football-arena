import * as THREE from 'three';
import { ARENA } from '../../../shared/tuning.ts';
import { WALLS, wallFrame } from '../../../shared/sim/arenaShape.ts';
import { cloth, merge, piece } from './geometry.ts';
import { COLORS, TEAMS } from './palette.ts';
import { crochet, cuttingMat, measuringTape, planks, ruler, tulle } from './textures.ts';

const WALL_HEIGHT = 1.3;
const FENCE_TOP = 4.3;
const { halfLength: L, halfWidth: W, cornerCut: C, goalHalfWidth: G, goalHeight: GH, goalDepth: GD } = ARENA;

/** A wall whose materials fade out when the camera is on the far side of it. */
interface FadingWall {
  materials: THREE.Material[];
  x: number;
  z: number;
  outX: number;
  outZ: number;
  opacity: number;
  /** Tulle is see-through already, so its material has a lower ceiling than the boards. */
  full: number[];
}

/** The cutting-mat pitch, ruler walls, tulle fence and pencil goals. */
export class ArenaView {
  readonly group = new THREE.Group();
  private readonly walls: FadingWall[] = [];
  private readonly nets = [0, 1].map(() => ({ uBulge: { value: 0 }, kick: 0, time: 99 }));
  private readonly needles: THREE.BufferGeometry[] = [];

  constructor() {
    const table = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshLambertMaterial({ map: planks() }));
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.12;
    const mat = new THREE.Mesh(
      new THREE.BoxGeometry(50, 0.12, 36),
      new THREE.MeshLambertMaterial({ map: cuttingMat(50, 36, L, W) }),
    );
    mat.position.y = -0.06;
    table.receiveShadow = mat.receiveShadow = true;
    this.group.add(table, mat, markings());

    // Neighbouring walls share a corner needle; only walls that start at a goal mouth need both ends.
    for (const w of WALLS) this.addWall(wallFrame(w), Math.abs(w.az) === G);
    const needles = new THREE.Mesh(merge(this.needles), cloth({}, 0.3));
    needles.castShadow = true;
    this.group.add(needles);
    this.addGoal(-1);
    this.addGoal(1);
  }

  /** Make a goal net bulge. `side` is the team that defends that goal. */
  hitNet(side: number, strength: number) {
    this.nets[side].kick = Math.min(1.3, strength);
    this.nets[side].time = 0;
  }

  update(dt: number, camera: THREE.Vector3) {
    for (const wall of this.walls) {
      const outside = (camera.x - wall.x) * wall.outX + (camera.z - wall.z) * wall.outZ > -0.3;
      const goal = outside ? 0.14 : 1;
      wall.opacity += (goal - wall.opacity) * Math.min(1, dt * 12);
      wall.materials.forEach((m, i) => {
        m.opacity = wall.full[i] * wall.opacity;
        m.depthWrite = m.opacity > 0.99;
      });
    }
    for (const net of this.nets) {
      net.time += dt;
      net.uBulge.value = net.kick * Math.exp(-net.time * 2.2) * Math.cos(net.time * 11);
    }
  }

  private addWall(f: ReturnType<typeof wallFrame>, bothEnds: boolean) {
    // Always `transparent`, even at full opacity: switching it on later would need a shader recompile.
    const wood = new THREE.MeshLambertMaterial({ color: COLORS.woodDark, transparent: true });
    const face = new THREE.MeshLambertMaterial({ map: ruler(f.length), transparent: true });
    const tapeMat = new THREE.MeshLambertMaterial({ map: measuringTape(f.length), transparent: true });
    const netting = fencing(f.length * 2.2, (FENCE_TOP - WALL_HEIGHT) * 2.2);

    const wall = new THREE.Group();
    wall.position.set(f.midX, 0, f.midZ);
    wall.rotation.y = f.angle;
    wall.updateMatrix();
    // The ruler is printed on the front and back; the four narrow sides are bare wood.
    const box = new THREE.BoxGeometry(f.length + 0.14, WALL_HEIGHT, 0.34);
    box.groups = [{ start: 0, count: 24, materialIndex: 0 }, { start: 24, count: 12, materialIndex: 1 }];
    const board = new THREE.Mesh(box, [wood, face]);
    board.position.set(0, WALL_HEIGHT / 2, 0.17);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(f.length + 0.2, 0.09, 0.5), tapeMat);
    tape.position.set(0, WALL_HEIGHT + 0.04, 0.17);
    const fence = new THREE.Mesh(new THREE.PlaneGeometry(f.length, FENCE_TOP - WALL_HEIGHT), netting);
    fence.position.set(0, (FENCE_TOP + WALL_HEIGHT) / 2, 0.17);
    board.castShadow = board.receiveShadow = true;

    // Knitting needles hold the fence up.
    const posts = Math.max(1, Math.round(f.length / 4));
    const pins = ['#ff7ab8', COLORS.tape, '#7fe0c2', '#c79bff'];
    for (let i = 0; i < posts + (bothEnds ? 1 : 0); i++) {
      const x = -f.length / 2 + (f.length * i) / posts;
      this.needles.push(
        piece(new THREE.CylinderGeometry(0.06, 0.06, FENCE_TOP + 0.1, 6), '#f3e6ff', { at: [x, FENCE_TOP / 2, 0.17] }).applyMatrix4(wall.matrix),
        piece(new THREE.IcosahedronGeometry(0.2, 1), pins[i % pins.length], { at: [x, FENCE_TOP + 0.2, 0.17] }).applyMatrix4(wall.matrix),
      );
    }

    wall.add(board, tape, fence);
    this.group.add(wall);
    this.walls.push({
      materials: [wood, face, tapeMat, netting],
      full: [1, 1, 1, 0.34],
      x: f.midX,
      z: f.midZ,
      outX: f.outX,
      outZ: f.outZ,
      opacity: 1,
    });
  }

  private addGoal(dir: 1 | -1) {
    const side = dir === -1 ? 0 : 1;
    const team = TEAMS[side];
    const goal = new THREE.Group();
    goal.position.x = dir * L;
    // Inside the group, +z points out of the pitch (into the net) for both goals.
    goal.rotation.y = (dir * Math.PI) / 2;

    const frame = new THREE.Mesh(
      merge([
        ...pencil(GH + 0.55, team.color, { at: [-G - 0.15, (GH + 0.55) / 2, 0.1] }),
        ...pencil(GH + 0.55, team.color, { at: [G + 0.15, (GH + 0.55) / 2, 0.1] }),
        ...pencil(G * 2 + 1.5, team.color, { at: [0, GH + 0.16, 0.1], rot: [0, 0, Math.PI / 2] }),
        ...[-1, 1].flatMap((s) =>
          [-0.1, 0, 0.1].map((o) =>
            piece(new THREE.TorusGeometry(0.23, 0.05, 5, 10), COLORS.thread, {
              at: [s * (G + 0.15), GH + 0.16 + o, 0.1],
              rot: [Math.PI / 2, s * 0.35, 0],
            }),
          ),
        ),
      ]),
      cloth({}, 0.25),
    );
    frame.castShadow = true;
    goal.add(frame);

    const uniform = this.nets[side].uBulge;
    const sheet = (w: number, h: number, bulge: number) => {
      const material = new THREE.MeshLambertMaterial({
        map: crochet(team.light, w * 2, h * 2),
        alphaTest: 0.35,
        side: THREE.DoubleSide,
      });
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uBulge = uniform;
        shader.uniforms.uDepth = { value: bulge };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uBulge; uniform float uDepth;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             transformed.z += uDepth * uBulge * sin(uv.x * PI) * sin(uv.y * PI);`,
          );
      };
      material.customProgramCacheKey = () => 'net';
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 10, 6), material);
      mesh.castShadow = true;
      return mesh;
    };
    const back = sheet(G * 2 + 0.3, GH + 0.1, 1);
    back.position.set(0, GH / 2, GD);
    const roof = sheet(G * 2 + 0.3, GD, -0.5);
    roof.position.set(0, GH + 0.05, GD / 2);
    roof.rotation.x = Math.PI / 2;
    const left = sheet(GD, GH, 0.4);
    left.position.set(-G - 0.15, GH / 2, GD / 2);
    left.rotation.y = -Math.PI / 2;
    const right = sheet(GD, GH, 0.4);
    right.position.set(G + 0.15, GH / 2, GD / 2);
    right.rotation.y = Math.PI / 2;
    goal.add(back, roof, left, right);

    // Fence above the crossbar.
    const netting = fencing(G * 4.4, 3.2);
    const above = new THREE.Mesh(new THREE.PlaneGeometry(G * 2, FENCE_TOP - GH - 0.3), netting);
    above.position.set(0, (FENCE_TOP + GH + 0.3) / 2, 0.17);
    goal.add(above);
    this.walls.push({ materials: [netting], full: [0.34], x: dir * L, z: 0, outX: dir, outZ: 0, opacity: 1 });

    this.group.add(goal);
  }
}

/** The see-through material of the fence, with its pattern repeated so many times across and up. */
const fencing = (across: number, up: number) =>
  new THREE.MeshLambertMaterial({
    map: tulle(across, up),
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
    forceSinglePass: true, // a flat sheet looks the same, and two passes set its shader up again twice per picture
  });

/** A six-sided pencil standing along y, tip up. */
function pencil(length: number, color: string, place: { at: [number, number, number]; rot?: [number, number, number] }) {
  const hex = (rTop: number, rBottom: number, h: number) => {
    const g = new THREE.CylinderGeometry(rTop, rBottom, h, 6).toNonIndexed();
    g.computeVertexNormals();
    return g;
  };
  const half = length / 2;
  const parts = [
    piece(hex(0.16, 0.16, length - 0.6), color, { at: [0, 0.05, 0] }),
    piece(hex(0.165, 0.165, 0.18), COLORS.gold, { at: [0, -half + 0.26, 0] }),
    piece(hex(0.15, 0.13, 0.18), '#ff9bb0', { at: [0, -half + 0.09, 0] }),
    piece(hex(0.05, 0.16, 0.26), '#f3d3a0', { at: [0, half - 0.12, 0] }),
    piece(hex(0.0, 0.05, 0.1), COLORS.ink, { at: [0, half + 0.06, 0] }),
  ];
  return parts.map((g) => piece(g, '#fff', place).setAttribute('color', g.attributes.color));
}

/** Pitch markings, sewn on in thick white thread. */
function markings() {
  const spots: { x: number; z: number; angle: number }[] = [];
  const sew = (points: [number, number][]) => {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1];
      const [bx, bz] = points[i];
      const length = Math.hypot(bx - ax, bz - az);
      const count = Math.max(1, Math.round(length / 0.72));
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        spots.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, angle: Math.atan2(-(bz - az), bx - ax) });
      }
    }
  };
  const arc = (cx: number, cz: number, r: number, from: number, to: number, steps: number): [number, number][] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const a = from + ((to - from) * i) / steps;
      return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
    });

  const e = 0.35; // the touchline sits just inside the wall
  const k = C - 0.15;
  sew([
    [-L + e, -W + k], [-L + k, -W + e], [L - k, -W + e], [L - e, -W + k],
    [L - e, W - k], [L - k, W - e], [-L + k, W - e], [-L + e, W - k], [-L + e, -W + k],
  ]);
  sew([[0, -W + e], [0, W - e]]);
  sew(arc(0, 0, 3.4, 0, Math.PI * 2, 30));
  for (const s of [-1, 1]) {
    sew([[s * (L - e), -5.2], [s * (L - 5), -5.2], [s * (L - 5), 5.2], [s * (L - e), 5.2]]);
    sew(arc(s * (L - 5), 0, 1.9, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2, 8));
  }

  const dash = new THREE.CapsuleGeometry(0.075, 0.4, 2, 6).rotateZ(Math.PI / 2).scale(1, 0.55, 1);
  const mesh = new THREE.InstancedMesh(dash, new THREE.MeshLambertMaterial({ color: COLORS.thread, emissive: '#6b5c4a' }), spots.length);
  const m = new THREE.Matrix4();
  spots.forEach((s, i) => mesh.setMatrixAt(i, m.makeRotationY(s.angle).setPosition(s.x, 0.02, s.z)));
  mesh.receiveShadow = true;
  return mesh;
}
