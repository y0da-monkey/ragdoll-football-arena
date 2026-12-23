import { ArenaView } from '../render/arena.ts';
import { Crowd } from '../render/crowd.ts';
import { buildProps, SewingMachine } from '../render/props.ts';
import { Stage, type Quality } from '../render/stage.ts';

/** The scenery. Built once and reused by the menu and every match. */
export class World {
  readonly stage: Stage;
  readonly arena = new ArenaView();
  readonly crowd = new Crowd();
  readonly machine = new SewingMachine();

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.stage = new Stage(canvas, quality);
    this.stage.scene.add(this.arena.group, this.crowd.group, buildProps(), this.machine.group);
  }

  update(dt: number) {
    this.arena.update(dt, this.stage.camera.position);
    this.crowd.update(dt);
  }
}
