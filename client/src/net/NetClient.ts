import { PROTOCOL, type ClientMessage, type ErrorCode, type RoomView, type ServerMessage } from '../../../shared/net/messages.ts';
import type { GameEvent, PlayerStats } from '../../../shared/sim/types.ts';
import { guestName, settings } from '../settings.ts';

/** Set when the site is built (see docs/DEPLOYMENT.md). Without it, only a server on this computer is tried. */
const SERVER_URL: string = import.meta.env.VITE_SERVER_URL || (import.meta.env.DEV ? 'ws://localhost:8080' : '');

/** Whether this copy of the game knows a server to play on. */
export const hasServer = SERVER_URL !== '';

/** `unreachable`, `lost` and `unavailable` are noticed on this side; the rest come from the server. */
export type NetProblem = ErrorCode | 'unreachable' | 'lost' | 'unavailable';

/** Keep trying for as long as the server keeps the seat. */
const RETRY_FOR_MS = 45_000;
const RETRY_EVERY_MS = 900;
/** A line that has gone quiet for this long is dead, whatever the browser says. Wi-Fi drops give no warning. */
const SILENCE_MS = 4000;
/** The very first connection may have to wait for a sleeping server to wake up. */
const FIRST_DIAL_MS = 60_000;
const TOKEN_KEY = 'ragdoll-seat';

/** One line for the main menu about who is online. */
export async function describeServer(): Promise<string> {
  if (!SERVER_URL) return '';
  const status = await serverStatus();
  if (!status) return 'The online server is not answering right now.';
  if (status.players === 0) return 'Online play is open. Be the first one in!';
  return status.players === 1 ? '1 person is playing online right now.' : `${status.players} people are playing online right now.`;
}

async function serverStatus(): Promise<{ players: number } | null> {
  try {
    // Free hosting puts idle servers to sleep; the first request wakes them, which can take a minute.
    const response = await fetch(`${SERVER_URL.replace(/^ws/, 'http')}/status`, { signal: AbortSignal.timeout(60_000) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** The connection to the multiplayer server. Reconnects by itself when the line drops during a match. */
export class NetClient {
  room: RoomView | null = null;
  ping = 0;
  connected = false;

  onRoom: (room: RoomView) => void = () => {};
  onSnapshot: (bytes: Uint8Array) => void = () => {};
  onEvents: (events: GameEvent[]) => void = () => {};
  onStats: (stats: PlayerStats[]) => void = () => {};
  onProblem: (problem: NetProblem) => void = () => {};

  private socket: WebSocket | null = null;
  private token = readToken();
  /** Code of the room we want to get into, if we have one. */
  private wanted = '';
  private lastHeard = 0;
  private watchTimer = 0;
  private pingSent = 0;

  /** Is there a seat from before a page reload that might still be ours? */
  get hasSeat() {
    return this.token !== '';
  }

  /**
   * Connect, then run `then` (for example "create a room"). `resumed` tells whether we got our old seat
   * back, in which case the room will follow by itself. `code` is the room that we are going to join.
   */
  open(then: (resumed: boolean) => void, code = '') {
    this.wanted = code;
    if (!SERVER_URL) this.onProblem('unavailable');
    else this.dial(then);
  }

  send(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  sendBytes(bytes: Uint8Array<ArrayBuffer>) {
    if (this.connected && this.socket?.readyState === WebSocket.OPEN) this.socket.send(bytes);
  }

  /** Leave the room and hang up. */
  close() {
    this.send({ t: 'leave' });
    this.room = null;
    this.saveToken('');
    this.hangUp();
  }

  private dial(ready: (resumed: boolean) => void) {
    this.hangUp();
    // A busy server runs in several processes. The code gets us into the one with our room in it.
    const code = this.wanted || this.token.split('.')[0];
    const socket = (this.socket = new WebSocket(code ? `${SERVER_URL}/?room=${encodeURIComponent(code)}` : SERVER_URL));
    const patience = this.room ? SILENCE_MS : FIRST_DIAL_MS;
    const dialled = performance.now();
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      this.send({ t: 'hello', v: PROTOCOL, name: settings.name || guestName, look: settings.look, token: this.token });
    };
    socket.onmessage = ({ data }) => {
      if (socket !== this.socket) return; // from a connection we already gave up on
      this.lastHeard = performance.now();
      if (typeof data !== 'string') return this.onSnapshot(new Uint8Array(data));
      const m: ServerMessage = JSON.parse(data);
      if (m.t !== 'welcome' || this.connected) return this.receive(m);
      this.connected = true;
      this.saveToken(m.token);
      if (this.room && !m.room) this.loseSeat();
      else ready(m.room);
    };
    socket.onclose = () => socket === this.socket && this.lineLost();

    let beat = 0;
    this.watchTimer = window.setInterval(() => {
      const quietFor = performance.now() - (this.connected ? this.lastHeard : dialled);
      if (quietFor > (this.connected ? SILENCE_MS : patience)) return this.lineLost();
      if (!this.connected || beat++ % 2) return;
      this.pingSent = performance.now();
      this.send({ t: 'ping', id: 0 });
    }, 1000);
  }

  /** The connection is gone. In a room, keep trying to get back in. */
  private lineLost() {
    this.hangUp();
    if (!this.room) return this.onProblem('unreachable');
    if (performance.now() - this.lastHeard > RETRY_FOR_MS) return this.loseSeat();
    setTimeout(() => this.room && !this.socket && this.dial(() => {}), RETRY_EVERY_MS);
  }

  private loseSeat() {
    this.room = null;
    this.saveToken('');
    this.onProblem('lost');
  }

  private receive(m: ServerMessage) {
    switch (m.t) {
      case 'welcome':
        return this.saveToken(m.token);
      case 'room':
        this.room = m.room;
        return this.onRoom(m.room);
      case 'events':
        return this.onEvents(m.events);
      case 'stats':
        return this.onStats(m.stats);
      case 'error':
        // "closing" is followed by the connection dropping, and the usual reconnecting.
        if (m.code !== 'closing') this.onProblem(m.code);
        return;
      case 'pong':
        this.ping += (performance.now() - this.pingSent - this.ping) * (this.ping ? 0.3 : 1);
    }
  }

  private hangUp() {
    const old = this.socket;
    this.socket = null;
    this.connected = false;
    clearInterval(this.watchTimer);
    old?.close();
  }

  private saveToken(token: string) {
    this.token = token;
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      // Without storage, a seat survives a lost connection but not a page reload.
    }
  }
}

function readToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}
