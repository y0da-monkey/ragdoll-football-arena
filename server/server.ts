import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import { WebSocketServer } from 'ws';
import type { ServerMessage } from '../shared/net/messages.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Client } from './Client.ts';
import { Lobby } from './Lobby.ts';
import { STEP_MS } from './Room.ts';

export interface ServerOptions {
  /** 0 picks any free port. */
  port: number;
  /** Websites that may connect, such as https://name.github.io. Empty allows all, for local development. */
  allowedOrigins?: string[];
  maxPlayers?: number;
  /** Connections allowed from one address. Generous, because a whole school can share one. */
  maxPerAddress?: number;
  /** How long a dropped player's seat is kept. */
  reconnectSeconds?: number;
  /** Pause between matches in a public room. */
  resultSeconds?: number;
  /** How long the first person in the queue for a public match waits for others. */
  queueSeconds?: number;
}

export interface RunningServer {
  port: number;
  lobby: Lobby;
  status(): { players: number; rooms: number; maxPlayers: number; load: number };
  close(): Promise<void>;
}

const HEARTBEAT_MS = 10_000;
/** Above this share of one processor core, no new rooms are opened: better a polite "full" than a slideshow for all. */
const BUSY_LOAD = 0.85;

/** Start the multiplayer server: a tiny web page for health checks, WebSockets for playing, and the game loop. */
export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { allowedOrigins = [], maxPlayers = 300, maxPerAddress = 60, reconnectSeconds = 45, resultSeconds = 14, queueSeconds = 12 } = options;
  await loadPhysics();

  const started = performance.now();
  const now = () => (performance.now() - started) / 1000;
  let load = 0;
  const lobby = new Lobby(() => load < BUSY_LOAD, { reconnectSeconds, resultSeconds, queueSeconds });
  const clients = new Set<Client>();
  const perAddress = new Map<string, number>();

  const status = () => ({ players: lobby.players, rooms: lobby.rooms.size, maxPlayers, load: Math.round(load * 100) / 100 });

  const http = createServer((request, response) => {
    // The game's menu shows how many people are playing, from another website, hence the open CORS header.
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Cache-Control', 'no-store');
    if (request.url === '/status') response.setHeader('Content-Type', 'application/json').end(JSON.stringify(status()));
    else if (request.url === '/' || request.url === '/health') response.end('Ragdoll Football Arena server is running.\n');
    else response.writeHead(404).end();
  });

  const sockets = new WebSocketServer({
    server: http,
    maxPayload: 1024,
    verifyClient: ({ origin, req }: { origin: string; req: IncomingMessage }, done: (ok: boolean, code?: number) => void) => {
      if (allowedOrigins.length && !allowedOrigins.includes(origin)) return done(false, 403);
      if ((perAddress.get(addressOf(req)) ?? 0) >= maxPerAddress) return done(false, 429);
      done(true);
    },
  });
  sockets.on('connection', (socket, request) => {
    if (clients.size >= maxPlayers) {
      socket.send(JSON.stringify({ t: 'error', code: 'busy' } satisfies ServerMessage));
      socket.close();
      return;
    }
    const address = addressOf(request);
    perAddress.set(address, (perAddress.get(address) ?? 0) + 1);
    const client = new Client(socket, lobby, now);
    clients.add(client);
    socket.on('close', () => {
      clients.delete(client);
      const left = perAddress.get(address)! - 1;
      if (left) perAddress.set(address, left);
      else perAddress.delete(address);
    });
  });

  // The game loop. Timers are never exact, so keep count of when each tick was due and catch up.
  let due = performance.now();
  let timer: NodeJS.Timeout;
  const loop = () => {
    const begin = performance.now();
    if (begin - due > 250) due = begin; // the machine was asleep or badly overloaded: skip, do not sprint
    for (; due <= begin; due += STEP_MS) lobby.step(now());
    timer = setTimeout(loop, Math.max(0, due - performance.now()));
  };
  loop();

  let measured = performance.eventLoopUtilization();
  const everySecond = setInterval(() => {
    for (const client of clients) client.refillBudget();
    // How much of the last second this process was busy, averaged a little.
    load += (performance.eventLoopUtilization(measured).utilization - load) * 0.3;
    measured = performance.eventLoopUtilization();
  }, 1000);
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) socket.ping();
    for (const client of clients) client.checkPulse();
  }, HEARTBEAT_MS);

  await new Promise<void>((resolve) => http.listen(options.port, resolve));
  return {
    port: (http.address() as AddressInfo).port,
    lobby,
    status,
    close: async () => {
      clearTimeout(timer);
      clearInterval(everySecond);
      clearInterval(heartbeat);
      for (const client of clients) client.send({ t: 'error', code: 'closing' });
      for (const socket of sockets.clients) socket.close(1001, 'Server restarting');
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

/** Hosting platforms put a proxy in front and pass the visitor's address along in a header. */
function addressOf(request: IncomingMessage) {
  const forwarded = request.headers['x-forwarded-for'];
  return String(forwarded ?? request.socket.remoteAddress).split(',')[0].trim();
}
