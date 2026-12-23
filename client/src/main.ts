import * as THREE from 'three';
import { ArenaView } from './render/arena.ts';
import { Crowd } from './render/crowd.ts';
import { buildProps, SewingMachine } from './render/props.ts';
import { Stage } from './render/stage.ts';

// Milestone 1: the arena on its own, with the camera drifting around it.
await Promise.all(['400 40px "Bagel Fat One"', '700 40px "Barlow Semi Condensed"'].map((f) => document.fonts.load(f)));

const stage = new Stage(document.querySelector('canvas')!, 'high');
const arena = new ArenaView();
const crowd = new Crowd();
stage.scene.add(arena.group, crowd.group, buildProps(), new SewingMachine().group);

Object.assign(window, { debug: { stage, arena } });
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const a = now * 0.00008;
  stage.camera.position.set(Math.sin(a) * 26, 11, Math.cos(a) * 22);
  const view = new URLSearchParams(location.search).get("view")?.split(",").map(Number);
  if (view) stage.camera.position.set(view[0], view[1], view[2]);
  stage.camera.lookAt(view ? new THREE.Vector3(view[3], view[4], view[5]) : new THREE.Vector3(0, 1, 0));
  arena.update(dt, stage.camera.position);
  crowd.update(dt);
  stage.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
