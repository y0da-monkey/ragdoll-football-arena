import type { WebSocket } from 'ws';
import { DOLL_NAMES } from '../shared/dolls.ts';
import { SKILLS, type Difficulty } from '../shared/ai/skills.ts';
import { decodeInputs } from '../shared/net/inputs.ts';
import { PROTOCOL, type ErrorCode, type ServerMessage } from '../shared/net/messages.ts';
import type { Lobby, Place } from './Lobby.ts';
import { cleanName } from './names.ts';
import type { Connection, Room } from './Room.ts';

/** A normal player sends about 31 messages a second. Anyone far beyond that is not playing. */
const MAX_PER_SECOND = 150;
/** Skip snapshots for connections that cannot keep up, instead of sending them ever older news. */
const MAX_BACKLOG = 32 * 1024;

/** One browser on the other end of a WebSocket. Checks everything it says before acting on it. */
export class Client implements Connection {
  private alive = true;
  private place: Place | null = null;
  private name: string | null = null;
  private look = 0;
  private greeted = false;
  private budget = MAX_PER_SECOND;

  constructor(private readonly socket: WebSocket, private readonly lobby: Lobby, private readonly now: () => number) {
    socket.on('message', (data: Buffer, isBinary) => {
      if (--this.budget < 0) return socket.close(1008, 'Too many messages');
      if (isBinary) this.onInputs(data);
      else this.onText(data.toString());
    });
    socket.on('pong', () => (this.alive = true));
    socket.on('close', () => this.place?.room.disconnect(this.place.member, this.now()));
    socket.on('error', () => socket.terminate());
  }

  send(message: ServerMessage) {
    this.sendText(JSON.stringify(message));
  }

  sendText(text: string) {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(text);
  }

  sendBytes(bytes: Uint8Array) {
    if (this.socket.readyState === this.socket.OPEN && this.socket.bufferedAmount < MAX_BACKLOG) this.socket.send(bytes);
  }

  /** Called once a second. */
  refillBudget() {
    this.budget = MAX_PER_SECOND;
  }

  /** Hang up if there was no answer to the previous ping. */
  checkPulse() {
    if (!this.alive) this.socket.terminate();
    this.alive = false;
  }

  private onInputs(data: Buffer) {
    const packet = this.place && decodeInputs(data);
    if (packet) this.place!.room.receiveInputs(this.place!.member, packet.firstSeq, packet.inputs);
  }

  private onText(text: string) {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof m !== 'object' || m === null) return;
    if (m.t === 'ping') return this.send({ t: 'pong', id: Number(m.id) || 0 });
    if (m.t === 'hello') return this.greet(m);
    if (!this.greeted) return;

    const { room, member } = this.place ?? {};
    switch (m.t) {
      case 'create':
        return this.enter(this.lobby.create(false), 'busy');
      case 'join': {
        const found = this.lobby.find(String(m.code ?? ''));
        return this.enter(found ?? null, 'notfound');
      }
      case 'quick': {
        const running = this.lobby.findPublic();
        const target = running ?? this.lobby.create(true);
        this.enter(target, 'busy');
        if (target && !running) target.kickOff();
        return;
      }
      case 'leave':
        return this.exit();
    }
    if (!room || !member) return;
    switch (m.t) {
      case 'team':
        if (m.team === 0 || m.team === 1) room.changeTeam(member, m.team);
        return;
      case 'ready':
        return room.setReady(member, m.ready === true);
      case 'options': {
        const minutes = Math.min(5, Math.max(1, Math.round(Number(m.minutes)) || 3));
        const difficulty = Object.hasOwn(SKILLS, String(m.difficulty)) ? (m.difficulty as Difficulty) : 'normal';
        return room.setOptions(member, minutes, difficulty);
      }
      case 'start':
        return room.start(member);
    }
  }

  private greet(m: Record<string, unknown>) {
    if (m.v !== PROTOCOL) return this.refuse('version');
    this.greeted = true;
    this.name = cleanName(m.name);
    this.look = Number.isInteger(m.look) && (m.look as number) in DOLL_NAMES ? (m.look as number) : 0;
    const kept = typeof m.token === 'string' ? this.lobby.findSeat(m.token) : null;
    // The old connection may not have noticed yet that it is dead, so the newest one wins.
    this.send({ t: 'welcome', token: kept?.member.token ?? '', room: Boolean(kept) });
    if (!kept) return;
    const previous = kept.member.connection;
    if (previous instanceof Client && previous !== this) previous.forget();
    this.place = kept;
    kept.room.reconnect(kept.member, this);
  }

  private enter(room: Room | null, otherwise: ErrorCode) {
    if (!room) return this.refuse(otherwise);
    if (room === this.place?.room) return;
    if (room.isFull) return this.refuse('full');
    this.exit();
    const member = room.join(this.name, this.look, this);
    this.place = { room, member };
    this.send({ t: 'welcome', token: member.token, room: true });
  }

  private exit() {
    this.place?.room.leave(this.place.member);
    this.place = null;
  }

  /** Another tab took over this seat. */
  private forget() {
    this.place = null;
    this.socket.close(1000, 'Continued elsewhere');
  }

  private refuse(code: ErrorCode) {
    this.send({ t: 'error', code });
  }
}
