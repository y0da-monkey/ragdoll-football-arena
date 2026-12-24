import type { Difficulty } from '../ai/skills.ts';
import type { GameEvent, PlayerStats, Team } from '../sim/types.ts';

/**
 * Everything that is not a position goes over the same connection as small JSON messages.
 * Raise this number whenever messages, inputs or snapshots change shape, so that an old tab gets
 * told to reload instead of misbehaving.
 */
export const PROTOCOL = 3;

export const MAX_NAME = 14;

export type ClientMessage =
  /** `uncounted` is for people who switched the statistics off. */
  | { t: 'hello'; v: number; name: string; look: number; token?: string; uncounted?: boolean }
  | { t: 'create' }
  | { t: 'join'; code: string }
  | { t: 'quick' }
  | { t: 'team'; team: Team }
  | { t: 'ready'; ready: boolean }
  | { t: 'options'; minutes: number; difficulty: Difficulty }
  | { t: 'start' }
  | { t: 'leave' }
  | { t: 'ping'; id: number };

export type ErrorCode = 'version' | 'notfound' | 'full' | 'busy' | 'closing';

export type ServerMessage =
  /** `token` lets this browser take its seat back after losing the connection. `room` says whether it just did. */
  | { t: 'welcome'; token: string; room: boolean }
  | { t: 'room'; room: RoomView }
  | { t: 'events'; events: GameEvent[] }
  | { t: 'stats'; stats: PlayerStats[] }
  | { t: 'error'; code: ErrorCode }
  | { t: 'pong'; id: number };

export interface Seat {
  name: string;
  look: number;
  bot: boolean;
  ready: boolean;
  connected: boolean;
}

/** What a player gets to know about the room they are in. */
export interface RoomView {
  code: string;
  isPublic: boolean;
  /** `lobby` is the waiting room of a private match, or the queue for a public one. `results` is the pause between matches. */
  state: 'lobby' | 'match' | 'results';
  /** Seconds until a public match starts, while people are still queueing for it. */
  startsIn: number;
  /** Counts matches, so clients notice when a new one starts. */
  round: number;
  minutes: number;
  difficulty: Difficulty;
  /** Seats 0-2 are the home team, 3-5 the away team. An empty seat becomes an AI player at kick-off. */
  seats: (Seat | null)[];
  you: number;
  host: number;
}
