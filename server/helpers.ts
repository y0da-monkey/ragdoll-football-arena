import { fork, type ChildProcess } from 'node:child_process';
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import type { Count, Counter } from '../shared/net/statistics.ts';
import { homeOf } from './Lobby.ts';
import type { ServerOptions, Status } from './server.ts';

/** What a helper has to know about the server it belongs to. Passed along as JSON when it starts. */
export interface HelperJob {
  options: ServerOptions;
  /** 1 for the first helper. The main process is number 0. */
  index: number;
  count: number;
}

/** What a helper tells the main process: how busy it is, once a second, and whenever there is something to count. */
export type HelperReport = { status: Status } | { count: Counter };

export interface HelperOptions {
  /** How many helpers there may be: one less than the processor cores to use. */
  max: number;
  /** From this load on, the main process hands new connections over. */
  from?: number;
  /** The program to run, and how. Itself, unless a test says otherwise. */
  entry?: string;
  execArgv?: string[];
}

/** Below this load a process still takes new rooms while others are free. It leaves room for matches to fill up. */
const COMFORTABLE = 0.6;
/** What one more player adds to the load, for counting people whose match does not show up in it yet. */
const LOAD_PER_PLAYER = 0.01;

/** One process, as the main process sees it. */
class Worker {
  status: Status = { players: 0, rooms: 0, load: [0] };
  private arriving = 0;

  /** `process` is null for the main process itself. */
  constructor(readonly process: ChildProcess | null, private readonly limit = COMFORTABLE) {}

  get load() {
    return this.status.load[0] + this.arriving * LOAD_PER_PLAYER;
  }

  get isFull() {
    return this.load >= this.limit;
  }

  get isHalfFull() {
    return this.load >= this.limit / 2;
  }

  expect() {
    this.arriving++;
  }

  /** Once a second. The measured load catches up with new players at the same rate as this forgets them. */
  settle() {
    this.arriving *= 0.7;
  }
}

/**
 * More processor cores for a busy server.
 *
 * One Node.js process can only use one core. So when the main process gets busy, it starts helpers, which
 * are the same program again, and hands new connections over to them. Rooms live in the memory of one
 * process, so people who belong together must end up in the same one: the first letter of a room code says
 * which one that is (see `homeOf`), and strangers always fill up one process before the next.
 */
export class Helpers {
  private readonly main: Worker;
  private readonly helpers: (Worker | undefined)[] = [];
  /** Whether a helper is on its way already, or not wanted any more because the server is closing. */
  private starting = false;

  constructor(private readonly how: HelperOptions, private readonly options: ServerOptions, private readonly count: Count) {
    this.main = new Worker(null, how.from);
  }

  /** Pass a new connection on if it belongs in a helper. False means that the main process should take it. */
  handOver(request: IncomingMessage, socket: Socket): boolean {
    const worker = this.pick(request.url ?? '');
    worker.expect();
    if (!worker.process) return false;
    const { method, url, headers } = request;
    worker.process.send({ method, url, headers }, socket);
    return true;
  }

  /** Once a second: see how busy everyone is, and get the next helper ready before it is needed. */
  update(main: Status) {
    this.main.status = main;
    for (const worker of this.all) worker.settle();
    if (this.starting || !this.all.every((w) => w.isHalfFull)) return;
    for (let i = 0; i < this.how.max; i++) if (!this.helpers[i]) return this.launch(i);
  }

  /** Everybody's status added up. */
  get status(): Status {
    const all = this.all.map((w) => w.status);
    const sum = (key: 'players' | 'rooms') => all.reduce((total, s) => total + s[key], 0);
    return { players: sum('players'), rooms: sum('rooms'), load: all.flatMap((s) => s.load) };
  }

  close() {
    this.starting = true;
    for (const helper of this.helpers) helper?.process!.kill('SIGTERM');
  }

  private get all() {
    return [this.main, ...this.helpers.filter((h) => h !== undefined)];
  }

  private pick(url: string): Worker {
    const code = new URL(url, 'ws://server').searchParams.get('room');
    if (code) return this.helpers[homeOf(code, this.how.max + 1) - 1] ?? this.main;
    return this.all.find((w) => !w.isFull) ?? this.all.reduce((a, b) => (b.load < a.load ? b : a));
  }

  private launch(at: number) {
    this.starting = true;
    const job: HelperJob = { options: this.options, index: at + 1, count: this.how.max + 1 };
    const child = fork(this.how.entry ?? process.argv[1], [], {
      execArgv: this.how.execArgv ?? process.execArgv,
      env: { ...process.env, HELPER: JSON.stringify(job) },
    });
    const worker = new Worker(child);
    child.on('message', (report: HelperReport) => {
      if ('count' in report) return this.count(report.count);
      if (!this.helpers[at]) this.starting = false; // the first report means that it is ready
      this.helpers[at] = worker;
      worker.status = report.status;
    });
    child.on('exit', () => {
      if (!this.helpers[at]) this.starting = false;
      this.helpers[at] = undefined;
    });
  }
}
