/**
 * The doll's skeleton, standing up straight and facing +z with its feet at y = 0.
 * Its left side is +x. The visible model and the physics ragdoll are both built from this list, so
 * they always line up.
 */
export interface Bone {
  name: string;
  /** Index of the bone this one hangs from, or -1 for the pelvis. */
  parent: number;
  /** Where it is attached to its parent. */
  joint: [number, number, number];
  /** Middle of the limb. */
  center: [number, number, number];
}

const HIP = 0.11;
const SHOULDER = 0.25;

const arm = (side: 'L' | 'R', first: number): Bone[] => {
  const x = side === 'L' ? SHOULDER : -SHOULDER;
  return [
    { name: `upperArm${side}`, parent: 1, joint: [x, 1.06, 0], center: [x, 0.95, 0] },
    { name: `foreArm${side}`, parent: first, joint: [x, 0.84, 0], center: [x, 0.71, 0] },
  ];
};

const leg = (side: 'L' | 'R', first: number): Bone[] => {
  const x = side === 'L' ? HIP : -HIP;
  return [
    { name: `thigh${side}`, parent: 0, joint: [x, 0.58, 0], center: [x, 0.45, 0] },
    { name: `shin${side}`, parent: first, joint: [x, 0.32, 0], center: [x, 0.17, 0] },
  ];
};

export const BONES: Bone[] = [
  { name: 'pelvis', parent: -1, joint: [0, 0.62, 0], center: [0, 0.62, 0] },
  { name: 'chest', parent: 0, joint: [0, 0.72, 0], center: [0, 0.92, 0] },
  { name: 'head', parent: 1, joint: [0, 1.14, 0], center: [0, 1.43, 0] },
  ...arm('L', 3),
  ...arm('R', 5),
  ...leg('L', 7),
  ...leg('R', 9),
];

export const PELVIS_HEIGHT = BONES[0].center[1];

/** Handy names for the indices above. */
export const B = {
  pelvis: 0,
  chest: 1,
  head: 2,
  upperArmL: 3,
  foreArmL: 4,
  upperArmR: 5,
  foreArmR: 6,
  thighL: 7,
  shinL: 8,
  thighR: 9,
  shinR: 10,
} as const;
