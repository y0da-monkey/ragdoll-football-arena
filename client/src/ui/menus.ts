import type { Difficulty } from '../../../shared/ai/skills.ts';
import type { PlayerStats, Team } from '../../../shared/sim/types.ts';
import { DOLL_NAMES } from '../../../shared/dolls.ts';
import { TEAMS } from '../render/palette.ts';
import type { Quality } from '../render/stage.ts';
import { MAX_NAME } from '../../../shared/net/messages.ts';
import { change, guestName, settings, type Settings } from '../settings.ts';
import { buttonIcon, h, stitched } from './dom.ts';

/** What the menus can ask the game to do. */
export interface MenuActions {
  /** Find other people to play with. */
  play(): void;
  playAgainstAI(): void;
  createRoom(): void;
  joinRoom(): void;
  back(): void;
  open(screen: HTMLElement, onBack?: () => void): void;
  changeDoll(step: number): void;
}

export const patch = (label: string, onclick: () => void, kind = '', extra: Record<string, unknown> = {}) =>
  h('button', { class: `patch ${kind}`, type: 'button', onclick, ...extra }, label);

/** A titled panel with a back button, used by every secondary screen. */
export function sheet(title: string, back: () => void, ...content: (Node | string | null)[]) {
  return h(
    'div',
    { class: 'veil' },
    h(
      'section',
      { class: 'sheet', role: 'dialog', 'aria-label': title },
      h('header', {}, h('h2', {}, title), patch('Back', back, 'small quiet')),
      ...content,
    ),
  );
}

/** A row of options where exactly one is chosen. */
export function choice<T extends string | number>(label: string, options: [T, string][], current: T, pick: (value: T) => void) {
  const row = h('div', { class: 'choice', role: 'radiogroup', 'aria-label': label });
  for (const [value, text] of options) {
    const option = h('button', { type: 'button', role: 'radio', 'aria-checked': String(value === current) }, text);
    option.onclick = () => {
      for (const other of row.children) other.setAttribute('aria-checked', String(other === option));
      pick(value);
    };
    row.append(option);
  }
  return h('div', { class: 'field' }, h('span', {}, label), row);
}

const slider = (label: string, key: 'sensitivity' | 'volume', min: number, max: number) =>
  h(
    'label',
    { class: 'field' },
    h('span', {}, label),
    h('input', {
      type: 'range', min, max, step: 0.05, value: settings[key],
      oninput: (e: Event) => change({ [key]: Number((e.target as HTMLInputElement).value) } as Partial<Settings>),
    }),
  );

const toggle = (label: string, key: 'invertY' | 'shake' | 'muted' | 'counted') =>
  h(
    'label',
    { class: 'field toggle' },
    h('span', {}, label),
    h('input', { type: 'checkbox', checked: settings[key], onchange: (e: Event) => change({ [key]: (e.target as HTMLInputElement).checked }) }),
  );

export function homeScreen(actions: MenuActions, status: HTMLElement) {
  const doll = h('output', { class: 'doll-name' }, DOLL_NAMES[settings.look]);
  const turn = (step: number) => {
    actions.changeDoll(step);
    doll.textContent = DOLL_NAMES[settings.look];
  };
  return h(
    'main',
    { class: 'home' },
    h('h1', { class: 'logo', 'aria-label': 'Ragdoll Football Arena' }, stitched('Ragdoll', '#ff5136'), stitched('Football Arena', '#2f62ff')),
    h(
      'nav',
      { class: 'tape' },
      patch('Play', actions.play, 'big sunny', { 'data-first': '' }),
      patch('Play against AI', () => actions.open(aiScreen(actions)), ''),
      patch('Create private room', actions.createRoom, ''),
      patch('Join room', actions.joinRoom, ''),
      h(
        'div',
        { class: 'row' },
        patch('Settings', () => actions.open(settingsScreen(actions)), 'small quiet'),
        patch('Controls', () => actions.open(controlsScreen(actions)), 'small quiet'),
        patch('Credits', () => actions.open(creditsScreen(actions)), 'small quiet'),
      ),
      status,
    ),
    h(
      'div',
      { class: 'dressing-room' },
      h('button', { class: 'patch small', type: 'button', 'aria-label': 'Previous doll', onclick: () => turn(-1) }, '‹'),
      doll,
      h('button', { class: 'patch small', type: 'button', 'aria-label': 'Next doll', onclick: () => turn(1) }, '›'),
    ),
  );
}

function aiScreen(actions: MenuActions) {
  return sheet(
    'Play against AI',
    actions.back,
    choice<Difficulty>('Difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], settings.difficulty, (difficulty) => change({ difficulty })),
    choice('Match length', [[2, '2 min'], [3, '3 min'], [5, '5 min']], settings.minutes, (minutes) => change({ minutes })),
    choice<Team>('Your team', [[0, TEAMS[0].name], [1, TEAMS[1].name]], settings.team, (team) => change({ team })),
    h('p', { class: 'note' }, 'You play with two AI teammates against three AI opponents. Works without an internet connection.'),
    h('footer', {}, patch('Start match', actions.playAgainstAI, 'sunny', { 'data-first': '' })),
  );
}

export function settingsScreen(actions: Pick<MenuActions, 'back'>) {
  return sheet(
    'Settings',
    actions.back,
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Your name'),
      h('input', { type: 'text', maxLength: MAX_NAME, value: settings.name, placeholder: guestName, autocomplete: 'off', oninput: (e: Event) => change({ name: (e.target as HTMLInputElement).value.trim() }) }),
    ),
    slider('Mouse speed', 'sensitivity', 0.2, 3),
    toggle('Invert up and down', 'invertY'),
    slider('Volume', 'volume', 0, 1),
    toggle('Mute', 'muted'),
    choice<Quality | 'auto'>(
      'Graphics',
      [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']],
      settings.quality,
      (quality) => change({ quality }),
    ),
    toggle('Camera shake', 'shake'),
    toggle('Count me in the statistics', 'counted'),
    h('p', { class: 'note' }, 'They only add up visits and matches. Nobody can tell who you are.'),
  );
}

const KEYS: [string, string][] = [
  ['W A S D', 'Run'],
  ['Shift', 'Sprint: faster, but the ball gets away from you and a hard bump will floor you'],
  ['Mouse', 'Look and aim. Look up to lift the ball'],
  ['Left mouse', 'Kick. Hold for a harder shot'],
  ['Right mouse', 'Pass to the teammate you are looking at. Without the ball, call for it'],
  ['E', 'Dive tackle. Miss and you stay down longer'],
  ['Space', 'Jump. Kick in the air for headers and volleys'],
  ['Q', 'Camera follows the ball, on or off'],
  ['Esc', 'Pause'],
];
const TOUCHES: [string, string][] = [
  ['Left thumb', 'Run. Push the stick all the way to sprint'],
  ['Right thumb', 'Drag to look around'],
  ['Shoot', 'Tap to kick, hold for a harder shot'],
  ['Pass', 'Pass to the teammate you are facing'],
  ['Tackle, Jump', 'As they say'],
];

export function controlsScreen(actions: Pick<MenuActions, 'back'>) {
  const list = (rows: [string, string][]) => h('dl', { class: 'keys' }, ...rows.flatMap(([key, what]) => [h('dt', {}, key), h('dd', {}, what)]));
  return sheet('Controls', actions.back, list(KEYS), h('h3', {}, 'On a phone or tablet'), list(TOUCHES));
}

function creditsScreen(actions: MenuActions) {
  const link = (text: string, href: string) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  return sheet(
    'Credits',
    actions.back,
    h('p', {}, 'Game concept and direction by Noel. Built together with Claude, an AI assistant by Anthropic.'),
    h('p', {}, 'Every doll, prop, texture and sound is generated by the game’s own code. Nothing was borrowed from another game.'),
    h('h3', {}, 'Made with'),
    h(
      'ul',
      {},
      h('li', {}, link('Three.js', 'https://threejs.org'), ' for graphics (MIT)'),
      h('li', {}, link('Rapier', 'https://rapier.rs'), ' for physics (Apache 2.0)'),
      h('li', {}, link('Bagel Fat One', 'https://fonts.google.com/specimen/Bagel+Fat+One'), ' and ', link('Barlow', 'https://fonts.google.com/specimen/Barlow+Semi+Condensed'), ' typefaces (SIL Open Font License)'),
    ),
    h('p', {}, link('Full licence texts', './licenses.txt')),
  );
}

export function pauseScreen(actions: MenuActions, online: boolean, resume: () => void, leave: () => void) {
  return h(
    'div',
    { class: 'veil' },
    h(
      'section',
      { class: 'sheet narrow', role: 'dialog', 'aria-label': online ? 'Menu' : 'Paused' },
      h('h2', {}, online ? 'Menu' : 'Paused'),
      online ? h('p', { class: 'note' }, 'The match carries on without you, so be quick.') : null,
      patch('Resume', resume, 'sunny', { 'data-first': '' }),
      patch('Settings', () => actions.open(settingsScreen(actions))),
      patch('Controls', () => actions.open(controlsScreen(actions))),
      patch('Leave match', leave, 'quiet'),
    ),
  );
}

export interface ResultLine {
  name: string;
  team: Team;
  you: boolean;
  stats: PlayerStats;
}

const worth = (s: PlayerStats) => s.goals * 3 + s.assists * 2 + s.tackles * 0.5 + s.shots * 0.1;

/** The end of the match. `note` sits under the buttons (online: who is ready for a rematch). */
export function resultScreen(
  score: [number, number], winner: Team | null, lines: ResultLine[], rematch: () => void, leave: () => void, note?: HTMLElement,
) {
  const best = lines.reduce((a, b) => (worth(b.stats) > worth(a.stats) ? b : a));
  const team = (t: Team) =>
    h(
      'table',
      { class: `team-${t}` },
      h('caption', {}, TEAMS[t].name),
      h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', {}, 'Goals'), h('th', {}, 'Assists'), h('th', {}, 'Tackles'))),
      h(
        'tbody',
        {},
        ...lines
          .filter((l) => l.team === t)
          .map((l) =>
            h(
              'tr',
              { class: l.you ? 'you' : '' },
              h('td', {}, l.name, l === best ? buttonIcon('#ffc928') : null),
              h('td', {}, String(l.stats.goals)),
              h('td', {}, String(l.stats.assists)),
              h('td', {}, String(l.stats.tackles)),
            ),
          ),
      ),
    );
  return h(
    'div',
    { class: 'veil results' },
    h(
      'section',
      { class: 'sheet wide', role: 'dialog', 'aria-label': 'Full time' },
      h('div', { class: 'verdict' }, winner === null ? stitched('Draw', '#7b4bb8') : stitched(`${TEAMS[winner].name} win`, TEAMS[winner].color)),
      h(
        'p',
        { class: 'final-score', 'aria-label': `${TEAMS[0].name} ${score[0]}, ${TEAMS[1].name} ${score[1]}` },
        h('span', { class: 'team-0' }, String(score[0])),
        h('span', { class: 'team-1' }, String(score[1])),
      ),
      h('div', { class: 'tables' }, team(0), team(1)),
      h('p', { class: 'note' }, buttonIcon('#ffc928'), ` Player of the match: ${best.name}`),
      h('footer', {}, patch('Rematch', rematch, 'sunny', { 'data-first': '' }), patch('Return to menu', leave, 'quiet')),
      note ?? null,
    ),
  );
}
