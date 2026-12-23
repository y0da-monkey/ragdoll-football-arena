import { Bots } from '../../../shared/ai/Bots.ts';
import type { Difficulty } from '../../../shared/ai/skills.ts';
import { Match } from '../../../shared/sim/Match.ts';
import type { GameEvent, PlayerInput, Team } from '../../../shared/sim/types.ts';
import { LOOKS } from '../render/looks.ts';

export interface PlayerInfo {
  name: string;
  look: number;
  bot: boolean;
}

/** A running match, wherever its rules are being decided. The game screen does not care which kind it is. */
export interface Session {
  readonly match: Match;
  /** Which player is ours, or null when only watching. */
  readonly localId: number | null;
  readonly players: PlayerInfo[];
  /** Round trip to the server in milliseconds, or null for offline matches. */
  readonly ping: number | null;
  readonly connected: boolean;
  /** Move the match on by one tick and report what happened. */
  tick(input: PlayerInput): GameEvent[];
  dispose(): void;
}

/** A match that runs entirely in this browser. No network involved. */
export class OfflineSession implements Session {
  readonly match: Match;
  readonly localId: number | null;
  readonly players: PlayerInfo[];
  readonly ping = null;
  readonly connected = true;
  private readonly bots: Bots;
  private readonly botIds: number[];

  /** Leave out `you` for a match between bots only, which is what plays behind the main menu. */
  constructor(options: { difficulty: Difficulty; minutes: number; you?: { name: string; look: number; team: Team } }) {
    const { difficulty, minutes, you } = options;
    this.match = new Match({ duration: minutes * 60 });
    this.bots = new Bots(this.match, difficulty, Date.now());
    this.localId = you ? you.team * 3 : null;
    this.botIds = [0, 1, 2, 3, 4, 5].filter((id) => id !== this.localId);

    const spareLooks = LOOKS.map((_, i) => i).filter((i) => i !== you?.look);
    this.players = this.match.players.map((p) => {
      if (you && p.id === this.localId) return { name: you.name, look: you.look, bot: false };
      const look = spareLooks.shift()!;
      return { name: LOOKS[look].name, look, bot: true };
    });
  }

  tick(input: PlayerInput) {
    if (this.localId !== null) this.match.players[this.localId].input = input;
    this.bots.update(this.botIds);
    this.match.step();
    return this.match.events;
  }

  dispose() {
    this.match.dispose();
  }
}
