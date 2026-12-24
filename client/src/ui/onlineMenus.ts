import { SKILLS, type Difficulty } from '../../../shared/ai/skills.ts';
import { MAX_NAME, type RoomView } from '../../../shared/net/messages.ts';
import type { NetProblem } from '../net/NetClient.ts';
import { TEAMS } from '../render/palette.ts';
import { change, guestName, settings } from '../settings.ts';
import { buttonIcon, h } from './dom.ts';
import { choice, patch, sheet } from './menus.ts';

/** Ask what to call the player, with a name filled in so that nobody has to think of one. */
export function nameScreen(back: () => void, next: () => void) {
  const field = h('input', { type: 'text', maxLength: MAX_NAME, value: settings.name || guestName, 'aria-label': 'Your name', autocomplete: 'off' });
  const go = () => {
    change({ name: field.value.trim() });
    next();
  };
  field.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  return sheet(
    'What should we call you?',
    back,
    field,
    h('p', { class: 'note' }, 'Other players will see this name.'),
    h('footer', {}, patch('Continue', go, 'sunny', { 'data-first': '' })),
  );
}

/** Type in a room code. `code` is filled in already when the player followed an invite link. */
export function joinScreen(back: () => void, join: (code: string) => void, code = '') {
  const field = h('input', { type: 'text', maxLength: 4, value: code, class: 'code', 'aria-label': 'Room code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, 'data-first': code ? undefined : '' });
  const button = patch('Join room', () => join(field.value.trim().toUpperCase()), 'sunny', { disabled: code.length !== 4, 'data-first': code ? '' : undefined });
  field.addEventListener('input', () => (button.disabled = field.value.trim().length !== 4));
  field.addEventListener('keydown', (e) => e.key === 'Enter' && !button.disabled && button.click());
  return sheet('Join room', back, field, h('p', { class: 'note' }, 'Ask your friend for the four letters shown in their room.'), h('footer', {}, button));
}

/** `instead` offers a match against AI to people who would rather not wait. */
export function waitScreen(title: string, text: string, cancel: () => void, instead?: () => void) {
  return sheet(title, cancel, h('p', {}, text), instead ? h('footer', {}, patch('Play against AI instead', instead)) : null);
}

const PROBLEMS: Record<NetProblem, [title: string, text: string]> = {
  unavailable: ['Online play is not set up', 'This copy of the game has no online server yet. You can still play against AI.'],
  unreachable: ['No connection', 'The online server did not answer. Check your internet connection and try again, or play against AI in the meantime.'],
  lost: ['Seat given away', 'You were disconnected for too long and lost your seat in that match.'],
  busy: ['Every pitch is taken', 'There are more people playing than the server can handle. Try again in a minute, or play against AI.'],
  full: ['Room is full', 'All six seats in that room are taken.'],
  notfound: ['Room not found', 'There is no room with that code. Check the letters, or ask your friend for a new one.'],
  version: ['New version available', 'The game has been updated since you opened this page. Reload to get the new version.'],
  closing: ['Server restarting', 'The server is restarting. Try again in a moment.'],
};

export function problemScreen(problem: NetProblem, back: () => void, playOffline: () => void) {
  const [title, text] = PROBLEMS[problem];
  const action = problem === 'version' ? patch('Reload', () => location.reload(), 'sunny', { 'data-first': '' }) : patch('Play against AI', playOffline, 'sunny', { 'data-first': '' });
  return sheet(title, back, h('p', {}, text), h('footer', {}, action));
}

/** The queue for a public match: who is there already, and how long it takes until it starts. */
export class QueueScreen {
  readonly node: HTMLElement;
  private readonly seats = h('ol', { class: 'queue' });
  private readonly count = h('p', { class: 'queue-count', role: 'status' });
  private readonly note = h('p', { class: 'note centred' });
  private readonly start: HTMLElement;
  private startsAt = 0;

  constructor(leave: () => void, start: () => void, room: RoomView) {
    this.start = patch('Start now', start, 'sunny', { 'data-first': '' });
    this.node = sheet('Finding players', leave, this.count, this.seats, this.note, h('footer', {}, this.start));
    this.update(room);
    const clock = setInterval(() => (this.node.isConnected ? this.tick() : clearInterval(clock)), 250);
  }

  update(room: RoomView) {
    this.startsAt = performance.now() + room.startsIn * 1000;
    const people = room.seats.filter(Boolean).length;
    this.count.textContent = people === 1 ? 'You are the first one here' : `${people} of 6 players`;
    this.seats.replaceChildren(
      ...room.seats.map((seat, id) =>
        h('li', { class: seat ? '' : 'empty' }, buttonIcon(seat ? TEAMS[id < 3 ? 0 : 1].color : '#d9c6ea'), h('span', {}, seat ? (id === room.you ? 'You' : seat.name) : 'Waiting')),
      ),
    );
    this.start.hidden = people > 1; // nobody gets to cut the wait short for the others
    this.tick();
  }

  private tick() {
    const seconds = Math.max(0, Math.ceil((this.startsAt - performance.now()) / 1000));
    this.note.textContent = `Starts in ${seconds} s. AI plays the empty places until somebody takes them.`;
  }
}

export interface LobbyActions {
  leave(): void;
  team(team: 0 | 1): void;
  ready(ready: boolean): void;
  options(minutes: number, difficulty: Difficulty): void;
  start(): void;
}

/** The waiting room of a private match. */
export class LobbyScreen {
  readonly node: HTMLElement;
  private readonly teams = h('div', { class: 'teams' });
  private readonly bar = h('footer', {});
  private readonly hostOnly = h('div', { class: 'host-only' });
  private readonly hint = h('p', { class: 'note' });
  private optionsShown = '';

  constructor(private readonly actions: LobbyActions, room: RoomView) {
    const copy = patch('Copy invite link', () => void this.invite(room.code, copy), 'small');
    this.node = sheet(
      'Private room',
      actions.leave,
      h('div', { class: 'code-row' }, h('output', { class: 'code', 'aria-label': 'Room code' }, room.code), copy),
      this.teams,
      this.hostOnly,
      this.hint,
      this.bar,
    );
    this.node.classList.add('lobby');
    this.update(room);
  }

  update(room: RoomView) {
    const { actions } = this;
    const hosting = room.you === room.host;
    this.teams.replaceChildren(
      ...([0, 1] as const).map((t) => {
        const mine = Math.floor(room.you / 3) === t;
        const full = room.seats.slice(t * 3, t * 3 + 3).every(Boolean);
        return h(
          'div',
          { class: `team-${t}` },
          h('h3', {}, TEAMS[t].name),
          h(
            'ol',
            {},
            ...[0, 1, 2].map((i) => {
              const id = t * 3 + i;
              const seat = room.seats[id];
              if (!seat) return h('li', { class: 'empty' }, 'AI player');
              const state = !seat.connected ? 'reconnecting' : id === room.host ? 'host' : seat.ready ? 'ready' : 'not ready';
              return h('li', { class: seat.ready || id === room.host ? 'ready' : '' }, buttonIcon(TEAMS[t].color), h('b', {}, seat.name + (id === room.you ? ' (you)' : '')), h('span', {}, state));
            }),
          ),
          mine ? null : patch('Switch to this team', () => actions.team(t), 'small quiet', { disabled: full }),
        );
      }),
    );

    const others = room.seats.filter((s, id) => s && s.connected && id !== room.host);
    const waiting = others.filter((s) => !s!.ready).length;
    const ready = room.seats[room.you]?.ready ?? false;
    if (hosting) {
      this.setBar(waiting ? 'start-wait' : 'start', () => patch('Start match', actions.start, 'sunny', { disabled: waiting > 0, 'data-first': '' }));
      this.hint.textContent = waiting ? `Waiting for ${waiting} player${waiting > 1 ? 's' : ''} to get ready.` : 'Empty seats are played by AI.';
    } else {
      this.setBar(`ready-${ready}`, () => patch(ready ? 'Not ready after all' : 'I am ready', () => actions.ready(!ready), ready ? 'quiet' : 'sunny', { 'data-first': '' }));
      this.hint.textContent = ready ? 'The host can start the match.' : 'Empty seats are played by AI.';
    }

    const shown = `${hosting}|${room.minutes}|${room.difficulty}`;
    if (shown === this.optionsShown) return;
    this.optionsShown = shown;
    this.hostOnly.replaceChildren(
      ...(hosting
        ? [
            choice('Match length', [[2, '2 min'], [3, '3 min'], [5, '5 min']], room.minutes, (minutes) => actions.options(minutes, room.difficulty)),
            choice<Difficulty>('AI players', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], room.difficulty, (difficulty) => actions.options(room.minutes, difficulty)),
          ]
        : [h('p', { class: 'note' }, `${room.minutes} minutes, with AI players on ${Object.keys(SKILLS).find((d) => d === room.difficulty)}.`)]),
    );
  }

  private barKey = '';

  /** Replace the main button only when it really changes, so that it keeps keyboard focus. */
  private setBar(key: string, make: () => HTMLElement) {
    if (key === this.barKey) return;
    const focused = this.bar.contains(document.activeElement);
    this.barKey = key;
    this.bar.replaceChildren(make());
    if (focused) (this.bar.firstElementChild as HTMLElement).focus();
  }

  private async invite(code: string, button: HTMLElement) {
    const url = `${location.origin}${location.pathname}?room=${code}`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Ragdoll Football Arena', text: `Join my match! Room ${code}`, url });
      else await navigator.clipboard.writeText(url);
      button.textContent = 'Link copied';
    } catch {
      // Copying is not allowed here: show the link so it can be copied by hand.
      button.replaceWith(h('input', { type: 'text', readOnly: true, value: url, 'aria-label': 'Invite link', onfocus: (e: Event) => (e.target as HTMLInputElement).select() }));
      return;
    }
    setTimeout(() => (button.textContent = 'Copy invite link'), 2000);
  }
}
