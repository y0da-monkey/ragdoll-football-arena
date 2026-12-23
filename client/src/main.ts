import { DT } from '../../shared/tuning.ts';
import { Bots } from '../../shared/ai/Bots.ts';
import { Match } from '../../shared/sim/Match.ts';
import { loadPhysics } from '../../shared/sim/physics.ts';
import { Input } from './input/Input.ts';
import { ArenaView } from './render/arena.ts';
import { ChaseCamera } from './render/ChaseCamera.ts';
import { Crowd } from './render/crowd.ts';
import { MatchView } from './render/MatchView.ts';
import { buildProps, SewingMachine } from './render/props.ts';
import { Stage } from './render/stage.ts';

const fonts = ['400 40px "Bagel Fat One"', '700 40px "Barlow Semi Condensed"'];
await Promise.all([loadPhysics(), ...fonts.map((f) => document.fonts.load(f))]);

const canvas = document.querySelector('canvas')!;
const stage = new Stage(canvas, 'high');
const arena = new ArenaView();
const crowd = new Crowd();
const machine = new SewingMachine();
stage.scene.add(arena.group, crowd.group, buildProps(), machine.group);

const match = new Match();
const bots = new Bots(match);
const view = new MatchView(match, 0);
stage.scene.add(view.group);
const me = match.players[0];
const camera = new ChaseCamera(stage.camera);
camera.snap(view.me.motion.pos.copy(me.pos), me.yaw);

const input = new Input(canvas);
input.onLook = (yaw, pitch) => camera.look(yaw, pitch);
canvas.addEventListener('click', () => input.setPlaying(true), { once: true });

let behind = 0;
/** Move the game on by `dt` seconds of real time. */
function advance(dt: number) {
  for (behind += dt; behind >= DT; behind -= DT) {
    me.input = { ...input.sample(camera.yaw, camera.pitch), yaw: camera.aimFrom(me.pos) };
    bots.update([1, 2, 3, 4, 5]);
    match.step();
    view.afterTick();
    for (const e of match.events) {
      if (e.type !== 'goal') continue;
      arena.hitNet(e.team === 0 ? 1 : 0, 1.2);
      crowd.cheer(1);
    }
  }
  const seconds = Math.ceil(match.clock);
  machine.setScore(match.score[0], match.score[1], `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
  view.update(behind / DT, dt, stage.camera.position, camera.aimFrom(me.pos));
  camera.update(dt, view.me.motion.pos, Math.hypot(me.vel.x, me.vel.z));
  arena.update(dt, stage.camera.position);
  crowd.update(dt);
}

// Browser tests switch `manual` on and call `advance` themselves, to look at exact moments.
const debug = { stage, arena, match, view, camera, input, advance, manual: false };
Object.assign(window, { debug });

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (debug.manual) return;
  advance(dt);
  stage.render();
}
requestAnimationFrame(frame);
