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
