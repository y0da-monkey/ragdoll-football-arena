import * as THREE from 'three';
import { lerp, wrapAngle } from '../../../shared/sim/math.ts';
import type { Match } from '../../../shared/sim/Match.ts';
import type { Player } from '../../../shared/sim/Player.ts';
import { KICK } from '../../../shared/tuning.ts';
import { BallView } from './BallView.ts';
import { Doll } from './Doll.ts';
import { DollAnimator, type Motion } from './dollAnimator.ts';
import { PlayerMarker } from './markers.ts';

/** One player on screen. Remembers the last two ticks so that motion is smooth at any frame rate. */
class PlayerView {
  readonly doll: Doll;
  readonly animator = new DollAnimator();
  readonly motion: Motion = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    yaw: 0,
    grounded: true,
    charge: 0,
    lookAt: new THREE.Vector3(),
  };
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private fromYaw = 0;
  private toYaw = 0;

  constructor(readonly player: Player, look: number) {
    this.doll = new Doll(look, player.team, (player.id % 3) + 1);
    this.remember();
    this.remember();
  }

  remember() {
    this.from.copy(this.to);
    this.to.copy(this.player.pos);
    this.fromYaw = this.toYaw;
    this.toYaw = this.player.yaw;
  }

  update(alpha: number, dt: number, lookAt: THREE.Vector3) {
    const m = this.motion;
    m.pos.lerpVectors(this.from, this.to, alpha);
    m.vel.copy(this.player.vel);
    m.yaw = this.fromYaw + wrapAngle(this.toYaw - this.fromYaw) * alpha;
    m.grounded = this.player.grounded;
    m.charge = this.player.charge / KICK.chargeTime;
    m.lookAt.lerp(lookAt, lerp(0.2, 1, Math.min(1, dt * 10)));
    this.doll.apply(this.animator.update(m, dt));
  }
}

/** Draws a match: takes the numbers from the simulation and moves the models. */
export class MatchView {
  readonly group = new THREE.Group();
  readonly players: PlayerView[];
  readonly ball: BallView;
  private readonly marker = new PlayerMarker();

  constructor(private readonly match: Match, private readonly localId: number) {
    this.players = match.players.map((p) => new PlayerView(p, p.id));
    this.ball = new BallView(match.ball);
    this.group.add(...this.players.map((p) => p.doll.root), this.ball.group, this.marker.group);
  }

  get me() {
    return this.players[this.localId];
  }

  /** Call after every simulation tick. */
  afterTick() {
    for (const p of this.players) p.remember();
    this.ball.remember();
    for (const e of this.match.events) {
      if (e.type === 'land') this.players[e.player].animator.land(e.speed);
      if (e.type === 'kick' || e.type === 'swing') this.players[e.player].animator.kick();
    }
  }

  /** Call once per drawn frame. `alpha` is how far we are between the last two ticks. */
  update(alpha: number, dt: number, camera: THREE.Vector3, aim: number) {
    const kicker = this.match.ball.lastKick?.player;
    this.ball.update(alpha, camera, kicker === undefined ? null : this.match.players[kicker].team);
    for (const p of this.players) p.update(alpha, dt, this.ball.pos);
    this.marker.update(this.me.motion.pos, this.ball.pos, aim, this.me.player.charge, dt);
  }
}
