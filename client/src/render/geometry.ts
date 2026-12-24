import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Placement {
  at?: [number, number, number];
  rot?: [number, number, number];
  scale?: number | [number, number, number];
}

const matrix = new THREE.Matrix4();
const euler = new THREE.Euler();
const quat = new THREE.Quaternion();

/** Move a shape into place and dye it one colour, ready to be sewn together with `merge`. */
export function piece(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, place: Placement = {}) {
  const g = geometry.clone();
  // `merge` wants all pieces with an index or none. With one, corners that triangles share are only worked out once.
  if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
  const [x, y, z] = place.at ?? [0, 0, 0];
  const [rx, ry, rz] = place.rot ?? [0, 0, 0];
  const s = place.scale ?? 1;
  const [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s;
  matrix.compose(new THREE.Vector3(x, y, z), quat.setFromEuler(euler.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(matrix);

  const c = new THREE.Color(color);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Join several pieces into one mesh, so a detailed model still costs a single draw call. */
export function merge(pieces: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(pieces);
  if (!merged) throw new Error('Pieces have different attributes and cannot be merged');
  return merged;
}

/** Thread stitches laid along a path: short rounded dashes, like a running stitch. */
export function stitches(
  path: THREE.Curve<THREE.Vector3>,
  count: number,
  color: THREE.ColorRepresentation,
  radius = 0.012,
  fill = 0.6,
) {
  const step = path.getLength() / count;
  const dash = new THREE.CapsuleGeometry(radius, Math.max(0.001, step * fill - radius * 2), 2, 5);
  const up = new THREE.Vector3(0, 1, 0);
  return merge(
    Array.from({ length: count }, (_, i) => {
      const t = (i + 0.5) / count;
      const p = path.getPointAt(t);
      const e = euler.setFromQuaternion(quat.setFromUnitVectors(up, path.getTangentAt(t)));
      return piece(dash, color, { at: [p.x, p.y, p.z], rot: [e.x, e.y, e.z] });
    }),
  );
}

/**
 * Plain matte cloth. `fuzz` adds a soft bright rim where the surface turns away from the camera,
 * which is what makes felt and plush look furry instead of plastic.
 */
export function cloth(options: THREE.MeshLambertMaterialParameters = {}, fuzz = 0.55) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, ...options });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fuzz = { value: fuzz };
    shader.fragmentShader = `uniform float fuzz;\n${shader.fragmentShader}`.replace(
      '#include <opaque_fragment>',
      `float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.5);
       outgoingLight += (diffuseColor.rgb * 0.7 + 0.12) * rim * fuzz;
       #include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => 'cloth'; // one shader for all cloth, however fuzzy
  return material;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Euler angles that point a shape's y axis along a direction. */
export function pointing(dir: THREE.Vector3): [number, number, number] {
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir.clone().normalize()));
  return [e.x, e.y, e.z];
}

/** A rounded rod between two points: a strand of yarn, a limb, a stick. */
export function rod(from: THREE.Vector3, to: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, sides = 6) {
  const dir = to.clone().sub(from);
  const mid = from.clone().add(to).multiplyScalar(0.5);
  return piece(new THREE.CapsuleGeometry(radius, dir.length(), 2, sides), color, {
    at: [mid.x, mid.y, mid.z],
    rot: pointing(dir),
  });
}

/** Take something out of the scene and free its graphics memory. Shared materials simply get uploaded again if needed. */
export function discard(root: THREE.Object3D) {
  root.removeFromParent();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    for (const material of [node.material].flat() as THREE.MeshLambertMaterial[]) {
      if (material.map instanceof THREE.CanvasTexture) material.map.dispose();
      material.dispose();
    }
    if (node instanceof THREE.InstancedMesh) node.dispose();
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
  });
}
