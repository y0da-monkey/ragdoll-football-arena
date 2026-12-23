import type { PlayerInput } from '../../../shared/sim/types.ts';
import { settings } from '../settings.ts';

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

/** Radians of camera turn per pixel of mouse movement, at normal sensitivity. */
const TURN_RATE = 0.0023;

/** Keyboard and mouse. The mouse is captured while playing, and dragging works where that is not allowed. */
export class Input {
  /** Filled in by the on-screen controls on phones. `y` is forwards. */
  readonly touch = { x: 0, y: 0, sprint: false, held: new Set<'shoot' | 'pass' | 'tackle' | 'jump'>() };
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
      this.turn(e.movementX, e.movementY);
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

  /** Turn the camera by a mouse or finger movement in pixels. */
  turn(dx: number, dy: number) {
    const rate = TURN_RATE * settings.sensitivity;
    this.onLook(-dx * rate, (settings.invertY ? 1 : -1) * dy * rate);
  }

  /** Start or stop listening for the game. Menus get normal keyboard behaviour back. */
  setPlaying(on: boolean) {
    this.playing = on;
    this.down.clear();
    this.touch.held.clear();
    if (on) this.capture();
    else if (this.locked) document.exitPointerLock();
  }

  /** Read the controls. Directions are turned from "as seen by the camera" into world space. */
  sample(yaw: number, pitch: number): PlayerInput {
    const held = (codes: string[]) => codes.some((c) => this.down.has(c));
    const { touch } = this;
    const ahead = Number(held(KEYS.forward)) - Number(held(KEYS.back)) + touch.y;
    const right = Number(held(KEYS.right)) - Number(held(KEYS.left)) + touch.x;
    const length = Math.max(1, Math.hypot(ahead, right));
    return {
      moveX: (Math.sin(yaw) * ahead - Math.cos(yaw) * right) / length,
      moveZ: (Math.cos(yaw) * ahead + Math.sin(yaw) * right) / length,
      yaw,
      pitch,
      sprint: held(KEYS.sprint) || touch.sprint,
      jump: held(KEYS.jump) || touch.held.has('jump'),
      tackle: held(KEYS.tackle) || touch.held.has('tackle'),
      shoot: this.down.has('Mouse0') || touch.held.has('shoot'),
      pass: this.down.has('Mouse2') || touch.held.has('pass'),
    };
  }

  private capture() {
    // Missing on phones and rejected in some embedded pages; dragging still turns the camera there.
    Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {});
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
