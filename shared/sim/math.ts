export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Wrap an angle to -PI..PI. */
export const wrapAngle = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/** Turn from one angle towards another by at most `step`, taking the short way round. */
export const turnTowards = (from: number, to: number, step: number) =>
  wrapAngle(from + clamp(wrapAngle(to - from), -step, step));

/** Horizontal direction for a yaw angle. Yaw 0 looks along +z. */
export const yawToDir = (yaw: number) => ({ x: Math.sin(yaw), z: Math.cos(yaw) });

export const dirToYaw = (x: number, z: number) => Math.atan2(x, z);

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const quatAboutY = (angle: number): Quat => ({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) });
export const quatAboutX = (angle: number): Quat => ({ x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) });

export const multiplyQuat = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});

export function rotateByQuat(x: number, y: number, z: number, q: Quat) {
  const tx = 2 * (q.y * z - q.z * y);
  const ty = 2 * (q.z * x - q.x * z);
  const tz = 2 * (q.x * y - q.y * x);
  return {
    x: x + q.w * tx + q.y * tz - q.z * ty,
    y: y + q.w * ty + q.z * tx - q.x * tz,
    z: z + q.w * tz + q.x * ty - q.y * tx,
  };
}
