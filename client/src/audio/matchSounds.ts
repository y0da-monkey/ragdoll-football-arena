import type * as THREE from 'three';
import type { GameEvent } from '../../../shared/sim/types.ts';
import type { MatchView } from '../render/MatchView.ts';
import type { Sound } from './Sound.ts';

/** Play whatever a match event should sound like, quieter and to the side when it happens far away. */
export function playMatchSound(e: GameEvent, sound: Sound, view: MatchView, camera: THREE.PerspectiveCamera, team: number | null) {
  const place = (x: number, z: number): [number, number] => {
    const dx = x - camera.position.x;
    const dz = z - camera.position.z;
    const distance = Math.hypot(dx, dz) || 1;
    const right = camera.matrixWorld.elements;
    return [1 / (1 + (distance / 15) ** 2), ((dx * right[0] + dz * right[2]) / distance) * 0.8];
  };
  const of = (id: number) => place(view.players[id].player.pos.x, view.players[id].player.pos.z);
  const voice = (id: number) => 0.8 + ((id * 5) % 6) * 0.09;

  switch (e.type) {
    case 'kick':
      return sound.kick(e.kind === 'pass' ? 0.25 : e.power, ...place(e.x, e.z));
    case 'touch':
      return sound.touch(e.speed, ...place(e.x, e.z));
    case 'swing':
      return sound.swing(...of(e.player));
    case 'bounce':
      return sound.bounce(e.speed, ...place(e.x, e.z));
    case 'thud':
      return sound.thud(e.speed, ...place(e.x, e.z));
    case 'knockdown':
      return sound.knockdown(voice(e.player), ...place(e.x, e.z));
    case 'bump':
      return sound.bump(voice(e.a), ...of(e.a));
    case 'dive':
      return sound.dive(...of(e.player));
    case 'jump':
      return sound.jump(...of(e.player));
    case 'kickoff':
      return sound.whistle();
    case 'goldengoal':
      return sound.whistle(2);
    case 'goal':
      return sound.goal(team === null || e.team === team);
    case 'fulltime':
      return sound.fulltime(team === null ? null : e.winner === null ? null : e.winner === team);
  }
}
