import { ARENA } from '../tuning.ts';

/** A straight stretch of wall, listed so that the pitch is always on its left when walking a -> b. */
export interface WallSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

const { halfLength: L, halfWidth: W, cornerCut: C, goalHalfWidth: G } = ARENA;

/** The ground plan of the arena. The physics colliders and the visible walls are both built from this. */
export const WALLS: WallSegment[] = [
  // long side, +z
  { ax: L - C, az: W, bx: -(L - C), bz: W },
  // corners and end wall, -x
  { ax: -(L - C), az: W, bx: -L, bz: W - C },
  { ax: -L, az: W - C, bx: -L, bz: G },
  { ax: -L, az: -G, bx: -L, bz: -(W - C) },
  { ax: -L, az: -(W - C), bx: -(L - C), bz: -W },
  // long side, -z
  { ax: -(L - C), az: -W, bx: L - C, bz: -W },
  // corners and end wall, +x
  { ax: L - C, az: -W, bx: L, bz: -(W - C) },
  { ax: L, az: -(W - C), bx: L, bz: -G },
  { ax: L, az: G, bx: L, bz: W - C },
  { ax: L, az: W - C, bx: L - C, bz: W },
];

/** Length, midpoint and outward-facing normal of a wall. */
export function wallFrame(w: WallSegment) {
  const dx = w.bx - w.ax;
  const dz = w.bz - w.az;
  const length = Math.hypot(dx, dz);
  return {
    length,
    midX: (w.ax + w.bx) / 2,
    midZ: (w.az + w.bz) / 2,
    /** Rotation around y that makes a box's x axis run along the wall and its z axis point outwards. */
    angle: Math.atan2(dz, -dx),
    outX: dz / length,
    outZ: -dx / length,
  };
}

/** Move a point the shortest way so that a circle around it fits inside the arena (goals included). */
export function keepInside(x: number, z: number, radius: number) {
  if (Math.abs(x) > L - radius && Math.abs(z) < G) {
    const limitX = L + ARENA.goalDepth - radius;
    const limitZ = G - radius;
    return { x: Math.min(limitX, Math.max(-limitX, x)), z: Math.min(limitZ, Math.max(-limitZ, z)) };
  }
  for (const wall of WALLS) {
    const f = wallFrame(wall);
    const over = (x - f.midX) * f.outX + (z - f.midZ) * f.outZ + radius;
    if (over > 0) {
      x -= f.outX * over;
      z -= f.outZ * over;
    }
  }
  return { x, z };
}
