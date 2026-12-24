import type { Difficulty } from '../../shared/ai/skills.ts';
import type { Quality } from './render/stage.ts';

/** Everything the game remembers between visits. */
export interface Settings {
  /** Empty until chosen: see `guestName`. */
  name: string;
  look: number;
  difficulty: Difficulty;
  minutes: number;
  team: 0 | 1;
  /** 1 is the default mouse speed. */
  sensitivity: number;
  invertY: boolean;
  shake: boolean;
  quality: Quality | 'auto';
  volume: number;
  muted: boolean;
  /** Whether this browser may show up in the statistics, as one more visitor or player. */
  counted: boolean;
}

const KEY = 'ragdoll-football-arena';

const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];
/** What people are called until they choose a name themselves. */
export const guestName = `${pick(['Floppy', 'Wobbly', 'Dizzy', 'Bouncy', 'Fuzzy', 'Saggy', 'Patchy', 'Lumpy'])} ${pick(['Button', 'Thread', 'Stitch', 'Sock', 'Zipper'])}`;

const DEFAULTS: Settings = {
  name: '',
  look: 0,
  difficulty: 'normal',
  minutes: 3,
  team: 0,
  sensitivity: 1,
  invertY: false,
  shake: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  quality: 'auto',
  volume: 0.6,
  muted: false,
  counted: true,
};

export const settings: Settings = { ...DEFAULTS, ...load() };

const listeners = new Set<() => void>();
export const onSettingsChange = (listener: () => void) => listeners.add(listener);

export function change(update: Partial<Settings>) {
  Object.assign(settings, update);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private browsing: the settings simply last for this visit.
  }
  for (const listener of listeners) listener();
}

function load(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}
