import * as THREE from 'three';
import type { Team } from '../../../shared/sim/types.ts';
import { merge, piece, pointing, rod, stitches } from './geometry.ts';
import type { Look } from './looks.ts';
import { COLORS, TEAMS } from './palette.ts';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Head size and centre, measured from the neck joint. */
const R = 0.3;
const HEAD = v(0, 0.29, 0);

/**
 * One merged geometry per bone, in the order of the shared skeleton. Each is modelled around its own
 * joint, hanging down for limbs and standing up for the chest and head.
 */
export function dollGeometry(look: Look, team: Team): THREE.BufferGeometry[] {
  const kit = TEAMS[team];
  const shorts = team === 0 ? COLORS.thread : '#ffe9a8';
  const s = look.skin;
  const thread = COLORS.thread;
  const down = (y: number) => v(0, y, 0);

  const pelvis = merge([
    piece(new THREE.SphereGeometry(0.2, 16, 12), shorts, { scale: [1.1, 0.78, 0.9] }),
    piece(new THREE.TorusGeometry(0.185, 0.035, 6, 18), kit.dark, { at: [0, 0.09, 0], rot: [Math.PI / 2, 0, 0], scale: [1.08, 0.9, 1] }),
  ]);

  const ring = (y: number, rx: number, rz: number) =>
    new THREE.CatmullRomCurve3(
      Array.from({ length: 12 }, (_, i) => v(Math.cos((i / 12) * Math.PI * 2) * rx, y, Math.sin((i / 12) * Math.PI * 2) * rz)),
      true,
    );
  const chest = merge([
    piece(new THREE.CapsuleGeometry(0.205, 0.16, 6, 18), kit.color, { at: [0, 0.2, 0], scale: [1.12, 1, 0.86] }),
    piece(new THREE.CylinderGeometry(0.2, 0.235, 0.16, 18, 1, true), kit.color, { at: [0, 0.03, 0], scale: [1.08, 1, 0.88] }),
    piece(new THREE.TorusGeometry(0.105, 0.035, 6, 16), thread, { at: [0, 0.4, 0], rot: [Math.PI / 2, 0, 0], scale: [1.15, 1, 1] }),
    stitches(ring(-0.025, 0.262, 0.213), 18, thread, 0.011),
    // side seams
    ...[-1, 1].map((d) => stitches(new THREE.LineCurve3(v(d * 0.236, 0.05, 0), v(d * 0.236, 0.27, 0)), 5, kit.light, 0.01)),
  ]);

  const head = merge([
    piece(new THREE.SphereGeometry(R, 24, 18), s, { at: HEAD.toArray(), scale: [1.04, 0.97, 0.98] }),
    piece(new THREE.CylinderGeometry(0.075, 0.085, 0.1, 10), s, { at: [0, 0.0, 0] }),
    ...face(look),
    ...hair(look),
  ]);

  const upperArm = merge([
    piece(new THREE.SphereGeometry(0.1, 12, 10), kit.color),
    piece(new THREE.CylinderGeometry(0.095, 0.118, 0.17, 12, 1, true), kit.color, { at: [0, -0.07, 0] }),
    piece(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 12, 1, true), thread, { at: [0, -0.145, 0] }),
    rod(down(-0.06), down(-0.21), 0.066, s, 10),
  ]);
  const foreArm = (side: number) =>
    merge([
      rod(down(0), down(-0.18), 0.064, s, 10),
      piece(new THREE.SphereGeometry(0.092, 12, 10), s, { at: [0, -0.235, 0], scale: [0.85, 1.1, 1] }),
      rod(v(0, -0.2, 0.05), v(-side * 0.02, -0.235, 0.12), 0.034, s, 8), // thumb
      stitches(ring(-0.15, 0.067, 0.067), 7, look.accent, 0.009),
    ]);

  const thigh = merge([
    piece(new THREE.SphereGeometry(0.115, 12, 10), shorts),
    piece(new THREE.CylinderGeometry(0.11, 0.142, 0.17, 12, 1, true), shorts, { at: [0, -0.08, 0] }),
    piece(new THREE.CylinderGeometry(0.144, 0.144, 0.028, 12, 1, true), kit.color, { at: [0, -0.155, 0] }),
    rod(down(-0.08), down(-0.25), 0.073, s, 10),
  ]);
  const shin = merge([
    rod(down(0), down(-0.2), 0.072, kit.color, 10),
    piece(new THREE.TorusGeometry(0.073, 0.022, 6, 14), thread, { at: [0, -0.045, 0], rot: [Math.PI / 2, 0, 0] }),
    // boot
    piece(new THREE.SphereGeometry(0.1, 14, 10), look.boots, { at: [0, -0.25, 0.045], scale: [0.95, 0.72, 1.6] }),
    piece(new THREE.CylinderGeometry(0.083, 0.095, 0.09, 12), look.boots, { at: [0, -0.2, -0.005] }),
    piece(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 16), COLORS.ink, { at: [0, -0.305, 0.045], scale: [0.9, 1, 1.55] }),
    ...[0, 1, 2].map((i) =>
      piece(new THREE.CapsuleGeometry(0.01, 0.07, 2, 5), thread, { at: [0, -0.185 - i * 0.012, 0.09 + i * 0.035], rot: [0, 0, Math.PI / 2] }),
    ),
  ]);

  return [pelvis, chest, head, upperArm, foreArm(1), upperArm, foreArm(-1), thigh, shin, thigh, shin];
}

/** A point on the head. `side` and `up` are angles from the tip of the nose. */
function onHead(side: number, up: number, lift = 1) {
  return v(
    Math.sin(side) * Math.cos(up) * R * 1.04 * lift,
    Math.sin(up) * R * 0.97 * lift,
    Math.cos(side) * Math.cos(up) * R * 0.98 * lift,
  ).add(HEAD);
}

/** Button eyes, felt brows, stitched mouth and rosy cheeks. */
function face(look: Look) {
  const parts: THREE.BufferGeometry[] = [];
  const outward = (p: THREE.Vector3) => p.clone().sub(HEAD);
  for (const d of [-1, 1]) {
    const size = d === 1 ? 0.07 : 0.062; // slightly mismatched buttons
    const eye = onHead(d * 0.42, 0.12, 1.0);
    const rot = pointing(outward(eye));
    parts.push(
      piece(new THREE.CylinderGeometry(size, size, 0.05, 16), COLORS.ink, { at: eye.toArray(), rot }),
      piece(new THREE.TorusGeometry(size * 0.86, 0.011, 5, 16), '#57406e', {
        at: onHead(d * 0.42, 0.12, 1.085).toArray(),
        rot: new THREE.Euler().setFromQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v(0, 0, 1), outward(eye).normalize()),
        ).toArray().slice(0, 3) as [number, number, number],
      }),
    );
    // Four holes joined by a cross of thread.
    for (const [a, b] of [[-1, -1], [1, -1]]) {
      const k = 0.075;
      parts.push(rod(onHead(d * 0.42 + a * k, 0.12 + b * k, 1.085), onHead(d * 0.42 - a * k, 0.12 - b * k, 1.085), 0.0085, COLORS.thread, 5));
    }
    const tilt = look.brow * 0.16;
    parts.push(rod(onHead(d * 0.2, 0.46 - tilt, 1.02), onHead(d * 0.6, 0.46 + tilt, 1.02), 0.02, look.hair === 'thimble' ? COLORS.ink : look.hairColor, 6));
    const cheek = onHead(d * 0.72, -0.24, 0.99);
    parts.push(piece(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 12), '#ff8f8f', { at: cheek.toArray(), rot: pointing(outward(cheek)) }));
  }
  const mouth = new THREE.CatmullRomCurve3(
    [-0.34, -0.17, 0, 0.17, 0.34].map((a) => onHead(a, -0.36 - look.smile * (1 - (a / 0.34) ** 2) * 1.6 + look.smile * 0.8, 1.015)),
  );
  parts.push(stitches(mouth, 5, '#7c1f3a', 0.014, 0.72));
  parts.push(piece(new THREE.SphereGeometry(0.032, 8, 6), look.accent, { at: onHead(0, -0.08, 1.04).toArray() }));
  // A darned patch, because every good doll has been repaired at least once.
  const patch = onHead(-1.25, 0.5, 1.0);
  parts.push(piece(new THREE.BoxGeometry(0.11, 0.022, 0.11), look.accent, { at: patch.toArray(), rot: pointing(outward(patch)) }));
  return parts;
}

/** Yarn hair (and one thimble). */
function hair(look: Look): THREE.BufferGeometry[] {
  const c = look.hairColor;
  const cap = (reach: number, tilt = -0.22) =>
    piece(new THREE.SphereGeometry(R * 1.06, 20, 10, 0, Math.PI * 2, 0, reach), c, { at: HEAD.toArray(), rot: [tilt, 0, 0], scale: [1.04, 0.99, 1] });
  /** Points spread evenly over the top of the head, front ones first dropped so the face stays clear. */
  const scalp = (count: number, lowest: number) =>
    Array.from({ length: count }, (_, i) => {
      const y = 1 - ((i + 0.5) / count) * (1 - lowest);
      const a = i * 2.39996;
      const r = Math.sqrt(1 - y * y);
      return v(Math.cos(a) * r, y, Math.sin(a) * r);
    }).filter((d) => d.z < 0.35 || d.y > 0.62);

  switch (look.hair) {
    case 'mop':
      return [
        cap(1.25),
        ...scalp(54, -0.1).map((d, i) => {
          const from = d.clone().multiplyScalar(R * 1.02).add(HEAD);
          const to = from.clone().add(v(d.x * 0.09, -0.1 - (i % 3) * 0.025 + d.y * 0.09, d.z * 0.09));
          return rod(from, to, 0.034, i % 4 ? c : '#f07a45', 5);
        }),
      ];
    case 'puff': {
      // A big round puff of tight curls: lots of little balls of yarn on one large one.
      const middle = v(0, 0.45, -0.09);
      return [
        piece(new THREE.SphereGeometry(0.35, 18, 14), c, { at: middle.toArray(), scale: [1.12, 1, 1] }),
        ...Array.from({ length: 70 }, (_, i) => {
          const y = 1 - ((i + 0.5) / 70) * 1.7;
          const r = Math.sqrt(1 - y * y);
          return v(Math.cos(i * 2.39996) * r * 1.12, y, Math.sin(i * 2.39996) * r);
        })
          .filter((d) => d.z < 0.5 || d.y > 0.35)
          .map((d, i) => piece(new THREE.SphereGeometry(0.075, 7, 6), i % 3 ? c : '#573049', { at: d.multiplyScalar(0.345).add(middle).toArray() })),
        piece(new THREE.TorusGeometry(R * 1.02, 0.028, 8, 28), look.accent, { at: [0, 0.38, 0], rot: [Math.PI / 2 - 0.42, 0, 0], scale: [1.04, 0.98, 1] }),
      ];
    }
    case 'plaits':
      return [
        cap(1.35, -0.3),
        ...[-1, 1].flatMap((d) => {
          const beads = Array.from({ length: 5 }, (_, i) =>
            piece(new THREE.SphereGeometry(0.068 - i * 0.006, 10, 8), i % 2 ? '#6a3850' : c, {
              at: [d * (0.32 + i * 0.022), 0.3 - i * 0.085, -0.06],
              scale: [1, 0.85, 1],
            }),
          );
          return [
            ...beads,
            piece(new THREE.TorusGeometry(0.045, 0.022, 6, 12), look.accent, { at: [d * 0.425, -0.09, -0.06], rot: [Math.PI / 2, 0, 0] }),
            piece(new THREE.ConeGeometry(0.05, 0.09, 8), c, { at: [d * 0.43, -0.14, -0.06], rot: [Math.PI, 0, 0] }),
          ];
        }),
      ];
    case 'threads':
      return [-0.5, 0, 0.5].map((a, i) => {
        const curve = new THREE.QuadraticBezierCurve3(
          v(Math.sin(a) * 0.06, 0.57, 0),
          v(Math.sin(a) * 0.16, 0.76, 0),
          v(Math.sin(a) * 0.36, 0.74 + (i % 2) * 0.06, 0.04),
        );
        return piece(new THREE.TubeGeometry(curve, 8, 0.016, 5), c);
      });
    case 'thimble':
      return [
        piece(new THREE.CylinderGeometry(0.215, 0.3, 0.29, 24), c, { at: [0, 0.55, -0.02], rot: [-0.1, 0, 0] }),
        piece(new THREE.TorusGeometry(0.3, 0.03, 8, 26), look.accent, { at: [0, 0.41, -0.01], rot: [Math.PI / 2 - 0.1, 0, 0] }),
        ...Array.from({ length: 30 }, (_, i) => {
          const row = i % 3;
          const a = ((Math.floor(i / 3) + row * 0.5) / 10) * Math.PI * 2;
          const r = 0.287 - row * 0.023;
          return piece(new THREE.SphereGeometry(0.019, 6, 5), look.accent, { at: [Math.cos(a) * r, 0.475 + row * 0.075, Math.sin(a) * r - 0.02] });
        }),
      ];
    case 'mohawk':
      return Array.from({ length: 13 }, (_, i) => {
        const a = 0.95 - (i / 12) * 2.6;
        const d = v(0, Math.cos(a), Math.sin(a));
        const tall = 1.42 + 0.22 * Math.sin((i / 12) * Math.PI);
        return [-0.045, 0.045].map((x) =>
          rod(
            d.clone().multiplyScalar(R * 0.95).add(HEAD).add(v(x, 0, 0)),
            d.clone().multiplyScalar(R * tall).add(HEAD).add(v(x * 0.4, 0, -0.03)),
            0.036, i % 2 ? c : '#5fb52b', 5,
          ),
        );
      }).flat();
    case 'fringe':
      return [
        cap(1.3, -0.12),
        ...Array.from({ length: 26 }, (_, i) => {
          const a = (i / 26) * Math.PI * 2;
          const front = Math.cos(a) > 0.35;
          const top = onHead(a, 0.72, 1.02);
          return rod(top, onHead(a + (i % 2 ? 0.07 : -0.05), front ? 0.33 : -0.35 - (i % 3) * 0.08, 1.1), 0.037, i % 3 ? c : '#ffe08a', 5);
        }),
      ];
    case 'beanie':
      return [
        cap(1.18, -0.15),
        piece(new THREE.TorusGeometry(R * 0.98, 0.05, 8, 26), look.accent, { at: [0, 0.4, -0.01], rot: [Math.PI / 2 - 0.15, 0, 0], scale: [1.05, 1, 1] }),
        piece(new THREE.IcosahedronGeometry(0.1, 1), look.accent, { at: [0, 0.66, -0.05] }),
        ...[-0.9, -0.45, 0, 0.45, 0.9].map((a) => {
          const arc = new THREE.QuadraticBezierCurve3(onHead(a, 0.5, 1.07), onHead(a * 0.8, 1.0, 1.1), onHead(a, 1.45, 1.07));
          return stitches(arc, 5, look.accent, 0.012);
        }),
      ];
  }
}
