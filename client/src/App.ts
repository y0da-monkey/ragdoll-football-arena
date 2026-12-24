import type { Difficulty } from '../../shared/ai/skills.ts';
import type { RoomView } from '../../shared/net/messages.ts';
import { change, onSettingsChange, settings } from './settings.ts';
import { countFinish, countStart, countVisit } from './analytics.ts';
import { Sound } from './audio/Sound.ts';
import { Game } from './game/Game.ts';
import { MenuStage } from './game/MenuStage.ts';
import { OfflineSession, type Session } from './game/Session.ts';
import { World } from './game/World.ts';
import { Input } from './input/Input.ts';
import { isTouchDevice, TouchControls } from './input/Touch.ts';
import { LOOKS } from './render/looks.ts';
import type { Quality } from './render/stage.ts';
import { StutterWatch } from './render/StutterWatch.ts';
import { describeServer, hasServer, NetClient, type NetProblem } from './net/NetClient.ts';
import { OnlineSession } from './net/OnlineSession.ts';
import { h } from './ui/dom.ts';
import { homeScreen, pauseScreen, resultScreen, type MenuActions } from './ui/menus.ts';
import { joinScreen, LobbyScreen, nameScreen, problemScreen, QueueScreen, waitScreen } from './ui/onlineMenus.ts';
import { Screens } from './ui/Screens.ts';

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
  private readonly net = new NetClient();
  private lobby: LobbyScreen | QueueScreen | null = null;
  /** Looking for a public match. If that does not work out, the player gets one against AI instead of an error. */
  private searching = false;
  /** Under the online results: who is up for another match. */
  private readonly rematchNote = h('p', { class: 'note centred' });
  private inMenu = true;
  private quality: Quality = 'medium';
  private readonly stutter = new StutterWatch();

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
    this.net.onRoom = (room) => this.onRoom(room);
    this.net.onProblem = (problem) => this.onProblem(problem);

    countVisit();
    this.showMenu();
    this.arrive();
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
    this.showHome();
  }

  /** The main menu, with an optional dialog on top. */
  private showHome(dialog?: HTMLElement, onBack?: () => void) {
    const status = h('p', { class: 'status' }, isTouchDevice ? 'Best played with your phone sideways.' : '');
    void describeServer().then((text) => text && (status.textContent = text));
    this.lobby = null;
    this.screens.closeAll();
    this.screens.open(homeScreen(this.actions, status));
    if (dialog) this.screens.open(dialog, onBack);
  }

  startOffline() {
    const { difficulty, minutes, look, team } = settings;
    const name = settings.name || 'You';
    this.startMatch(new OfflineSession({ difficulty, minutes, you: { name, look, team } }));
  }

  /** Show a match that somebody at this screen takes part in. */
  startMatch(session: Session) {
    this.searching = false;
    this.switchTo(session);
    this.inMenu = false;
    this.menuStage.hide();
    this.screens.closeAll();
    this.ui.append(this.game.hud!.root);
    if (isTouchDevice) this.ui.append(this.touch.root);
    this.input.setPlaying(true);
    const online = session instanceof OnlineSession;
    countStart(online);
    this.game.onFullTime = () => {
      countFinish(online);
      setTimeout(() => this.showResults(), 2600);
    };
  }

  private readonly actions: MenuActions = {
    play: () => this.findPlayers(),
    playAgainstAI: () => this.startOffline(),
    createRoom: () => this.withName(() => this.goOnline('Opening a room', () => this.net.send({ t: 'create' }))),
    joinRoom: () => this.askForCode(),
    back: () => this.screens.back(),
    open: (screen, onBack) => this.screens.open(screen, onBack),
    changeDoll: (step) => {
      change({ look: (settings.look + step + LOOKS.length) % LOOKS.length });
      this.menuStage.dress();
    },
  };

  // ---- Online --------------------------------------------------------------------------------

  /** Opened through an invite link, or reloaded in the middle of a match? Then skip the menu. */
  private arrive() {
    const code = new URLSearchParams(location.search).get('room')?.slice(0, 4).toUpperCase();
    if (code) {
      history.replaceState(null, '', location.pathname); // so that a reload does not ask again
      this.askForCode(code);
    } else if (this.net.hasSeat) {
      this.showHome(waitScreen('Taking your seat again', 'One moment…', this.hangUp), this.hangUp);
      this.net.open((resumed) => resumed || this.hangUp());
    }
  }

  private askForCode(code?: string) {
    const join = (typed: string) => this.withName(() => this.goOnline('Joining the room', () => this.net.send({ t: 'join', code: typed }), typed));
    this.showHome(joinScreen(this.actions.back, join, code));
  }

  /** Friends want to know who is who, so ask for a name first if there is none yet. */
  private withName(then: () => void) {
    if (settings.name) then();
    else this.showHome(nameScreen(this.actions.back, then));
  }

  private goOnline(title: string, then: () => void, code = '', instead?: () => void) {
    this.showHome(waitScreen(title, 'Connecting to the server. The first time can take up to a minute.', this.hangUp, instead), this.hangUp);
    this.net.open(then, code);
  }

  /** The big Play button: queue for a public match. */
  private findPlayers() {
    if (!hasServer) return this.startOffline();
    this.searching = true;
    this.goOnline('Finding players', () => this.net.send({ t: 'quick' }), '', () => {
      this.net.close();
      this.startOffline();
    });
  }

  private readonly hangUp = () => {
    this.searching = false;
    this.net.close();
    if (this.inMenu) this.showHome();
    else this.showMenu();
  };

  private onRoom(room: RoomView) {
    const current = this.game.session;
    if (room.state === 'lobby') {
      if (this.lobby) return this.lobby.update(room);
      if (!this.inMenu) this.showMenu();
      const lobby = room.isPublic ? new QueueScreen(this.hangUp, () => this.net.send({ t: 'start' }), room) : this.privateLobby(room);
      this.showHome(lobby.node, this.hangUp);
      this.lobby = lobby;
      return;
    }
    if (current instanceof OnlineSession && current.round === room.round) current.update(room);
    else this.startMatch(new OnlineSession(this.net, room));

    const people = room.seats.filter((s) => s && !s.bot && s.connected);
    const keen = people.filter((s) => s!.ready).length;
    this.rematchNote.textContent = room.isPublic ? 'The next match starts in a few seconds.' : `${keen} of ${people.length} want a rematch.`;
  }

  private privateLobby(room: RoomView) {
    const actions = {
      leave: this.hangUp,
      team: (team: 0 | 1) => this.net.send({ t: 'team', team }),
      ready: (ready: boolean) => this.net.send({ t: 'ready', ready }),
      options: (minutes: number, difficulty: Difficulty) => this.net.send({ t: 'options', minutes, difficulty }),
      start: () => this.net.send({ t: 'start' }),
    };
    return new LobbyScreen(actions, room);
  }

  private onProblem(problem: NetProblem) {
    this.net.close();
    if (this.searching && problem !== 'version') {
      this.startOffline();
      const why = problem === 'busy' ? 'Every online match is full' : 'The online server did not answer';
      this.game.hud!.report(`${why}, so this one is against AI`, 9000);
      return;
    }
    if (!this.inMenu) this.showMenu();
    this.showHome(problemScreen(problem, this.actions.back, () => this.startOffline()));
  }

  private switchTo(session: Session) {
    this.game?.dispose();
    this.touch.root.remove();
    this.game = new Game(session, this.world, this.input, this.sound);
    this.world.stage.prepare();
  }

  private pause() {
    if (this.inMenu || this.screens.isOpen || this.game.session.match.phase === 'ended') return;
    const online = this.game.session instanceof OnlineSession;
    this.game.paused = !online;
    this.input.setPlaying(false);
    const resume = () => {
      this.screens.closeAll();
      this.game.paused = false;
      this.input.setPlaying(true);
    };
    this.screens.open(pauseScreen(this.actions, online, resume, online ? this.hangUp : () => this.showMenu()), resume);
  }

  private showResults() {
    const { match, players, localId } = this.game.session;
    if (this.inMenu || match.phase !== 'ended') return;
    this.input.setPlaying(false);
    const lines = players.map((p, id) => ({ name: p.name, team: match.players[id].team, you: id === localId, stats: match.stats[id] }));
    const online = this.game.session instanceof OnlineSession;
    const rematch = online ? () => this.net.send({ t: 'ready', ready: true }) : () => this.startOffline();
    const leave = online ? this.hangUp : () => this.showMenu();
    this.screens.open(resultScreen(match.score, match.winner, lines, rematch, leave, online ? this.rematchNote : undefined), leave);
  }

  // ---- Keeping it smooth ---------------------------------------------------------------------

  private applyQuality(quality: Quality) {
    if (quality === this.quality) return;
    this.quality = quality;
    this.world.stage.setQuality(quality);
    this.world.stage.prepare();
  }

  /**
   * On "auto", make the picture simpler when it stutters. Never fancier again: every change holds the game up
   * for a moment, and the stutter would only come back.
   */
  private watchSpeed(dt: number) {
    if (settings.quality !== 'auto' || document.hidden || dt > 0.5) return;
    if (this.stutter.notice(dt) && this.quality !== 'low') this.applyQuality(this.quality === 'high' ? 'medium' : 'low');
  }
}
