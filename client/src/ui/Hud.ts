import * as THREE from 'three';
import { KICK, MATCH, TACKLE } from '../../../shared/tuning.ts';
import { canKick } from '../../../shared/sim/kicking.ts';
import type { GameEvent } from '../../../shared/sim/types.ts';
import type { Session } from '../game/Session.ts';
import { isTouchDevice } from '../input/Touch.ts';
import type { MatchView } from '../render/MatchView.ts';
import { COLORS, TEAMS } from '../render/palette.ts';
import { h, stitched } from './dom.ts';

const HINTS: [string, string, (i: Session['match']['players'][number]['input']) => boolean][] = [
  ['W A S D', 'Run', (i) => Math.hypot(i.moveX, i.moveZ) > 0],
  ['Shift', 'Sprint', (i) => i.sprint],
  ['Left mouse', 'Hold to shoot', (i) => i.shoot],
  ['Right mouse', 'Pass', (i) => i.pass],
  ['E', 'Tackle', (i) => i.tackle],
  ['Space', 'Jump', (i) => i.jump],
];
let hintsDone = false; // only needed until someone has tried everything once

export const clockText = (seconds: number) => {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Even writing the same text again makes the browser lay it out and paint it again, 60 times a second. */
const write = (node: HTMLElement, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

/** Everything drawn on top of the match: score, clock, crosshair, name tags and announcements. */
export class Hud {
  readonly root: HTMLElement;
  private readonly scores: HTMLElement[];
  private readonly clock = h('b', {});
  private readonly tape = h('i', {});
  private readonly shout = h('div', { class: 'shout', role: 'status' });
  private readonly feed = h('div', { class: 'feed' });
  private readonly aim = h('div', { class: 'aim' });
  private readonly tackle = h('div', { class: 'tackle' }, h('kbd', {}, 'E'), 'Tackle');
  private readonly arrow = h('div', { class: 'ball-arrow' });
  private readonly net = h('div', { class: 'net' });
  private readonly tags: HTMLElement[];
  private readonly hints: HTMLElement[];
  private readonly point = new THREE.Vector3();
  private lastCount = 0;
  private firstKickoff = true;

  constructor(private readonly session: Session) {
    this.scores = [0, 1].map(() => h('span', { class: 'score' }, '0'));
    this.tags = session.players.map((p, id) =>
      h('div', { class: `tag team-${id < 3 ? 0 : 1}`, hidden: id === session.localId }, p.name),
    );
    this.hints = hintsDone || isTouchDevice ? [] : HINTS.map(([key, what]) => h('li', {}, h('kbd', {}, key), what));
    this.root = h(
      'div',
      { class: 'hud' },
      ...this.tags,
      h(
        'div',
        { class: 'scoreboard' },
        h('div', { class: 'team-0' }, h('span', {}, TEAMS[0].name), this.scores[0]),
        this.clock,
        h('div', { class: 'team-1' }, this.scores[1], h('span', {}, TEAMS[1].name)),
        h('div', { class: 'timer' }, this.tape),
      ),
      this.shout,
      this.feed,
      this.aim,
      this.arrow,
      this.net,
      h('ul', { class: 'hints' }, ...this.hints),
      isTouchDevice ? null : this.tackle,
    );
  }

  /** Rename players, for when people join or leave an online match. */
  rename(id: number, name: string) {
    this.tags[id].textContent = name;
  }

  update(view: MatchView, camera: THREE.PerspectiveCamera, connected: boolean) {
    const { match, localId, ping } = this.session;
    this.scores.forEach((s, i) => write(s, String(match.score[i])));
    write(this.clock, clockText(match.clock));
    this.clock.classList.toggle('urgent', match.phase === 'playing' && match.clock <= 10);
    const total = match.goldenGoal ? MATCH.goldenGoal : match.duration;
    this.tape.style.transform = `translateX(${(match.clock / total - 1) * 100}%)`;
    this.root.classList.toggle('golden', match.goldenGoal);

    if (match.phase === 'kickoff') this.countDown(Math.ceil(MATCH.kickoffCountdown - match.phaseTime));
    write(this.net, ping === null ? '' : connected ? `${Math.round(ping)} ms` : 'Reconnecting…');
    this.net.classList.toggle('bad', !connected || (ping ?? 0) > 180);

    if (localId !== null) {
      const me = match.players[localId];
      this.aim.style.setProperty('--charge', String(me.charge / KICK.chargeTime));
      this.aim.classList.toggle('ready', canKick(me, match.ball));
      this.aim.hidden = !me.standing;
      this.tackle.style.setProperty('--wait', String(me.tackleCooldown / TACKLE.cooldown));
      this.tackle.classList.toggle('waiting', me.tackleCooldown > 0);
      if (match.phase === 'playing') this.tickOffHints(me.input);
    }
    this.placeTags(view, camera);
    this.pointToBall(view, camera);
  }

  react(e: GameEvent) {
    const { localId, players, match } = this.session;
    const name = (id: number | null) => (id === null ? 'Someone' : id === localId ? 'You' : players[id].name);
    if (e.type === 'kickoff') this.say('Go!', COLORS.tape, '', 700);
    if (e.type === 'goldengoal') this.say('Golden goal', COLORS.tape, 'Next goal wins', 2600);
    if (e.type === 'goal') {
      const by = e.scorer === null ? '' : e.own ? `Own goal by ${name(e.scorer)}` : name(e.scorer) + (e.assist === null ? '' : `, set up by ${name(e.assist)}`);
      this.say(e.own ? 'Own goal!' : 'Goal!', TEAMS[e.team].color, by, 3200);
    }
    if (e.type === 'knockdown' && match.phase === 'playing') {
      const who = name(e.player);
      const by = name(e.by);
      const whom = e.player === localId ? 'you' : who;
      if (e.cause === 'tackle') this.report(`${by} flattened ${whom}`);
      else if (e.cause === 'ball' && e.by !== null) this.report(`${by} hit ${whom} with the ball`);
      else if (e.cause === 'collision' && e.by !== null) this.report(`${by} bowled ${whom} over`);
      else if (e.cause === 'ball') this.report(`${who} got hit by a rebound`);
      else if (e.cause === 'slip') this.report(`${who} slipped`);
      else if (e.cause === 'splat') this.report(`${who} met the wall`);
    }
  }

  private countDown(count: number) {
    if (count === this.lastCount || count < 1) return;
    this.lastCount = count;
    const { localId } = this.session;
    const goal = localId === null ? '' : `Shoot at the ${localId < 3 ? 'blue' : 'red'} goal`;
    this.say(String(count), '#7b4bb8', this.firstKickoff ? goal : '', 1000);
    if (count === 1) {
      this.firstKickoff = false;
      this.lastCount = 0;
    }
  }

  /** Big lettering in the middle of the screen. */
  private say(text: string, color: string, detail: string, duration: number) {
    const node = h('div', { style: `--time:${duration}ms` }, stitched(text, color), detail ? h('p', {}, detail) : null);
    this.shout.replaceChildren(node);
    setTimeout(() => node.remove(), duration);
  }

  /** A line of small print on the right. */
  report(text: string, duration = 4200) {
    const line = h('p', {}, text);
    this.feed.prepend(line);
    while (this.feed.children.length > 4) this.feed.lastChild!.remove();
    setTimeout(() => line.remove(), duration);
  }

  private tickOffHints(input: Session['match']['players'][number]['input']) {
    if (hintsDone || !this.hints.length) return;
    HINTS.forEach(([, , used], i) => used(input) && this.hints[i].classList.add('done'));
    hintsDone = this.hints.every((n) => n.classList.contains('done'));
  }

  private placeTags(view: MatchView, camera: THREE.PerspectiveCamera) {
    view.players.forEach((p, id) => {
      if (id === this.session.localId) return;
      const { x, y, z } = p.motion.pos;
      this.point.set(x, y + (p.player.limp ? 0.7 : 1.25), z).project(camera);
      const visible = this.point.z < 1 && Math.abs(this.point.x) < 1.1;
      const node = this.tags[id];
      node.classList.toggle('on-ball', this.session.match.ball.owner === id);
      node.style.visibility = visible ? 'visible' : 'hidden';
      if (visible) node.style.transform = `translate(${(this.point.x + 1) * 50}vw, ${(1 - this.point.y) * 50}vh) translate(-50%, -100%)`;
    });
  }

  /** An arrow on the edge of the screen while the ball is out of view. */
  private pointToBall(view: MatchView, camera: THREE.PerspectiveCamera) {
    const p = this.point.copy(view.ball.pos).applyMatrix4(camera.matrixWorldInverse);
    const behind = p.z > 0;
    const { x, y } = this.point.copy(view.ball.pos).project(camera);
    const outside = behind || Math.abs(x) > 0.96 || Math.abs(y) > 0.96;
    this.arrow.hidden = !outside || this.session.localId === null;
    if (!outside) return;
    const angle = Math.atan2(behind ? -Math.abs(y) - 0.4 : y, behind ? -x : x);
    this.arrow.style.transform = `translate(${50 + Math.cos(angle) * 43}vw, ${50 - Math.sin(angle) * 40}vh) translate(-50%, -50%) rotate(${-angle}rad)`;
  }
}
