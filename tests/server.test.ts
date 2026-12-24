import { afterEach, beforeEach, expect, test } from 'vitest';
import WebSocket from 'ws';
import { PROTOCOL, type ClientMessage, type RoomView, type ServerMessage } from '../shared/net/messages.ts';
import { encodeInputs } from '../shared/net/inputs.ts';
import { decodeSnapshot, type Snapshot } from '../shared/net/snapshot.ts';
import { utcDay, type Statistics } from '../shared/net/statistics.ts';
import { idleInput } from '../shared/sim/types.ts';
import { startServer, type RunningServer, type Status } from '../server/server.ts';

let server: RunningServer;
let clients: TestClient[];

beforeEach(async () => {
  server = await startServer({ port: 0, reconnectSeconds: 1.5, resultSeconds: 1, queueSeconds: 1 });
  clients = [];
});
afterEach(async () => {
  for (const c of clients) c.socket.terminate();
  await server.close();
});

/** A bare-bones player: a real WebSocket without a game around it. */
class TestClient {
  readonly messages: ServerMessage[] = [];
  readonly snapshots: Snapshot[] = [];
  seq = 0;
  private waiting: (() => void)[] = [];

  constructor(readonly socket: WebSocket) {
    socket.binaryType = 'nodebuffer';
    socket.on('message', (data: Buffer, binary) => {
      if (binary) this.snapshots.push(decodeSnapshot(new Uint8Array(data)));
      else this.messages.push(JSON.parse(data.toString()));
      this.waiting.forEach((check) => check());
    });
    socket.on('error', () => {});
  }

  send(message: ClientMessage) {
    this.socket.send(JSON.stringify(message));
  }

  /** What to show to get this seat back. */
  get token() {
    return (this.messages.filter((m) => m.t === 'welcome').at(-1) as { token: string }).token;
  }

  get room(): RoomView {
    return (this.messages.filter((m) => m.t === 'room').at(-1) as { room: RoomView }).room;
  }

  /** Wait until something is true about what has been received. */
  until(what: string, condition: () => boolean, ms = 6000) {
    return new Promise<void>((resolve, reject) => {
      const check = () => {
        if (!condition()) return;
        clearTimeout(timer);
        this.waiting = this.waiting.filter((w) => w !== check);
        resolve();
      };
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for: ${what}`)), ms);
      this.waiting.push(check);
      check();
    });
  }

  roomIs = (what: string, condition: (r: RoomView) => boolean, ms?: number) =>
    this.until(what, () => this.messages.some((m) => m.t === 'room') && condition(this.room), ms);
}

async function connect(name: string, token?: string, query = '', uncounted = false) {
  const client = new TestClient(new WebSocket(`ws://localhost:${server.port}/${query}`));
  clients.push(client);
  await new Promise((resolve) => client.socket.once('open', resolve));
  client.send({ t: 'hello', v: PROTOCOL, name, look: 0, token, uncounted });
  await client.until('welcome', () => client.messages.some((m) => m.t === 'welcome'));
  return client;
}

/** A private room with the given people in it. */
async function roomWith(...names: string[]) {
  const host = await connect(names[0]);
  host.send({ t: 'create' });
  await host.roomIs('room created', () => true);
  const guests = [];
  for (const name of names.slice(1)) {
    const guest = await connect(name);
    guest.send({ t: 'join', code: host.room.code });
    await guest.roomIs('joined', () => true);
    guests.push(guest);
  }
  return [host, ...guests];
}

/** What the server counted today. */
const counted = async () => {
  const { days } = (await (await fetch(`http://localhost:${server.port}/stats`)).json()) as Statistics;
  return days[utcDay()] ?? {};
};
/** Report something the way the website does. The answer is an HTTP status. */
const report = async (body: string, headers: Record<string, string> = {}) =>
  (await fetch(`http://localhost:${server.port}/count`, { method: 'POST', body, headers })).status;

const errorOf = (c: TestClient) => (c.messages.find((m) => m.t === 'error') as { code: string } | undefined)?.code;

test('creating a room gives a short code and makes you the host', async () => {
  const [host] = await roomWith('Ada');
  expect(host.room.code).toMatch(/^[A-Z]{4}$/);
  expect(host.room.isPublic).toBe(false);
  expect(host.room.state).toBe('lobby');
  expect(host.room.you).toBe(host.room.host);
});

test('friends join with the code, are spread over the teams and see each other', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  await host.roomIs('sees Ben', (r) => r.seats.some((s) => s?.name === 'Ben'));
  expect(guest.room.seats.some((s) => s?.name === 'Ada')).toBe(true);
  expect(Math.floor(host.room.you / 3)).not.toBe(Math.floor(guest.room.you / 3));
  const looks = host.room.seats.filter((s) => s).map((s) => s!.look);
  expect(new Set(looks).size).toBe(2); // both asked for doll 0
});

test('codes work in lower case; wrong ones and full rooms are refused', async () => {
  const [host] = await roomWith('A', 'B', 'C', 'D', 'E', 'F');
  const late = await connect('G');
  late.send({ t: 'join', code: host.room.code.toLowerCase() });
  await late.until('refusal', () => errorOf(late) !== undefined);
  expect(errorOf(late)).toBe('full');
  const lost = await connect('H');
  lost.send({ t: 'join', code: 'ZZZZ' });
  await lost.until('refusal', () => errorOf(lost) !== undefined);
  expect(errorOf(lost)).toBe('notfound');
});

test('the host starts once everyone is ready, and empty seats are filled by AI', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  guest.send({ t: 'start' }); // not the host
  host.send({ t: 'start' }); // guest not ready yet
  await new Promise((r) => setTimeout(r, 150));
  expect(host.room.state).toBe('lobby');
  guest.send({ t: 'ready', ready: true });
  await host.roomIs('guest ready', (r) => r.seats[guest.room.you]?.ready === true);
  host.send({ t: 'start' });
  await guest.roomIs('match on', (r) => r.state === 'match');
  expect(guest.room.seats.filter((s) => s?.bot)).toHaveLength(4);
  expect(guest.room.seats.every((s) => s && s.name.length > 0)).toBe(true);
  await guest.until('snapshots', () => guest.snapshots.length > 5);
  await host.until('snapshots', () => host.snapshots.length > 5);
});

test('changing team works until the team is full', async () => {
  const [host] = await roomWith('A', 'B', 'C', 'D');
  const before = host.room.you;
  host.send({ t: 'team', team: before < 3 ? 1 : 0 });
  await host.roomIs('moved', (r) => Math.floor(r.you / 3) !== Math.floor(before / 3));
  expect(host.room.host).toBe(host.room.you);
});

test('what one player does is seen by the other', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  guest.send({ t: 'ready', ready: true });
  await host.roomIs('ready', (r) => r.seats[guest.room.you]?.ready === true);
  host.send({ t: 'start' });
  await guest.until('kick-off', () => guest.snapshots.at(-1)?.phase === 'playing');
  const seat = host.room.you;
  const start = guest.snapshots.at(-1)!.players[seat].pos.z;
  for (let i = 0; i < 40; i++) {
    host.socket.send(encodeInputs(++host.seq, [{ ...idleInput(), moveZ: 1 }]));
    await new Promise((r) => setTimeout(r, 16));
  }
  await guest.until('movement', () => guest.snapshots.at(-1)!.players[seat].pos.z > start + 1);
  await host.until('acknowledged', () => host.snapshots.at(-1)!.ack >= 30);
  // Both clients were sent the very same world.
  const tick = guest.snapshots.at(-3)!.tick;
  const [a, b] = [host, guest].map((c) => c.snapshots.find((s) => s.tick === tick)!);
  expect(a.players).toEqual(b.players);
  expect(a.ball).toEqual(b.ball);
});

test('rubbish does not bring the server down', async () => {
  const [host] = await roomWith('Ada');
  const bad = await connect('Mallory');
  bad.socket.send('{not json');
  bad.socket.send(JSON.stringify({ t: 'join' }));
  bad.socket.send(JSON.stringify({ t: 'options', minutes: 1e9, difficulty: 'x' }));
  bad.socket.send(JSON.stringify([1, 2, 3]));
  bad.socket.send(JSON.stringify(null));
  bad.socket.send(new Uint8Array(500));
  bad.socket.send(new Uint8Array([1, 0, 0]));
  host.send({ t: 'options', minutes: 9999, difficulty: 'impossible' as never });
  await new Promise((r) => setTimeout(r, 100));
  const fine = await connect('Eve');
  fine.send({ t: 'join', code: host.room.code });
  await fine.roomIs('still works', () => true);
  expect(fine.room.minutes).toBeLessThanOrEqual(5);
  expect(['easy', 'normal', 'hard']).toContain(fine.room.difficulty);
});

test('names are cleaned up', async () => {
  const [host] = await roomWith('  <b>Extremely   long name</b>\u0000\u202e ');
  const { name } = host.room.seats[host.room.you]!;
  expect(name.length).toBeLessThanOrEqual(14);
  expect(name).not.toMatch(/[\u0000-\u001f\u202e]/);
  const rude = await connect('fuck');
  rude.send({ t: 'create' });
  await rude.roomIs('room', () => true);
  expect(rude.room.seats[rude.room.you]!.name).not.toMatch(/fuck/i);
});

test('AI takes over when someone drops out, and they can come back to the same seat', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  guest.send({ t: 'ready', ready: true });
  await host.roomIs('ready', (r) => r.seats[guest.room.you]?.ready === true);
  host.send({ t: 'start' });
  await host.until('playing', () => host.snapshots.at(-1)?.phase === 'playing');
  const seat = guest.room.you;
  guest.socket.terminate();
  await host.roomIs('Ben gone', (r) => r.seats[seat]?.connected === false);
  const at = host.snapshots.at(-1)!.players[seat].pos;
  await host.until('AI moves them', () => Math.hypot(host.snapshots.at(-1)!.players[seat].pos.x - at.x, host.snapshots.at(-1)!.players[seat].pos.z - at.z) > 1.5);

  const back = await connect('Ben', guest.token);
  await back.roomIs('same seat', (r) => r.you === seat && r.state === 'match');
  await host.roomIs('Ben back', (r) => r.seats[seat]?.connected === true && r.seats[seat]?.name === 'Ben');
});

test('someone who stays away loses the seat, and an empty room is cleaned up', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  const seat = guest.room.you;
  guest.socket.terminate();
  await host.roomIs('seat freed', (r) => r.seats[seat] === null);
  expect(server.status().rooms).toBe(1);
  host.send({ t: 'leave' });
  await new Promise((r) => setTimeout(r, 200));
  expect(server.status().rooms).toBe(0);
});

test('when the host leaves, somebody else becomes host', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  host.send({ t: 'leave' });
  await guest.roomIs('promoted', (r) => r.host === r.you);
});

test('strangers wait in the same queue, then play together with AI in the empty places', async () => {
  const [a, b] = [await connect('Ada'), await connect('Ben')];
  a.send({ t: 'quick' });
  await a.roomIs('waiting', (r) => r.state === 'lobby' && r.isPublic);
  expect(a.room.startsIn).toBeGreaterThan(0.5);
  b.send({ t: 'quick' });
  await a.roomIs('sees Ben coming', (r) => r.seats.some((s) => s?.name === 'Ben'));
  expect(a.room.state).toBe('lobby');
  await b.roomIs('playing', (r) => r.state === 'match');
  expect(b.room.code).toBe(a.room.code);
  expect(b.room.seats.filter((s) => s!.bot)).toHaveLength(4);
  expect(Math.floor(a.room.you / 3)).not.toBe(Math.floor(b.room.you / 3)); // one in each team
});

test('whoever comes later takes the place of an AI player in the running match', async () => {
  const early = await connect('Ada');
  early.send({ t: 'quick' });
  await early.roomIs('waiting', (r) => r.state === 'lobby');
  early.send({ t: 'start' }); // nobody else there: no need to wait
  await early.roomIs('playing at once', (r) => r.state === 'match', 500);
  const late = await connect('Ben');
  late.send({ t: 'quick' });
  await late.roomIs('playing too', (r) => r.state === 'match', 500);
  expect(late.room.code).toBe(early.room.code);
  await early.roomIs('sees Ben', (r) => r.seats.some((s) => s?.name === 'Ben' && !s.bot));
});

test('a full queue does not wait any longer', async () => {
  await server.close();
  server = await startServer({ port: 0, queueSeconds: 60 });
  const people = await Promise.all(['Ada', 'Ben', 'Cleo', 'Dev', 'Eva', 'Finn'].map((name) => connect(name)));
  for (const p of people) p.send({ t: 'quick' });
  await Promise.all(people.map((p) => p.roomIs('playing', (r) => r.state === 'match', 2000)));
  expect(new Set(people.map((p) => p.room.code)).size).toBe(1);
  expect(people[0].room.seats.every((s) => !s!.bot)).toBe(true);
});

test('after full time a rematch starts when everyone wants one', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  guest.send({ t: 'ready', ready: true });
  await host.roomIs('ready', (r) => r.seats[guest.room.you]?.ready === true);
  host.send({ t: 'start' });
  await host.until('playing', () => host.snapshots.at(-1)?.phase === 'playing');
  server.lobby.rooms.get(host.room.code)!.match!.clock = 0.05;
  server.lobby.rooms.get(host.room.code)!.match!.score = [2, 1];
  await guest.roomIs('results', (r) => r.state === 'results');
  expect(guest.messages.some((m) => m.t === 'stats')).toBe(true);
  await guest.until('the winner', () => guest.snapshots.at(-1)!.winner === 0);
  host.send({ t: 'ready', ready: true });
  guest.send({ t: 'ready', ready: true });
  await guest.roomIs('second match', (r) => r.state === 'match' && r.round === 2);
  await guest.until('fresh score', () => guest.snapshots.at(-1)!.score.join() === '0,0');
});

test('an online match counts once, and each person in it as one who joined', async () => {
  const [host, guest] = await roomWith('Ada', 'Ben');
  guest.send({ t: 'ready', ready: true });
  await host.roomIs('ready', (r) => r.seats[guest.room.you]?.ready === true);
  expect(await counted()).toEqual({});
  host.send({ t: 'start' });
  await host.until('playing', () => host.snapshots.at(-1)?.phase === 'playing');
  expect(await counted()).toEqual({ onlineStarted: 1, onlineJoins: 2 });

  // Losing the connection and coming back is not another one.
  guest.socket.terminate();
  const back = await connect('Ben', guest.token);
  await back.roomIs('back', (r) => r.state === 'match');
  server.lobby.rooms.get(host.room.code)!.match!.clock = 0.05;
  server.lobby.rooms.get(host.room.code)!.match!.score = [2, 1];
  await host.roomIs('results', (r) => r.state === 'results');
  expect(await counted()).toEqual({ onlineStarted: 1, onlineJoins: 2, onlineFinished: 1 });
});

test('people who do not want to be counted are not, and neither are matches with nobody else in them', async () => {
  const quiet = await connect('Ada', undefined, '', true);
  quiet.send({ t: 'quick' });
  await quiet.roomIs('waiting', (r) => r.state === 'lobby');
  quiet.send({ t: 'start' });
  await quiet.roomIs('playing', (r) => r.state === 'match');
  expect(await counted()).toEqual({});
  const other = await connect('Ben');
  other.send({ t: 'quick' });
  await other.roomIs('playing too', (r) => r.state === 'match');
  expect(await counted()).toEqual({ onlineStarted: 1, onlineJoins: 1 });
});

test('browsers can report what only they know, and nothing else', async () => {
  expect(await report('visitors,newVisitors')).toBe(204);
  expect(await report('visitors,visitors')).toBe(204);
  expect(await report('onlineStarted')).toBe(400); // the server sees that for itself
  expect(await report('visitors,__proto__')).toBe(400);
  expect(await report('')).toBe(400);
  expect(await report('visitors,'.repeat(500))).toBe(413);
  expect(await counted()).toEqual({ visitors: 2, newVisitors: 1 });
});

test('other websites cannot report anything, and nobody can report without end', async () => {
  await server.close();
  server = await startServer({ port: 0, allowedOrigins: ['https://good.example'], maxPerAddress: 2 });
  expect(await report('visitors', { origin: 'https://evil.example' })).toBe(403);
  const answers = [];
  for (let i = 0; i < 12; i++) answers.push(await report('visitors', { origin: 'https://good.example' }));
  expect(answers.filter((a) => a === 204)).toHaveLength(10);
  expect(answers.at(-1)).toBe(429);
  expect(await counted()).toEqual({ visitors: 10 });
});

test('a full server says so instead of leaving people hanging', async () => {
  await server.close();
  server = await startServer({ port: 0, maxPlayers: 1 });
  await connect('Ada');
  const late = new TestClient(new WebSocket(`ws://localhost:${server.port}`));
  clients.push(late);
  await late.until('told', () => errorOf(late) === 'busy');
});

test('one website can be allowed and others kept out', async () => {
  await server.close();
  server = await startServer({ port: 0, allowedOrigins: ['https://good.example'] });
  const attempt = (origin: string) =>
    new Promise((resolve) => {
      const socket = new WebSocket(`ws://localhost:${server.port}`, { origin });
      socket.on('open', () => (socket.terminate(), resolve('in')));
      socket.on('error', () => resolve('out'));
    });
  expect(await attempt('https://good.example')).toBe('in');
  expect(await attempt('https://evil.example')).toBe('out');
});

test('an outdated client is told to reload', async () => {
  const old = new TestClient(new WebSocket(`ws://localhost:${server.port}`));
  clients.push(old);
  await new Promise((resolve) => old.socket.once('open', resolve));
  old.send({ t: 'hello', v: PROTOCOL - 1, name: 'Old', look: 0 });
  await old.until('told off', () => errorOf(old) === 'version');
});

test('a busy server opens new rooms in a helper process, and everybody still finds each other', async () => {
  await server.close();
  // "Busy" from the start, so that everything new goes to the helper.
  server = await startServer({ port: 0, queueSeconds: 1, helpers: { max: 1, from: 0, entry: 'server/index.ts', execArgv: ['--import', 'tsx'] } });
  const status = async () => (await fetch(`http://localhost:${server.port}/status`)).json() as Promise<Status>;
  while ((await status()).load.length < 2) await new Promise((r) => setTimeout(r, 100));

  const host = await connect('Ada');
  host.send({ t: 'create' });
  await host.roomIs('open', (r) => r.state === 'lobby');
  expect(server.lobby.rooms.size).toBe(0); // it is not in this process
  const { code } = host.room;

  // A friend with the code is sent to the same process.
  const friend = await connect('Ben', undefined, `?room=${code}`);
  friend.send({ t: 'join', code });
  await friend.roomIs('joined', (r) => r.code === code);
  await host.roomIs('sees Ben', (r) => r.seats.some((s) => s?.name === 'Ben'));
  friend.send({ t: 'ready', ready: true });
  await host.roomIs('ready', (r) => r.seats[friend.room.you]?.ready === true);
  host.send({ t: 'start' });
  await friend.until('news from the match', () => friend.snapshots.length > 5);

  // So is somebody who lost the connection.
  const { you } = friend.room;
  friend.socket.terminate();
  const back = await connect('Ben', friend.token, `?room=${friend.token.split('.')[0]}`);
  await back.roomIs('the same seat', (r) => r.code === code && r.you === you);

  // Strangers who press Play meet there as well.
  const [a, b] = [await connect('Cleo'), await connect('Dev')];
  a.send({ t: 'quick' });
  await a.roomIs('queueing', (r) => r.isPublic);
  b.send({ t: 'quick' });
  await b.roomIs('in the same queue', (r) => r.code === a.room.code);
  await new Promise((r) => setTimeout(r, 1200));
  expect(await status()).toMatchObject({ players: 4, rooms: 2 });
  expect(await counted()).toEqual({ onlineStarted: 2, onlineJoins: 4 });
}, 20_000);
