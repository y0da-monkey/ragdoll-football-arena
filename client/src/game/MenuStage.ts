import * as THREE from 'three';
import { PLAYER } from '../../../shared/tuning.ts';
import { Doll } from '../render/Doll.ts';
import { DollAnimator, type Motion } from '../render/dollAnimator.ts';
import { discard } from '../render/geometry.ts';
import { settings } from '../settings.ts';
import type { World } from './World.ts';

/** Just outside the wall, in front of one of the fence needles so that it does not cross the view. */
const SPOT = new THREE.Vector3(4, PLAYER.height / 2, 13.6);

/** Behind the main menu: your doll waits at the touchline, watching the pointer, while a match goes on. */
export class MenuStage {
  private doll: Doll | null = null;
  private readonly animator = new DollAnimator();
  private readonly motion: Motion = {
    pos: SPOT.clone(),
    vel: new THREE.Vector3(),
    yaw: 0,
    grounded: true,
    diving: false,
    charge: 0,
    dribble: null,
    lookAt: new THREE.Vector3(0, 1.5, 30),
  };
  private readonly pointer = new THREE.Vector2();
  private time = 0;
  private hop = 0;

  constructor(private readonly world: World) {
    window.addEventListener('pointermove', (e) => {
      this.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    });
  }

  show() {
    this.dress();
    this.hop = 0;
  }

  hide() {
    if (this.doll) discard(this.doll.root);
    this.doll = null;
  }

  /** Change into the doll chosen in the settings. */
  dress() {
    this.hide();
    this.doll = new Doll(settings.look, settings.team, 10);
    this.world.stage.scene.add(this.doll.root);
    this.hop = 0.7;
    this.animator.mood = 'cheer';
  }

  update(dt: number) {
    this.time += dt;
    this.hop -= dt;
    if (this.hop < 0) this.animator.mood = 'play';
    this.motion.yaw = -0.25 + this.pointer.x * 0.25;
    this.motion.lookAt.set(SPOT.x - 3 + this.pointer.x * 9, 1.5 + this.pointer.y * 4, 24);
    this.doll?.apply(this.animator.update(this.motion, dt));

    // Wide screens have the menu on the left and the doll on the right; upright phones have it underneath.
    const { camera } = this.world.stage;
    const wide = camera.aspect > 1.1;
    const shift = wide ? 1.55 : 0;
    const sway = Math.sin(this.time * 0.25) * 0.25;
    camera.position.set(SPOT.x - shift + sway, 1.75, SPOT.z + 3.6);
    camera.lookAt(SPOT.x - shift - 0.1, wide ? 1.08 : 2.05, SPOT.z - 1);
    if (camera.fov !== 50) {
      camera.fov = 50;
      camera.updateProjectionMatrix();
    }
  }
}
