import type { PlayerInput } from '../../../shared/sim/types.ts';

/** Physical keys (so WASD stays in place on every keyboard layout) and what they do. */
const KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  tackle: ['KeyE'],
};
const GAME_KEYS = new Set([...Object.values(KEYS).flat(), 'KeyQ', 'Tab']);

/** Keyboard and mouse. The mouse is captured while playing, and dragging works where that is not allowed. */
export class Input {
  /** Radians of camera turn per pixel of mouse movement. */
  sensitivity = 0.0023;
  invertY = false;
  onLook: (yaw: number, pitch: number) => void = () => {};
  onPause: () => void = () => {};
  onBallCam: () => void = () => {};

  private readonly down = new Set<string>();
  private playing = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.down.clear());
    window.addEventListener('mousedown', (e) => {
      if (!this.playing || e.target !== canvas) return;
      if (!this.locked) this.capture();
      this.down.add(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    window.addEventListener('mousemove', (e) => {
      if (!this.playing || !(this.locked || e.buttons)) return;
      // Some browsers report one huge jump when the mouse is captured.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.onLook(-e.movementX * this.sensitivity, (this.invertY ? 1 : -1) * e.movementY * this.sensitivity);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Browsers release the mouse when Escape is pressed, without telling the page about the key.
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked && this.playing) this.onPause();
    });
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  /** Start or stop listening for the game. Menus get normal keyboard behaviour back. */
  setPlaying(on: boolean) {
    this.playing = on;
    this.down.clear();
    if (on) this.capture();
    else if (this.locked) document.exitPointerLock();
  }

  /** Read the controls. Directions are turned from "as seen by the camera" into world space. */
  sample(yaw: number, pitch: number): PlayerInput {
    const held = (codes: string[]) => codes.some((c) => this.down.has(c));
    const ahead = Number(held(KEYS.forward)) - Number(held(KEYS.back));
    const right = Number(held(KEYS.right)) - Number(held(KEYS.left));
    const length = Math.hypot(ahead, right) || 1;
    return {
      moveX: (Math.sin(yaw) * ahead - Math.cos(yaw) * right) / length,
      moveZ: (Math.cos(yaw) * ahead + Math.sin(yaw) * right) / length,
      yaw,
      pitch,
      sprint: held(KEYS.sprint),
      jump: held(KEYS.jump),
      tackle: held(KEYS.tackle),
      shoot: this.down.has('Mouse0'),
      pass: this.down.has('Mouse2'),
    };
  }

  private capture() {
    // Rejected in some embedded pages; dragging with a button held still turns the camera there.
    Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  private key(e: KeyboardEvent, pressed: boolean) {
    if (!this.playing) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault(); // no page scrolling, no focus jumping
    if (pressed && !e.repeat) {
      if (e.code === 'Escape') this.onPause();
      if (e.code === 'KeyQ') this.onBallCam();
    }
    if (pressed) this.down.add(e.code);
    else this.down.delete(e.code);
  }
}
