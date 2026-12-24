/**
 * Fills a server with simulated players and measures how it copes: `npm run loadtest -- 200`.
 *
 * Starts the built server in a process of its own (or uses the one in SERVER=wss://...) and connects
 * real WebSocket clients that send inputs as fast as the game does. Reports the server's processor
 * use, how evenly snapshots arrive, and the traffic per player.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { encodeInputs } from '../shared/net/inputs.ts';
import { PROTOCOL } from '../shared/net/messages.ts';
import { idleInput, type PlayerInput } from '../shared/sim/types.ts';

const players = Number(process.argv[2] ?? 200);
const seconds = Number(process.argv[3] ?? 30);
/** People per room: 6 is a busy public server, 1 is the worst case (everyone alone with five AI players). */
const perRoom = Number(process.argv[4] ?? 6);
/** Milliseconds between one player arriving and the next. */
const rush = Number(process.argv[5] ?? 50);
const port = 8199;
const url = process.env.SERVER ?? `ws://localhost:${port}`;

let server: ChildProcess | null = null;
if (!process.env.SERVER) {
  server = spawn('node', ['dist/server/index.mjs'], {
    env: { ...process.env, PORT: String(port), MAX_PLAYERS: '1000', MAX_PER_ADDRESS: '1000' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  await new Promise((r) => setTimeout(r, 1500));
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.floor(values.length * p)] ?? NaN;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let measuring = false;
let bytes = 0;
let packets = 0;
const gaps: number[] = [];
const pings: number[] = [];
let refused = 0;
let dropped = 0;

/** Runs, turns, shoots and tackles more or less at random. */
function wander(t: number, id: number): PlayerInput {
  const a = Math.sin(t / 40 + id) * 3 + id;
  return {
    ...idleInput(), moveX: Math.sin(a), moveZ: Math.cos(a), yaw: a,
    sprint: (t + id * 7) % 200 > 120, shoot: (t + id * 3) % 90 < 25, pass: (t + id) % 170 === 0, tackle: (t + id * 11) % 260 === 0, jump: (t + id * 5) % 310 === 0,
  };
}

const codes: string[] = [];
async function join(id: number) {
  const room = Math.floor(id / perRoom);
  if (perRoom !== 6 && id % perRoom) while (!codes[room]) await sleep(20);
  const socket = new WebSocket(`${url}/?room=${codes[room] ?? ''}`, { origin: 'https://y0da-monkey.github.io' }); // servers only let the game's own website in
  let last = 0;
  let pingSent = 0;
  let seated = false;
  socket.on('error', () => refused++);
  socket.on('close', () => measuring && dropped++);
  socket.on('message', (data: Buffer, binary) => {
    if (measuring) bytes += data.length;
    if (binary) {
      const now = performance.now();
      if (measuring) {
        packets++;
        if (last) gaps.push(now - last);
      }
      last = now;
      return;
    }
    const m = JSON.parse(data.toString());
    if (m.t === 'pong' && measuring) pings.push(performance.now() - pingSent);
    if (m.t === 'error') refused++;
    if (m.t === 'room' && !seated) {
      seated = true;
      if (id % perRoom === 0) codes[Math.floor(id / perRoom)] = m.room.code;
    }
  });
  await new Promise((resolve) => socket.once('open', resolve).once('error', resolve));
  const send = (message: object) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(message));
  send({ t: 'hello', v: PROTOCOL, name: `Bot ${id}`, look: id % 8, uncounted: true });
  if (perRoom === 6) send({ t: 'quick' });
  else if (id % perRoom === 0) send({ t: 'create' });
  else {
    send({ t: 'join', code: codes[room] });
    send({ t: 'ready', ready: true });
  }
  if (perRoom !== 6 && id % perRoom === 0) setTimeout(() => send({ t: 'start' }), 1500);

  let seq = 0;
  const started = performance.now();
  setInterval(() => {
    const due = Math.floor((performance.now() - started) / (1000 / 60));
    while (seq + 2 <= due) {
      if (socket.readyState === socket.OPEN) socket.send(encodeInputs(seq + 1, [wander(seq, id), wander(seq + 1, id)]));
      seq += 2;
    }
  }, 33);
  setInterval(() => {
    pingSent = performance.now();
    send({ t: 'ping', id: 1 });
  }, 2000);
}

/** Adds something up over the server process and its helpers. */
const total = (of: (pid: string) => number) => {
  const helpers = readFileSync(`/proc/${server!.pid}/task/${server!.pid}/children`, 'utf8').split(' ').filter(Boolean);
  return [String(server!.pid), ...helpers].reduce((sum, pid) => sum + of(pid), 0);
};
/** Processor seconds used so far. */
const cpuSeconds = () =>
  total((pid) => {
    const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
    return (Number(fields[11]) + Number(fields[12])) / 100;
  });
const megabytes = () => total((pid) => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))![1]) / 1024);

console.log(`Connecting ${players} players, ${perRoom} per room...`);
for (let id = 0; id < players; id++) {
  void join(id);
  await sleep(rush);
}
await sleep(6000);

measuring = true;
const cpu = server ? cpuSeconds() : 0;
const start = performance.now();
await sleep(seconds * 1000);
const elapsed = (performance.now() - start) / 1000;
measuring = false;
const used = server ? (cpuSeconds() - cpu) / elapsed : NaN;
const status = await (await fetch(`${url.replace(/^ws/, 'http')}/status`)).json();

console.log(`server says      ${JSON.stringify(status)}`);
if (server) {
  console.log(`processor        ${(used * 100).toFixed(0)}% of one core, memory ${megabytes().toFixed(0)} MB`);
}
console.log(`snapshots        ${(packets / elapsed / players).toFixed(1)} per player per second (20 expected)`);
console.log(`time between     median ${percentile(gaps, 0.5).toFixed(0)} ms, 99% under ${percentile(gaps, 0.99).toFixed(0)} ms, worst ${percentile(gaps, 1 - 1 / gaps.length).toFixed(0)} ms`);
console.log(`reply time       median ${percentile(pings, 0.5).toFixed(1)} ms, 99% under ${percentile(pings, 0.99).toFixed(0)} ms`);
console.log(`traffic          ${(bytes / elapsed / players / 1024).toFixed(1)} kB/s to each player, ${((bytes / elapsed) * 8 / 1e6).toFixed(1)} Mbit/s in total`);
console.log(`refused ${refused}, dropped ${dropped}`);
server?.kill();
process.exit();
