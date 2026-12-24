import { encodeInputs } from '../../../shared/net/inputs.ts';
import type { RoomView } from '../../../shared/net/messages.ts';
import { Predictor } from '../../../shared/net/Predictor.ts';
import { clamp } from '../../../shared/sim/math.ts';
import type { Match } from '../../../shared/sim/Match.ts';
import type { GameEvent, PlayerInput } from '../../../shared/sim/types.ts';
import type { PlayerInfo, Session } from '../game/Session.ts';
import type { NetClient } from './NetClient.ts';

/** Inputs per packet: 2 means 30 packets a second. */
const BATCH = 2;
/** Inputs the server should have in stock, so that a small delay on the way does not leave it empty-handed. */
const STOCK = 3;
/** Things our own player does are shown at once by the prediction, so the server's echo is dropped. */
const PREDICTED = new Set<GameEvent['type']>(['kick', 'swing', 'dive', 'jump', 'land']);

/** A match decided by the server. This side sends inputs, predicts, and draws. */
export class OnlineSession implements Session {
  readonly match: Match;
  readonly localId: number;
  /** Which match in this room it is. A higher number means a new one has started. */
  readonly round: number;
  players: PlayerInfo[];
  onPlayersChanged: () => void = () => {};
  readonly predictor: Predictor;
  private outbox: PlayerInput[] = [];
  private news: GameEvent[] = [];

  constructor(private readonly net: NetClient, room: RoomView) {
    this.localId = room.you;
    this.round = room.round;
    this.predictor = new Predictor(room.you);
    this.match = this.predictor.match;
    this.players = playersOf(room);
    net.onSnapshot = (bytes) => this.predictor.receive(bytes);
    net.onEvents = (events) => {
      this.news.push(...events.filter((e) => !(PREDICTED.has(e.type) && 'player' in e && e.player === this.localId)));
    };
    net.onStats = (stats) => (this.match.stats = stats);
  }

  get ping() {
    return this.net.ping;
  }

  get connected() {
    return this.net.connected;
  }

  /**
   * Two computers' clocks never run at exactly the same speed. Play a touch faster when the server is
   * running out of our inputs, a touch slower when they pile up there. Up to 3% goes unnoticed.
   */
  get pace() {
    return this.predictor.hasState ? 1 + clamp((STOCK - this.predictor.queued) * 0.008, -0.03, 0.03) : 1;
  }

  tick(input: PlayerInput) {
    const { seq, input: exact } = this.predictor.step(input);
    this.outbox.push(exact);
    if (this.outbox.length >= BATCH) {
      this.net.sendBytes(encodeInputs(seq - this.outbox.length + 1, this.outbox));
      this.outbox = [];
    }
    const own = this.match.events.filter((e) => e.type === 'bounce' || e.type === 'touch' || ('player' in e && e.player === this.localId));
    const events = [...own, ...this.news];
    this.news = [];
    return events;
  }

  /** Somebody joined, left, or was replaced by the AI. */
  update(room: RoomView) {
    this.players = playersOf(room);
    this.onPlayersChanged();
  }

  dispose() {
    this.net.onSnapshot = this.net.onEvents = this.net.onStats = () => {};
    this.match.dispose();
  }
}

const playersOf = (room: RoomView): PlayerInfo[] =>
  room.seats.map((s) => ({
    name: s ? s.name + (s.connected ? '' : ' (away)') : '',
    look: s?.look ?? 0,
    bot: s?.bot ?? true,
  }));
