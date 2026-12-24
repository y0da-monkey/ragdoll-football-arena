import * as THREE from 'three';
import { KICK, RAGDOLL } from '../../../shared/tuning.ts';
import { wrapAngle, type Quat } from '../../../shared/sim/math.ts';
import type { Match } from '../../../shared/sim/Match.ts';
import type { Player } from '../../../shared/sim/Player.ts';
import { BONES } from '../../../shared/sim/skeleton.ts';
import type { GameEvent } from '../../../shared/sim/types.ts';
import { BallView } from './BallView.ts';
import { Doll, Pose } from './Doll.ts';
import { DollAnimator, type Motion } from './dollAnimator.ts';
import { Effects } from './Effects.ts';
import { discard } from './geometry.ts';
import { PlayerMarker } from './markers.ts';
import { COLORS } from './palette.ts';

const LIMP_BLEND = 0.07;

/** One player on screen. Remembers the last two ticks so that motion is smooth at any frame rate. */
class PlayerView {
  doll: Doll;
  readonly animator = new DollAnimator();
  readonly motion: Motion = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    yaw: 0,
    grounded: true,
    diving: false,
    charge: 0,
    dribble: null,
    lookAt: new THREE.Vector3(),
  };
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private fromYaw = 0;
  private toYaw = 0;

  /** What is on screen right now, and the ragdoll's pose at the last two ticks. */
  private readonly shown = new Pose();
  private readonly limpFrom = new Pose();
  private readonly limpTo = new Pose();
  /** The pose we are blending away from after switching between animation and ragdoll. */
  private readonly before = new Pose();
  private wasLimp = false;
  private sinceSwitch = 9;
  private dustTimer = 0;

  constructor(readonly player: Player, private look: number) {
    this.doll = new Doll(look, player.team, (player.id % 3) + 1);
    this.remember();
    this.remember();
  }

  /** Swap the doll, for when somebody else takes over this seat. */
  wear(look: number) {
    if (look === this.look) return;
    this.look = look;
    const parent = this.doll.root.parent;
    discard(this.doll.root);
    this.doll = new Doll(look, this.player.team, (this.player.id % 3) + 1);
    parent?.add(this.doll.root);
  }

  remember() {
    this.from.copy(this.to);
    this.to.copy(this.player.pos).add(this.player.drawOffset as THREE.Vector3);
    if (this.from.distanceTo(this.to) > 2.5) this.from.copy(this.to); // placed for a kick-off, not running
    this.fromYaw = this.toYaw;
    this.toYaw = this.player.yaw;

    const limbs = this.player.limbTurns();
    const limp = limbs !== null;
    if (limp) {
      this.limpFrom.copy(this.limpTo);
      readLimbs(limbs, this.to, this.limpTo);
      if (!this.wasLimp) this.limpFrom.copy(this.limpTo);
    }
    if (limp !== this.wasLimp) {
      this.before.copy(this.shown);
      // Keep the old pose attached to the player, who may already be moving again.
      this.before.pelvis.sub(this.player.pos);
      this.sinceSwitch = 0;
      this.wasLimp = limp;
    }
  }

  /** `stride` is the ball's rhythm while this player is dribbling it, otherwise null. */
  update(alpha: number, dt: number, lookAt: THREE.Vector3, stride: number | null, effects: Effects) {
    const p = this.player;
    const m = this.motion;
    m.pos.lerpVectors(this.from, this.to, alpha);
    m.vel.copy(p.vel);
    m.yaw = this.fromYaw + wrapAngle(this.toYaw - this.fromYaw) * alpha;
    m.grounded = p.grounded;
    m.diving = p.state === 'diving';
    m.charge = p.charge / KICK.chargeTime;
    m.dribble = stride;
    m.lookAt.lerp(lookAt, Math.min(1, dt * 10));

    this.sinceSwitch += dt;
    if (p.limp && !this.wasLimp) {
      // An online dive just ended and the server has not said yet how the doll landed: hold the pose.
      this.shown.pelvis.x += p.vel.x * dt;
      this.shown.pelvis.z += p.vel.z * dt;
    } else if (this.wasLimp) {
      this.shown.copy(this.limpFrom).blend(this.limpTo, alpha);
      if (this.sinceSwitch < LIMP_BLEND) this.blendFromBefore(this.sinceSwitch / LIMP_BLEND, m.pos);
    } else {
      this.shown.copy(this.animator.update(m, dt));
      const t = this.sinceSwitch / (RAGDOLL.recoverTime * 1.1);
      if (t < 1) {
        this.blendFromBefore(t * t * (3 - 2 * t), m.pos);
        this.shown.pelvis.y += Math.sin(t * Math.PI) * 0.16; // a little hop back onto the feet
      }
      this.kickUpDust(dt, effects);
    }
    this.doll.apply(this.shown);
  }

  private blendFromBefore(amount: number, pos: THREE.Vector3) {
    const target = blendTarget.copy(this.shown);
    this.shown.copy(this.before);
    this.shown.pelvis.add(pos);
    this.shown.blend(target, amount);
  }

  private kickUpDust(dt: number, effects: Effects) {
    const speed = Math.hypot(this.player.vel.x, this.player.vel.z);
    this.dustTimer -= dt * speed;
    if (this.dustTimer > 0 || !this.player.grounded || speed < 7.5) return;
    this.dustTimer = 1.5;
    effects.dust(this.motion.pos.x, this.motion.pos.z, 2, 0.9);
  }
}

const blendTarget = new Pose();
const world = BONES.map(() => new THREE.Quaternion());
const inverse = new THREE.Quaternion();

/** Physics knows how each limb is turned in the world; the model wants turns relative to the parent limb. */
function readLimbs(limbs: Quat[], pelvis: THREE.Vector3, pose: Pose) {
  pose.pelvis.copy(pelvis);
  BONES.forEach((bone, i) => {
    world[i].copy(limbs[i] as THREE.Quaternion);
    pose.turns[i].copy(world[i]);
    if (bone.parent >= 0) pose.turns[i].premultiply(inverse.copy(world[bone.parent]).invert());
  });
}

/** Draws a match: takes the numbers from the simulation and moves the models. */
export class MatchView {
  readonly group = new THREE.Group();
  readonly players: PlayerView[];
  readonly ball: BallView;
  readonly effects = new Effects();
  private readonly marker = new PlayerMarker();
  private readonly camera = new THREE.Vector3();

  /** `looks` says which doll each player wears. `localId` is null when nobody at this screen is playing. */
  constructor(private readonly match: Match, looks: number[], private readonly localId: number | null) {
    this.players = match.players.map((p) => new PlayerView(p, looks[p.id]));
    this.ball = new BallView(match.ball);
    this.marker.group.visible = localId !== null;
    this.group.add(...this.players.map((p) => p.doll.root), this.ball.group, this.marker.group, this.effects.group);
  }

  get me() {
    return this.localId === null ? null : this.players[this.localId];
  }

  /** Call after every simulation tick, with what happened in it. */
  afterTick(events: GameEvent[]) {
    for (const p of this.players) p.remember();
    this.ball.remember();
    for (const e of events) this.react(e);
  }

  /** Call once per drawn frame. `alpha` is how far we are between the last two ticks. */
  update(alpha: number, dt: number, camera: THREE.Vector3, aim: number) {
    this.camera.copy(camera);
    const { owner, stride, lastKick } = this.match.ball;
    const kicker = lastKick?.player;
    this.ball.update(alpha, camera, kicker === undefined ? null : this.match.players[kicker].team);
    for (const p of this.players) p.update(alpha, dt, this.ball.pos, p.player.id === owner ? stride : null, this.effects);
    if (this.me) this.marker.update(this.me.motion.pos, this.ball.pos, aim, this.me.player.charge, dt);
    this.effects.update(dt);
  }

  private react(e: GameEvent) {
    const { effects } = this;
    switch (e.type) {
      case 'land':
        this.players[e.player].animator.land(e.speed);
        if (e.speed > 4) effects.dust(this.players[e.player].player.pos.x, this.players[e.player].player.pos.z, 6);
        break;
      case 'swing':
        this.players[e.player].animator.kick();
        break;
      case 'kick':
        if (e.kind !== 'poke') this.players[e.player].animator.kick();
        effects.dust(e.x, e.z, 3 + Math.round(e.power * 5), 1.5 + e.power * 2);
        if (e.kind === 'shot' && e.power > 0.45) effects.ring(e, 0.7 + e.power * 0.9, COLORS.tape, this.camera);
        break;
      case 'bounce':
        if (e.speed > 7 && e.y < 0.6) effects.dust(e.x, e.z, 4, 1.6);
        else if (e.speed > 14) effects.stuffing(e, 4);
        break;
      case 'bump': {
        const [a, b] = [this.players[e.a], this.players[e.b]];
        a.animator.bump(-e.nx * e.speed, -e.nz * e.speed, a.player.yaw);
        b.animator.bump(e.nx * e.speed, e.nz * e.speed, b.player.yaw);
        const { x, y, z } = a.player.pos;
        effects.stuffing({ x: x + e.nx * 0.4, y: y + 0.2, z: z + e.nz * 0.4 }, 3);
        break;
      }
      case 'knockdown':
        effects.stuffing({ x: e.x, y: e.y + 0.4, z: e.z }, e.cause === 'tackle' ? 20 : 14, new THREE.Vector3(0, 1.5, 0));
        effects.ring({ x: e.x, y: e.y + 0.3, z: e.z }, 1.7, '#ffffff', this.camera);
        break;
      case 'thud':
        effects.dust(e.x, e.z, Math.min(6, Math.round(e.speed)));
        break;
      case 'goal':
        effects.confetti(this.match.ball.pos, e.team);
        for (const p of this.players) p.animator.mood = p.player.team === e.team ? 'cheer' : 'sulk';
        break;
      case 'kickoff':
        for (const p of this.players) p.animator.mood = 'play';
        break;
      case 'fulltime':
        for (const p of this.players) p.animator.mood = e.winner === null ? 'play' : p.player.team === e.winner ? 'cheer' : 'sulk';
        break;
    }
  }
}
