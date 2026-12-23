import { change, onSettingsChange, settings } from './settings.ts';
import { Sound } from './audio/Sound.ts';
import { Game } from './game/Game.ts';
import { MenuStage } from './game/MenuStage.ts';
import { OfflineSession, type Session } from './game/Session.ts';
import { World } from './game/World.ts';
import { Input } from './input/Input.ts';
import { isTouchDevice, TouchControls } from './input/Touch.ts';
import { LOOKS } from './render/looks.ts';
import type { Quality } from './render/stage.ts';
import { h } from './ui/dom.ts';
import { homeScreen, pauseScreen, resultScreen, type MenuActions } from './ui/menus.ts';
import { Screens } from './ui/Screens.ts';

const LEVELS: Quality[] = ['low', 'medium', 'high'];

/** Ties the pieces together: which match is running, which screen is showing, and the frame loop. */
export class App {
  /** Browser tests switch this on and call `advance` themselves, to look at exact moments. */
  manual = false;
  game!: Game;
  readonly world: World;
  readonly input: Input;
  readonly screens: Screens;
  readonly sound = new Sound();
  private readonly ui: HTMLElement;
  private readonly menuStage: MenuStage;
  private readonly touch: TouchControls;
  private inMenu = true;
  private quality: Quality = 'medium';
  private slowness = 0;
  private frames = 0;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.ui = ui;
    if (settings.quality !== 'auto') this.quality = settings.quality;
    this.world = new World(canvas, this.quality);
    this.input = new Input(canvas);
    this.screens = new Screens(ui, this.sound);
    this.menuStage = new MenuStage(this.world);
    this.touch = new TouchControls(this.input);
    this.input.onLook = (yaw, pitch) => this.game.camera.look(yaw, pitch);
    this.input.onPause = () => this.pause();
    this.input.onBallCam = () => this.game.toggleBallCam();
    onSettingsChange(() => this.applyQuality(settings.quality === 'auto' ? this.quality : settings.quality));
    document.addEventListener('visibilitychange', () => document.hidden && this.pause());

    this.showMenu();
    let last = performance.now();
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      const dt = Math.max(0, (now - last) / 1000);
      last = now;
      if (this.manual) return;
      this.advance(Math.min(dt, 0.25));
      this.world.stage.render();
      this.watchSpeed(dt);
    };
    requestAnimationFrame(frame);
  }

  advance(dt: number) {
    this.game.advance(dt);
    if (this.inMenu) this.menuStage.update(dt);
    this.world.update(dt);
  }

  showMenu() {
    this.switchTo(new OfflineSession({ difficulty: 'normal', minutes: 60 }));
    this.inMenu = true;
    this.menuStage.show();
    this.screens.closeAll();
    this.screens.open(homeScreen(this.actions, h('p', { class: 'status' }, isTouchDevice ? 'Best played with your phone sideways.' : '')));
  }

  startOffline() {
    const { difficulty, minutes, look, team } = settings;
    const name = settings.name || 'You';
    this.startMatch(new OfflineSession({ difficulty, minutes, you: { name, look, team } }));
  }

  /** Show a match that somebody at this screen takes part in. */
  startMatch(session: Session) {
    this.switchTo(session);
    this.inMenu = false;
    this.menuStage.hide();
    this.screens.closeAll();
    this.ui.append(this.game.hud!.root);
    if (isTouchDevice) this.ui.append(this.touch.root);
    this.input.setPlaying(true);
    this.game.onFullTime = () => setTimeout(() => this.showResults(), 2600);
  }

  private readonly actions: MenuActions = {
    play: () => this.startOffline(),
    playOnline: () => {},
    createRoom: () => {},
    joinRoom: () => {},
    back: () => this.screens.back(),
    open: (screen, onBack) => this.screens.open(screen, onBack),
    changeDoll: (step) => {
      change({ look: (settings.look + step + LOOKS.length) % LOOKS.length });
      this.menuStage.dress();
    },
  };

  private switchTo(session: Session) {
    this.game?.dispose();
    this.touch.root.remove();
    this.game = new Game(session, this.world, this.input, this.sound);
  }

  private pause() {
    if (this.inMenu || this.screens.isOpen || this.game.session.match.phase === 'ended') return;
    const online = this.game.session.ping !== null;
    this.game.paused = !online;
    this.input.setPlaying(false);
    const resume = () => {
      this.screens.closeAll();
      this.game.paused = false;
      this.input.setPlaying(true);
    };
    this.screens.open(pauseScreen(this.actions, online, resume, () => this.showMenu()), resume);
  }

  private showResults() {
    const { match, players, localId } = this.game.session;
    if (this.inMenu || match.phase !== 'ended') return;
    this.input.setPlaying(false);
    const lines = players.map((p, id) => ({ name: p.name, team: match.players[id].team, you: id === localId, stats: match.stats[id] }));
    this.screens.open(resultScreen(match.score, match.winner, lines, () => this.startOffline(), () => this.showMenu()), () => this.showMenu());
  }

  // ---- Keeping it smooth ---------------------------------------------------------------------

  private applyQuality(quality: Quality) {
    if (quality === this.quality) return;
    this.quality = quality;
    this.world.stage.setQuality(quality);
  }

  /** On "auto", trade looks for speed when frames take too long, and the other way round when there is time to spare. */
  private watchSpeed(dt: number) {
    if (settings.quality !== 'auto' || document.hidden || dt > 0.5) return;
    this.slowness += (dt * 1000 - this.slowness) * 0.03;
    if (++this.frames < 150) return;
    const level = LEVELS.indexOf(this.quality);
    if (this.slowness > 25 && level > 0) this.applyQuality(LEVELS[level - 1]);
    else if (this.slowness < 17.5 && level < 2 && !isTouchDevice) this.applyQuality(LEVELS[level + 1]);
    this.frames = 0;
  }
}
