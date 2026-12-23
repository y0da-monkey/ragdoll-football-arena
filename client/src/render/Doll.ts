import * as THREE from 'three';
import { BONES } from '../../../shared/sim/skeleton.ts';
import type { Team } from '../../../shared/sim/types.ts';
import { dollGeometry } from './dollParts.ts';
import { cloth } from './geometry.ts';
import { LOOKS } from './looks.ts';
import { COLORS } from './palette.ts';
import { painted, weave } from './textures.ts';

/** A full-body pose: where the pelvis is, how it is turned, and how each bone is bent relative to its parent. */
export class Pose {
  readonly pelvis = new THREE.Vector3();
  readonly turns = BONES.map(() => new THREE.Quaternion());

  copy(other: Pose) {
    this.pelvis.copy(other.pelvis);
    this.turns.forEach((q, i) => q.copy(other.turns[i]));
    return this;
  }

  /** Move this pose part of the way towards another one. */
  blend(other: Pose, amount: number) {
    this.pelvis.lerp(other.pelvis, amount);
    this.turns.forEach((q, i) => q.slerp(other.turns[i], amount));
    return this;
  }
}

let clothMaterial: THREE.Material | undefined;

/** The visible stitched character. It has no opinions about movement: give it a pose and it takes it. */
export class Doll {
  readonly root = new THREE.Group();
  readonly bones: THREE.Mesh[];

  constructor(look: number, team: Team, shirtNumber: number) {
    clothMaterial ??= cloth({ map: weave([7, 7]) }, 0.6);
    const parts = dollGeometry(LOOKS[look % LOOKS.length], team);
    this.bones = parts.map((geometry) => {
      const mesh = new THREE.Mesh(geometry, clothMaterial);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
    BONES.forEach((bone, i) => {
      if (bone.parent < 0) return this.root.add(this.bones[i]);
      const from = BONES[bone.parent].joint;
      this.bones[i].position.set(bone.joint[0] - from[0], bone.joint[1] - from[1], bone.joint[2] - from[2]);
      return this.bones[bone.parent].add(this.bones[i]);
    });
    this.bones[1].add(shirtPrint(String(shirtNumber), -1), shirtPrint('', 1));
  }

  apply(pose: Pose) {
    this.bones[0].position.copy(pose.pelvis);
    this.bones.forEach((bone, i) => bone.quaternion.copy(pose.turns[i]));
  }

  dispose() {
    for (const bone of this.bones) bone.geometry.dispose();
    this.root.removeFromParent();
  }
}

/** A curved label sewn to the shirt: the number on the back, a button badge on the front. */
function shirtPrint(text: string, facing: 1 | -1) {
  const map = painted(128, 128, (ctx, w, h) => {
    ctx.fillStyle = ctx.strokeStyle = COLORS.thread;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (text) {
      ctx.font = '108px "Bagel Fat One", sans-serif';
      ctx.fillText(text, w / 2, h / 2 + 4);
    } else {
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.34, 20, 0, Math.PI * 2);
      ctx.stroke();
      for (const [x, y] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) ctx.fillRect(w * 0.72 + x - 2.5, h * 0.34 + y - 2.5, 5, 5);
    }
  });
  const width = 1.5;
  const print = new THREE.Mesh(
    new THREE.CylinderGeometry(0.212, 0.212, 0.26, 12, 1, true, (facing === 1 ? 0 : Math.PI) - width / 2, width),
    new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  print.position.y = 0.2;
  print.scale.set(1.12, 1, 0.86);
  return print;
}
