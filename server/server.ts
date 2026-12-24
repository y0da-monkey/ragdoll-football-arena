import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { performance } from 'node:perf_hooks';
import { WebSocketServer } from 'ws';
import type { ServerMessage } from '../shared/net/messages.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Client } from './Client.ts';
import { Helpers, type HelperJob, type HelperOptions } from './helpers.ts';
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
  /** More processes for when this one gets busy. */
  helpers?: HelperOptions;
}

export interface Status {
  players: number;
  rooms: number;
  /** For each process, how much of a processor core it uses, from 0 to 1. */
  load: number[];
}

export interface RunningServer {
  port: number;
  lobby: Lobby;
  status(): Status;
  close(): Promise<void>;
}

const HEARTBEAT_MS = 10_000;
/** Above this share of one processor core, no new rooms are opened: better a polite "full" than a slideshow for all. */
const BUSY_LOAD = 0.85;
/** A helper process with nobody in it for this long goes home. */
const HELPER_IDLE_SECONDS = 600;

/** Start the multiplayer server: a tiny web page for health checks, WebSockets for playing, and the game loop. */
export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const helpers = options.helpers?.max ? new Helpers(options.helpers, options) : null;
  const game = await runGame(options, (status) => helpers?.update(status), 0, 1 + (options.helpers?.max ?? 0));
  const status = () => helpers?.status ?? game.status();

  const http = createServer((request, response) => {
    // The game's menu shows how many people are playing, from another website, hence the open CORS header.
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Cache-Control', 'no-store');
    if (request.url === '/status') response.setHeader('Content-Type', 'application/json').end(JSON.stringify(status()));
    else if (request.url === '/' || request.url === '/health') response.end('Ragdoll Football Arena server is running.\n');
    else response.writeHead(404).end();
  });
  http.on('upgrade', (request, socket) => {
    if (!helpers?.handOver(request, socket as Socket)) game.accept(request, socket as Socket);
  });

  await new Promise<void>((resolve) => http.listen(options.port, resolve));
  return {
    port: (http.address() as AddressInfo).port,
    lobby: game.lobby,
    status,
    close: async () => {
      helpers?.close();
      game.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

/** Run as a helper: no door of its own, connections are handed over by the main process. */
export async function startHelper({ options, index, count }: HelperJob) {
  let idle = 0;
  const report = (status: Status) => {
    process.send!(status);
    idle = status.players ? 0 : idle + 1;
    if (idle > HELPER_IDLE_SECONDS) process.exit(0);
  };
  const game = await runGame(options, report, index, count);
  process.on('message', (request: IncomingMessage, socket: Socket | undefined) => {
    if (socket) game.accept(Object.assign(request, { socket }), socket); // without one, they hung up on the way
  });
  process.on('disconnect', () => process.exit(0)); // the main process is gone
  report(game.status());
  return game;
}

/** What every process does: hold rooms, talk to the players in them, and keep their matches going. */
async function runGame(options: ServerOptions, everySecond: (status: Status) => void, index: number, count: number) {
  const { allowedOrigins = [], maxPlayers = 300, maxPerAddress = 60, reconnectSeconds = 45, resultSeconds = 14, queueSeconds = 12 } = options;
  await loadPhysics();

  const started = performance.now();
  const now = () => (performance.now() - started) / 1000;
  let load = 0;
  const lobby = new Lobby(() => load < BUSY_LOAD, { reconnectSeconds, resultSeconds, queueSeconds }, index, count);
  const clients = new Set<Client>();
  const perAddress = new Map<string, number>();
  const status = (): Status => ({ players: lobby.players, rooms: lobby.rooms.size, load: [Math.round(load * 100) / 100] });

  const sockets = new WebSocketServer({
    noServer: true,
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
  const second = setInterval(() => {
    for (const client of clients) client.refillBudget();
    // How much of the last second this process was busy, averaged a little.
    load += (performance.eventLoopUtilization(measured).utilization - load) * 0.3;
    measured = performance.eventLoopUtilization();
    everySecond(status());
  }, 1000);
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) socket.ping();
    for (const client of clients) client.checkPulse();
  }, HEARTBEAT_MS);

  return {
    lobby,
    status,
    /** Finish the WebSocket handshake for a new connection. */
    accept(request: IncomingMessage, socket: Socket) {
      sockets.handleUpgrade(request, socket, Buffer.alloc(0), (ws) => sockets.emit('connection', ws, request));
    },
    close() {
      clearTimeout(timer);
      clearInterval(second);
      clearInterval(heartbeat);
      for (const client of clients) client.send({ t: 'error', code: 'closing' });
      for (const socket of sockets.clients) socket.close(1001, 'Server restarting');
    },
  };
}

/** Hosting platforms put a proxy in front and pass the visitor's address along in a header. */
function addressOf(request: IncomingMessage) {
  const forwarded = request.headers['x-forwarded-for'];
  return String(forwarded ?? request.socket.remoteAddress).split(',')[0].trim();
}
