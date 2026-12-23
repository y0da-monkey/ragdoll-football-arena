import { multiplyQuat, quatAboutX, quatAboutY, rotateByQuat } from './math.ts';
import { GROUPS, RAPIER } from './physics.ts';
import { BONES, PELVIS_HEIGHT } from './skeleton.ts';
import type { Vec3 } from './types.ts';

/** Collision shape and weight of each bone, in skeleton order. `half` is the straight part of a capsule. */
const LIMBS = [
  { radius: 0.17, half: 0, mass: 2.6 }, // pelvis
  { radius: 0.2, half: 0.07, mass: 3 }, // chest
  { radius: 0.29, half: 0, mass: 1.4 }, // head
  { radius: 0.07, half: 0.07, mass: 0.45 }, // upper arms and forearms
  { radius: 0.075, half: 0.08, mass: 0.4 },
  { radius: 0.07, half: 0.07, mass: 0.45 },
  { radius: 0.075, half: 0.08, mass: 0.4 },
  { radius: 0.085, half: 0.08, mass: 0.9 }, // thighs and shins
  { radius: 0.085, half: 0.1, mass: 0.8 },
  { radius: 0.085, half: 0.08, mass: 0.9 },
  { radius: 0.085, half: 0.1, mass: 0.8 },
];

/**
 * How firmly each joint pulls back towards standing straight, as [stiffness, damping].
 * This is the stuffing: with none the doll is an empty sock, with too much it is a plank.
 */
const STUFFING: Record<string, [number, number]> = {
  chest: [90, 7],
  head: [90, 7],
  upperArm: [14, 2.2],
  foreArm: [18, 2.5],
  thigh: [26, 3.2],
  shin: [20, 2.8],
};

/**
 * Hinges bend around the doll's left-right axis only, between these angles (radians, positive is
 * forwards for the body and backwards for the legs). The waist and neck need hard limits: with
 * springs alone, a doll that landed on its head folded in half.
 */
const HINGES: Record<string, [number, number]> = {
  chest: [-0.7, 1.1],
  head: [-0.6, 0.75],
  foreArm: [-2.3, 0.05],
  shin: [-0.05, 2.3],
};

const { AngX, AngY, AngZ } = RAPIER.JointAxis;

/** The limp version of a player: eleven bodies held together by joints. Switched off while standing. */
export class Ragdoll {
  readonly bodies: RAPIER.RigidBody[];

  constructor(world: RAPIER.World, id: number) {
    this.bodies = BONES.map((_, i) => {
      const { radius, half, mass } = LIMBS[i];
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setAngularDamping(1.1).setLinearDamping(0.1).setCanSleep(false).setEnabled(false),
      );
      const shape = half ? RAPIER.ColliderDesc.capsule(half, radius) : RAPIER.ColliderDesc.ball(radius);
      world.createCollider(shape.setMass(mass).setFriction(0.9).setRestitution(0.35).setCollisionGroups(GROUPS.ragdoll(id)), body);
      return body;
    });

    BONES.forEach((bone, i) => {
      if (bone.parent < 0) return;
      const from = (b: number) => ({
        x: bone.joint[0] - BONES[b].center[0],
        y: bone.joint[1] - BONES[b].center[1],
        z: bone.joint[2] - BONES[b].center[2],
      });
      const kind = bone.name.replace(/[LR]$/, '');
      const [stiffness, damping] = STUFFING[kind];
      const hinge = HINGES[kind];
      const data = hinge
        ? RAPIER.JointData.revolute(from(bone.parent), from(i), { x: 1, y: 0, z: 0 })
        : RAPIER.JointData.spherical(from(bone.parent), from(i));
      const joint = world.createImpulseJoint(data, this.bodies[bone.parent], this.bodies[i], true);
      const model = RAPIER.MotorModel.AccelerationBased; // same feel for light and heavy limbs
      if (joint instanceof RAPIER.RevoluteImpulseJoint) {
        joint.setLimits(hinge[0], hinge[1]);
        joint.configureMotorModel(model);
        joint.configureMotorPosition(0, stiffness, damping);
      } else {
        // Rapier 0.21 hands back ball joints as the "generic" class, which lacks the motor functions.
        const ball: RAPIER.SphericalImpulseJoint = Object.setPrototypeOf(joint, RAPIER.SphericalImpulseJoint.prototype);
        for (const axis of [AngX, AngY, AngZ]) {
          ball.configureMotorModel(axis, model);
          ball.configureMotorPosition(axis, 0, stiffness, damping);
        }
      }
    });
  }

  /**
   * Switch on, starting from an upright pose (or tipped forward by `pitch`, for a dive).
   * `spin` is an angular velocity for the whole body, so it tumbles as one before the limbs take over.
   */
  start(pelvis: Vec3, yaw: number, pitch: number, velocity: Vec3, spin: Vec3) {
    const turn = multiplyQuat(quatAboutY(yaw), quatAboutX(pitch));
    BONES.forEach((bone, i) => {
      const r = rotateByQuat(bone.center[0], bone.center[1] - PELVIS_HEIGHT, bone.center[2], turn);
      const body = this.bodies[i];
      body.setEnabled(true);
      body.setTranslation({ x: pelvis.x + r.x, y: Math.max(LIMBS[i].radius, pelvis.y + r.y), z: pelvis.z + r.z }, true);
      body.setRotation(turn, true);
      body.setLinvel(
        {
          x: velocity.x + spin.y * r.z - spin.z * r.y,
          y: velocity.y + spin.z * r.x - spin.x * r.z,
          z: velocity.z + spin.x * r.y - spin.y * r.x,
        },
        true,
      );
      body.setAngvel(spin, true);
    });
  }

  stop() {
    for (const body of this.bodies) body.setEnabled(false);
  }
}
