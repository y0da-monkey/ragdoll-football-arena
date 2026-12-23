import * as THREE from 'three';
import { KICK } from '../../../shared/tuning.ts';
import { stitches } from './geometry.ts';
import { COLORS } from './palette.ts';

const DASHES = 14;

/** Stitched marks on the mat for the person playing: a ring under their doll and a line showing where a shot will go. */
export class PlayerMarker {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly line: THREE.InstancedMesh;
  private readonly weak = new THREE.Color(COLORS.thread);
  private readonly strong = new THREE.Color('#ff3b2f');
  private readonly color = new THREE.Color();

  constructor() {
    const points = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62);
    });
    this.ring = new THREE.Mesh(
      stitches(new THREE.CatmullRomCurve3(points, true), 12, '#fff', 0.034, 0.6).scale(1, 0.4, 1),
      new THREE.MeshBasicMaterial({ color: COLORS.tape, transparent: true, opacity: 0.95 }),
    );
    this.ring.position.y = 0.03;
    this.line = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.085, 0.24, 3, 8).rotateX(Math.PI / 2).scale(1, 0.4, 1),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 }),
      DASHES,
    );
    this.line.frustumCulled = false;
    this.group.add(this.ring, this.line);
  }

  /** `charge` is in seconds; `aim` is the direction the shot will take. */
  update(player: THREE.Vector3, ball: THREE.Vector3, aim: number, charge: number, dt: number) {
    this.ring.position.set(player.x, 0.03, player.z);
    this.ring.rotation.y += dt * 0.8;
    this.ring.visible = player.y < 2.6;

    this.line.visible = charge > 0.05 && ball.distanceTo(player) < 2.6;
    if (!this.line.visible) return;
    const power = Math.min(1, charge / KICK.chargeTime);
    const dir = new THREE.Vector3(Math.sin(aim), 0, Math.cos(aim));
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), aim);
    const m = new THREE.Matrix4();
    const shown = 3 + Math.round(power * (DASHES - 3));
    for (let i = 0; i < DASHES; i++) {
      const at = ball.clone().addScaledVector(dir, 0.7 + i * 0.55).setY(0.035);
      const size = i < shown ? 1 : 0;
      this.line.setMatrixAt(i, m.compose(at, turn, new THREE.Vector3(size, size, size)));
    }
    this.line.instanceMatrix.needsUpdate = true;
    (this.line.material as THREE.MeshBasicMaterial).color.copy(this.color.lerpColors(this.weak, this.strong, power));
  }
}
