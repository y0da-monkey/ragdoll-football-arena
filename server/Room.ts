import { randomUUID } from 'node:crypto';
import { DT, MATCH, TICK_RATE } from '../shared/tuning.ts';
import { Bots } from '../shared/ai/Bots.ts';
import type { Difficulty } from '../shared/ai/skills.ts';
import { DOLL_NAMES } from '../shared/dolls.ts';
import type { RoomView, Seat, ServerMessage } from '../shared/net/messages.ts';
import type { Count } from '../shared/net/statistics.ts';
import { encodeSnapshot, stampSnapshot, takeSnapshot } from '../shared/net/snapshot.ts';
import { Match } from '../shared/sim/Match.ts';
import { idleInput, type GameEvent, type PlayerInput, type Team } from '../shared/sim/types.ts';

/** Ticks between snapshots: 3 means 20 a second. Clients fill the gaps by predicting. */
const SNAPSHOT_EVERY = 3;
/** With no news from a player for this long they stop running, and after longer the AI takes over. */
const COAST_TICKS = TICK_RATE / 4;
const TAKEOVER_TICKS = TICK_RATE * 3;
/** Inputs waiting to be used. More than this means a lag spike just ended, and old ones are skipped. */
const MAX_QUEUE = 12;
const QUEUE_AFTER_SKIP = 4;
/** Clients work these out for themselves from the ball and player movement. */
const LOCAL_EVENTS = new Set<GameEvent['type']>(['touch', 'bounce', 'land', 'jump', 'getup']);

/** Where a member's messages go. Null while they are disconnected. */
export interface Connection {
  send(message: ServerMessage): void;
  /** A message that is already JSON, for sending the same thing to several people. */
  sendText(text: string): void;
  sendBytes(bytes: Uint8Array): void;
}

export interface Member {
  /** Proof that this seat is yours after losing the connection. Starts with the room code, to find the way back. */
  readonly token: string;
  name: string;
  look: number;
  seat: number;
  ready: boolean;
  connection: Connection | null;
  /** When the connection was lost, on the clock passed to `step`. */
  lostAt: number;
  queue: { seq: number; input: PlayerInput }[];
  /** Number of the last input that was used. */
  ack: number;
  silentTicks: number;
  /** Whether this person may show up in the statistics, as one more who played. */
  readonly counted: boolean;
}

export interface RoomTimes {
  reconnectSeconds: number;
  resultSeconds: number;
  queueSeconds: number;
}

/** One group of up to six people: first in a lobby, then playing matches together. */
export class Room {
  readonly members: Member[] = [];
  match: Match | null = null;
  private bots: Bots | null = null;
  private state: RoomView['state'] = 'lobby';
  private round = 0;
  private minutes = MATCH.duration / 60;
  private difficulty: Difficulty = 'normal';
  private host: Member | null = null;
  /** Doll worn in each seat. Decided at kick-off so that no two are the same. */
  private looks: number[] = [];
  private tick = 0;
  /** Things that happened since the last snapshot. */
  private news: GameEvent[] = [];
  private resultsAt = 0;
  /** Seconds a public room has been waiting for people. */
  private queued = 0;
  /** Whether the statistics know about the current match. */
  private isCounted = false;

  constructor(
    readonly code: string,
    readonly isPublic: boolean,
    private readonly times: RoomTimes,
    private readonly count: Count = () => {},
  ) {}

  get isFull() {
    return this.members.length >= 6;
  }

  get isRunning() {
    return this.state !== 'lobby';
  }

  // ---- People coming and going ---------------------------------------------------------------

  join(name: string | null, look: number, connection: Connection, counted = true): Member {
    const teamSize = (team: Team) => this.members.filter((m) => m.seat < 3 === (team === 0)).length;
    const seat = this.freeSeat(teamSize(0) <= teamSize(1) ? 0 : 1)!;
    const taken = this.members.map((m) => m.look);
    const doll = taken.includes(look) ? DOLL_NAMES.findIndex((_, i) => !taken.includes(i)) : look;
    const member: Member = {
      token: `${this.code}.${randomUUID()}`, name: name ?? DOLL_NAMES[doll], look: doll, seat, ready: false, connection,
      lostAt: 0, queue: [], ack: 0, silentTicks: 0, counted,
    };
    this.members.push(member);
    this.host ??= member;
    if (this.isRunning) this.dressUp();
    if (this.state === 'match') this.countPlayer(member);
    this.announce();
    return member;
  }

  leave(member: Member) {
    const at = this.members.indexOf(member);
    if (at < 0) return;
    this.members.splice(at, 1);
    if (this.host === member) this.host = this.members.find((m) => m.connection) ?? this.members[0] ?? null;
    if (this.isRunning) this.dressUp();
    this.announce();
  }

  /** The connection dropped. The seat stays reserved for a while, with the AI minding it. */
  disconnect(member: Member, now: number) {
    member.connection = null;
    member.lostAt = now;
    member.ready = false;
    member.queue = [];
    member.silentTicks = TAKEOVER_TICKS;
    this.announce();
  }

  reconnect(member: Member, connection: Connection) {
    member.connection = connection;
    member.queue = [];
    member.ack = 0; // a reloaded page starts counting again
    this.announce();
  }

  // ---- The lobby -----------------------------------------------------------------------------

  changeTeam(member: Member, team: Team) {
    if (this.state !== 'lobby' || member.seat < 3 === (team === 0)) return;
    const seat = this.freeSeat(team);
    if (seat === undefined) return;
    member.seat = seat;
    this.announce();
  }

  setReady(member: Member, ready: boolean) {
    member.ready = ready;
    this.announce();
    if (this.state === 'results' && this.present.every((m) => m.ready)) this.kickOff();
  }

  setOptions(member: Member, minutes: number, difficulty: Difficulty) {
    if (member !== this.host || this.isRunning) return;
    this.minutes = minutes;
    this.difficulty = difficulty;
    this.announce();
  }

  start(member: Member) {
    if (member !== this.host || this.state !== 'lobby') return;
    if (this.present.every((m) => m === member || m.ready)) this.kickOff();
  }

  // ---- The match -----------------------------------------------------------------------------

  kickOff() {
    this.match?.dispose();
    this.match = new Match({ duration: this.minutes * 60 });
    this.bots = new Bots(this.match, this.difficulty, Math.random() * 1e6);
    this.round++;
    this.state = 'match';
    for (const m of this.members) Object.assign(m, { ready: false, queue: [], ack: 0, silentTicks: 0 });
    this.isCounted = false;
    for (const m of this.present) this.countPlayer(m);
    this.dressUp();
    this.announce();
  }

  receiveInputs(member: Member, firstSeq: number, inputs: PlayerInput[]) {
    inputs.forEach((input, i) => {
      const seq = firstSeq + i;
      // Only ever forwards: repeated or reordered inputs are ignored.
      if (seq > (member.queue.at(-1)?.seq ?? member.ack)) member.queue.push({ seq, input });
    });
    if (member.queue.length > MAX_QUEUE) member.queue.splice(0, member.queue.length - QUEUE_AFTER_SKIP);
  }

  /** One tick of the match, 60 times a second. `now` is in seconds. */
  step(now: number) {
    for (const m of [...this.members]) {
      if (!m.connection && now - m.lostAt > this.times.reconnectSeconds) this.leave(m);
    }
    if (this.isPublic && this.state === 'lobby') {
      this.queued += DT;
      if (this.isFull || this.queued >= this.times.queueSeconds) this.kickOff();
      return;
    }
    const { match, bots } = this;
    if (!match || !bots || !this.present.length) return; // nobody watching: hold the match until someone is back
    this.tick++;

    for (const m of this.members) this.applyInput(m, match);
    const played = new Set(this.members.filter((m) => m.silentTicks < TAKEOVER_TICKS).map((m) => m.seat));
    bots.update([0, 1, 2, 3, 4, 5].filter((seat) => !played.has(seat)));
    match.step();
    this.report(match);

    if (this.state === 'match' && match.phase === 'ended') {
      this.state = 'results';
      this.resultsAt = now;
      if (this.isCounted) this.count('onlineFinished');
      this.broadcast({ t: 'stats', stats: match.stats });
      this.announce();
    }
    const waited = now - this.resultsAt > this.times.resultSeconds;
    if (this.state === 'results' && waited && (this.isPublic || this.members.some((m) => m.ready))) this.kickOff();
  }

  dispose() {
    this.match?.dispose();
    this.match = null;
  }

  private applyInput(m: Member, match: Match) {
    const player = match.players[m.seat];
    const next = m.queue.shift();
    if (next) {
      player.input = next.input;
      m.ack = next.seq;
      m.silentTicks = 0;
    } else if (++m.silentTicks > COAST_TICKS) {
      player.input = { ...idleInput(), yaw: player.input.yaw, pitch: player.input.pitch };
    }
  }

  private report(match: Match) {
    this.news.push(...match.events.filter((e) => !LOCAL_EVENTS.has(e.type)));
    const due = this.tick % SNAPSHOT_EVERY === 0;
    if (this.news.length && (due || match.phase === 'ended')) {
      this.broadcast({ t: 'events', events: this.news });
      this.news = [];
    }
    if (!due) return;
    const bytes = encodeSnapshot(takeSnapshot(match, this.tick));
    for (const m of this.members) {
      if (!m.connection) continue;
      const copy = bytes.slice(); // the socket may still be reading the previous one
      stampSnapshot(copy, m.ack, m.queue.length);
      m.connection.sendBytes(copy);
    }
  }

  // ---- Helpers -------------------------------------------------------------------------------

  /** For the statistics: one more person plays in this match. */
  private countPlayer(member: Member) {
    if (!member.counted) return;
    if (!this.isCounted) this.count('onlineStarted');
    this.isCounted = true;
    this.count('onlineJoins');
  }

  private get present() {
    return this.members.filter((m) => m.connection);
  }

  private freeSeat(team: Team) {
    const order = team === 0 ? [0, 1, 2, 3, 4, 5] : [3, 4, 5, 0, 1, 2];
    return order.find((seat) => !this.members.some((m) => m.seat === seat));
  }

  /** Give every seat a doll: people wear their own, the AI players get what is left. */
  private dressUp() {
    const looks: (number | undefined)[] = [0, 1, 2, 3, 4, 5].map((seat) => this.members.find((m) => m.seat === seat)?.look);
    looks.forEach((look, seat) => {
      const keep = this.looks[seat];
      if (look === undefined && keep !== undefined && !looks.includes(keep)) looks[seat] = keep;
    });
    this.looks = looks.map((look, seat) => {
      if (look !== undefined) return look;
      const spare = DOLL_NAMES.findIndex((_, i) => !looks.includes(i));
      looks[seat] = spare;
      return spare;
    });
  }

  private seats(): (Seat | null)[] {
    return [0, 1, 2, 3, 4, 5].map((seat) => {
      const m = this.members.find((x) => x.seat === seat);
      if (m) return { name: m.name, look: m.look, bot: false, ready: m.ready, connected: m.connection !== null };
      if (!this.isRunning) return null;
      return { name: DOLL_NAMES[this.looks[seat]], look: this.looks[seat], bot: true, ready: false, connected: true };
    });
  }

  /** Tell everyone how the room looks now. */
  private announce() {
    const { code, isPublic, state, round, minutes, difficulty } = this;
    const seats = this.seats();
    const host = this.host?.seat ?? -1;
    const startsIn = this.isPublic && state === 'lobby' ? this.times.queueSeconds - this.queued : 0;
    for (const m of this.members) {
      m.connection?.send({ t: 'room', room: { code, isPublic, state, startsIn, round, minutes, difficulty, seats, you: m.seat, host } });
    }
  }

  private broadcast(message: ServerMessage) {
    const text = JSON.stringify(message);
    for (const m of this.members) m.connection?.sendText(text);
  }
}

/** Real time covered by one call to `Room.step`. */
export const STEP_MS = DT * 1000;
