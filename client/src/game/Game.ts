import { DT } from '../../../shared/tuning.ts';
import { clamp } from '../../../shared/sim/math.ts';
import { idleInput, type GameEvent } from '../../../shared/sim/types.ts';
import { playMatchSound } from '../audio/matchSounds.ts';
import type { Sound } from '../audio/Sound.ts';
import type { Input } from '../input/Input.ts';
import { isTouchDevice } from '../input/Touch.ts';
import { ChaseCamera } from '../render/ChaseCamera.ts';
import { discard } from '../render/geometry.ts';
import { MatchView } from '../render/MatchView.ts';
import { settings } from '../settings.ts';
import { clockText, Hud } from '../ui/Hud.ts';
import type { Session } from './Session.ts';
import type { World } from './World.ts';

/** Longest stretch of time to catch up on in one frame. After a longer hitch the match just skips ahead. */
const MAX_CATCH_UP = 0.25;

/** Puts a session on screen: runs its ticks, moves the camera, and feeds the HUD and the speakers. */
export class Game {
  readonly view: MatchView;
  readonly camera: ChaseCamera;
  readonly hud: Hud | null;
  paused = false;
  onFullTime: () => void = () => {};
  private behind = 0;
  private phase = '';

  constructor(
    readonly session: Session,
    private readonly world: World,
    private readonly input: Input,
    private readonly sound: Sound,
  ) {
    const { match, players, localId } = session;
    this.view = new MatchView(match, players.map((p) => p.look), localId);
    this.camera = new ChaseCamera(world.stage.camera);
    this.hud = localId === null ? null : new Hud(session);
    world.stage.scene.add(this.view.group);
    session.onPlayersChanged = () => {
      session.players.forEach((p, id) => {
        this.view.players[id].wear(p.look);
        this.hud?.rename(id, p.name);
      });
    };
    // Thumbs are busy enough without steering a camera, so phones start with it following the ball.
    if (isTouchDevice) this.toggleBallCam();
  }

  toggleBallCam() {
    this.camera.track = this.camera.track ? null : this.view.ball.pos;
  }

  /** Move everything on by `dt` seconds of real time and get the next frame ready. */
  advance(dt: number) {
    const { session, view, camera, world } = this;
    const me = view.me;
    if (!this.paused) {
      this.behind = Math.min(MAX_CATCH_UP, this.behind + dt * session.pace);
      for (; this.behind >= DT; this.behind -= DT) {
        const input = me ? this.input.sample(camera.yaw, camera.pitch) : idleInput();
        if (me) input.yaw = camera.aimFrom(me.player.pos);
        const events = session.tick(input);
        view.afterTick(events);
        for (const e of events) this.react(e);
        this.noticePhase();
      }
    }
    const shown = this.paused ? 0 : dt;
    view.update(this.behind / DT, shown, world.stage.camera.position, me ? camera.aimFrom(me.player.pos) : 0);
    if (me) {
      camera.shakeScale = settings.shake ? 1 : 0;
      camera.update(shown, me.motion.pos, Math.hypot(me.player.vel.x, me.player.vel.z));
    }
    const { score, clock, ball } = session.match;
    world.machine.setScore(score[0], score[1], clockText(clock));
    // The crowd gets louder as the ball nears a goal, and louder still when somebody shoots.
    this.sound.setMood(clamp((Math.abs(ball.pos.x) - 7) / 11 + (ball.state === 'shot' ? 0.4 : 0), 0, 1));
    this.hud?.update(view, world.stage.camera, session.connected);
  }

  dispose() {
    discard(this.view.group);
    this.hud?.root.remove();
    this.session.dispose();
  }

  private react(e: GameEvent) {
    const { session, view, camera, world } = this;
    const me = session.localId;
    if (me === null) {
      // Behind the menu the match plays on silently.
      if (e.type === 'goal') this.celebrate(e.team);
      return;
    }
    playMatchSound(e, this.sound, view, world.stage.camera, session.match.players[me].team);
    this.hud?.react(e);

    if (e.type === 'goal') {
      this.celebrate(e.team);
      camera.shake(0.55);
    }
    if (e.type === 'knockdown') camera.shake(e.player === me ? 0.75 : e.by === me ? 0.45 : 0.12);
    if (e.type === 'kick' && e.player === me) camera.shake(e.power * 0.28);
    if (e.type === 'bump' && (e.a === me || e.b === me)) camera.shake(0.2);
    // A hard shot into the end wall is a near miss.
    if (e.type === 'bounce' && e.speed > 16 && Math.abs(e.x) > 17) world.crowd.cheer(0.35);
    if (e.type === 'fulltime') this.onFullTime();
  }

  private celebrate(team: number) {
    this.world.arena.hitNet(team === 0 ? 1 : 0, 1.2);
    this.world.crowd.cheer(1);
  }

  private noticePhase() {
    const { phase, phaseTime } = this.session.match;
    if (phase === 'kickoff') {
      const second = Math.floor(phaseTime);
      if (this.phase !== `kickoff${second}`) this.sound.countdown(false);
      if (!this.phase.startsWith('kickoff')) this.faceUpfield();
      this.phase = `kickoff${second}`;
    } else {
      this.phase = phase;
    }
  }

  private faceUpfield() {
    const me = this.view.me;
    if (!me) return;
    me.motion.pos.copy(me.player.pos);
    this.camera.snap(me.motion.pos, me.player.yaw);
  }
}
