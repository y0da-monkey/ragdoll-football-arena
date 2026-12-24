import { beforeAll, expect, test } from 'vitest';
import { DT, KICK } from '../shared/tuning.ts';
import { Bots } from '../shared/ai/Bots.ts';
import { decodeInputs, encodeInputs, quantizeInput } from '../shared/net/inputs.ts';
import { Predictor } from '../shared/net/Predictor.ts';
import { decodeSnapshot, encodeSnapshot, loadSnapshot, stampSnapshot, takeSnapshot } from '../shared/net/snapshot.ts';
import { loadPhysics } from '../shared/sim/physics.ts';
import { Match } from '../shared/sim/Match.ts';
import { idleInput, type PlayerInput } from '../shared/sim/types.ts';

const EAST = Math.PI / 2;
beforeAll(loadPhysics);

const near = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('inputs survive the trip to the server', () => {
  const inputs: PlayerInput[] = [
    { moveX: 0.6, moveZ: -0.8, yaw: 2.1, pitch: -0.4, sprint: true, jump: false, shoot: true, pass: false, tackle: true },
    { ...idleInput(), yaw: -3.1, pass: true, jump: true },
  ];
  const { firstSeq, inputs: back } = decodeInputs(encodeInputs(70_000, inputs))!;
  expect(firstSeq).toBe(70_000);
  back.forEach((input, i) => {
    expect(input.moveX).toBeCloseTo(inputs[i].moveX, 1);
    expect(input.yaw).toBeCloseTo(inputs[i].yaw, 3);
    expect(input.pitch).toBeCloseTo(inputs[i].pitch, 3);
    for (const key of ['sprint', 'jump', 'shoot', 'pass', 'tackle'] as const) expect(input[key]).toBe(inputs[i][key]);
  });
});

test('broken or hostile input packets are refused', () => {
  const good = encodeInputs(1, [idleInput(), idleInput()]);
  expect(decodeInputs(good.slice(0, 9))).toBeNull(); // cut short
  expect(decodeInputs(new Uint8Array(3000))).toBeNull(); // far too long
  expect(decodeInputs(new Uint8Array(0))).toBeNull();
  const wild = encodeInputs(1, [{ ...idleInput(), moveX: 50, moveZ: NaN, yaw: Infinity }]);
  const [input] = decodeInputs(wild)!.inputs;
  expect(Math.hypot(input.moveX, input.moveZ)).toBeLessThanOrEqual(1.01); // no speed hacks
  expect(Number.isFinite(input.yaw)).toBe(true);
});

test('a snapshot carries the whole match in a few hundred bytes', () => {
  const match = new Match();
  const bots = new Bots(match, 'hard', 3);
  let biggest = 0;
  let limpSeen = 0;
  for (let t = 0; t < 60 * 40; t++) {
    bots.update([0, 1, 2, 3, 4, 5]);
    match.step();
    if (t % 7) continue;
    const s = takeSnapshot(match, t);
    const bytes = encodeSnapshot(s);
    stampSnapshot(bytes, 513, 4);
    biggest = Math.max(biggest, bytes.byteLength);
    const back = decodeSnapshot(bytes);
    expect(back.tick).toBe(t);
    expect(back.ack).toBe(513);
    expect(back.queued).toBe(4);
    expect(back.phase).toBe(match.phase);
    expect(back.score).toEqual(match.score);
    expect(back.clock).toBeCloseTo(match.clock, 1);
    expect(near(back.ball.pos, match.ball.pos)).toBeLessThan(0.01);
    expect(back.ball.owner).toBe(match.ball.owner);
    back.players.forEach((p, i) => {
      const real = match.players[i];
      expect(p.state).toBe(real.state);
      expect(near(p.pos, real.pos)).toBeLessThan(0.01);
      expect(near(p.vel, real.vel)).toBeLessThan(0.02);
      expect(p.limbs !== null).toBe(real.limp);
      if (!p.limbs) return;
      limpSeen++;
      real.ragdoll!.bodies.forEach((body, k) => {
        const [a, b] = [body.rotation(), p.limbs![k]];
        expect(Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)).toBeGreaterThan(0.9999);
      });
    });
  }
  expect(limpSeen).toBeGreaterThan(20);
  expect(biggest).toBeLessThan(520);
});

test('a client that loads a snapshot continues exactly like the server', () => {
  const server = new Match();
  server.startPlay();
  const client = new Match({ predicted: true });
  const drive = (p: Match['players'][number], t: number) => {
    p.input = quantizeInput({ ...idleInput(), moveX: Math.sin(t / 20), moveZ: Math.cos(t / 20), yaw: t / 30, sprint: t % 50 > 25, jump: t % 40 > 35 });
  };
  for (let t = 0; t < 90; t++) {
    server.players.forEach((p) => drive(p, t + p.id * 9));
    server.step();
  }
  loadSnapshot(client, decodeSnapshot(encodeSnapshot(takeSnapshot(server, 90))));
  for (let t = 90; t < 120; t++) {
    for (const m of [server, client]) {
      m.players.forEach((p) => drive(p, t + p.id * 9));
      m.step();
    }
  }
  server.players.forEach((p, i) => expect(near(p.pos, client.players[i].pos)).toBeLessThan(0.05));
  expect(near(server.ball.pos, client.ball.pos)).toBeLessThan(0.05);
});

/** A server and a predicting client joined by a wire that takes `delay` ticks each way. */
function connected(delay: number) {
  const server = new Match();
  server.startPlay();
  const predictor = new Predictor(0);
  const toServer: { at: number; seq: number; input: PlayerInput }[] = [];
  const toClient: { at: number; bytes: Uint8Array }[] = [];
  const queue: { seq: number; input: PlayerInput }[] = [];
  let tick = 0;
  let ack = 0;
  return {
    server,
    predictor,
    tick(input: PlayerInput) {
      tick++;
      while (toClient[0]?.at <= tick) predictor.receive(toClient.shift()!.bytes);
      const sent = predictor.step(input);
      toServer.push({ at: tick + delay, seq: sent.seq, input: sent.input });

      while (toServer[0]?.at <= tick) queue.push(toServer.shift()!);
      const next = queue.shift();
      if (next) {
        server.players[0].input = next.input;
        ack = next.seq;
      }
      server.step();
      if (tick % 3 === 0) {
        const bytes = encodeSnapshot(takeSnapshot(server, tick));
        stampSnapshot(bytes, ack, queue.length);
        toClient.push({ at: tick + delay, bytes });
      }
    },
  };
}

test('with 100 ms of lag, your own player still reacts on the very next tick', () => {
  const link = connected(3);
  for (let t = 0; t < 60; t++) link.tick(idleInput());
  const me = link.predictor.match.players[0];
  const from = me.pos.x;
  for (let t = 0; t < 3; t++) link.tick({ ...idleInput(), moveX: 1 });
  expect(me.pos.x - from).toBeGreaterThan(0.02);
});

test('prediction needs almost no correcting while running about', () => {
  const link = connected(4);
  link.server.players.slice(1).forEach((p, i) => p.place(-17 + i, 10, 0));
  link.server.ball.place(0, -11);
  let worst = 0;
  for (let t = 0; t < 600; t++) {
    link.tick({ ...idleInput(), moveX: Math.sin(t / 25), moveZ: Math.cos(t / 17), yaw: t / 40, sprint: t % 90 > 45, jump: t % 70 > 66 });
    if (t > 60) worst = Math.max(worst, link.predictor.lastCorrection);
  }
  expect(worst).toBeLessThan(0.12);
});

test('the ball stays glued to your feet online too, even with 130 ms of lag', () => {
  const link = connected(4);
  link.server.players.slice(1).forEach((p, i) => p.place(-17 + i, 10, 0));
  link.server.players[0].place(0, 0, EAST);
  link.server.ball.place(1, 0);
  const { players: [me], ball } = link.predictor.match;
  let furthest = 0;
  let nearest = 9;
  let worst = 0;
  for (let t = 0; t < 600; t++) {
    const a = Math.floor(t / 25) * 2.2; // a sharp turn every 0.4 s
    const home = Math.hypot(me.pos.x, me.pos.z) > 6;
    const x = home ? -me.pos.x : Math.sin(a);
    const z = home ? -me.pos.z : Math.cos(a);
    link.tick({ ...idleInput(), moveX: x, moveZ: z, yaw: a, sprint: t % 200 > 100 });
    if (t < 60) continue;
    const drawn = Math.hypot(ball.pos.x + ball.drawOffset.x - me.pos.x - me.drawOffset.x, ball.pos.z + ball.drawOffset.z - me.pos.z - me.drawOffset.z);
    furthest = Math.max(furthest, drawn);
    nearest = Math.min(nearest, drawn);
    worst = Math.max(worst, Math.hypot(ball.drawOffset.x, ball.drawOffset.z));
    expect(ball.owner).toBe(0);
  }
  expect(furthest).toBeLessThan(1.8);
  expect(nearest).toBeGreaterThan(0.65);
  expect(worst).toBeLessThan(0.15);
});

test('your own kick moves the ball at once, long before the server confirms it', () => {
  const link = connected(6);
  link.server.players.slice(1).forEach((p, i) => p.place(-17 + i, 10, 0));
  link.server.players[0].place(0, 0, EAST);
  link.server.ball.place(1, 0);
  for (let t = 0; t < 40; t++) link.tick({ ...idleInput(), yaw: EAST });
  const aim = { ...idleInput(), yaw: EAST, pitch: KICK.levelPitch };
  for (let t = 0; t < 20; t++) link.tick({ ...aim, shoot: true });
  link.tick(aim);
  link.tick(aim);
  expect(link.predictor.match.ball.vel.x).toBeGreaterThan(10);
  expect(link.server.ball.vel.x).toBeLessThan(5); // the server has not heard about it yet
  for (let t = 0; t < 20; t++) link.tick(aim);
  expect(link.server.ball.vel.x).toBeGreaterThan(8);
  expect(near(link.predictor.match.ball.pos, link.server.ball.pos)).toBeLessThan(17 * DT * 20);
});

test('other players glide across the screen, even with 100 ms of lag', () => {
  const link = connected(3);
  const bots = new Bots(link.server, 'normal', 5);
  const jumps: number[] = [];
  const last = new Map<number, { x: number; z: number; dx: number; dz: number }>();
  for (let t = 0; t < 60 * 45; t++) {
    link.tick(idleInput());
    bots.update([1, 2, 3, 4, 5]);
    if (link.server.phase !== 'playing' || t < 60) {
      last.clear(); // line-ups are supposed to be sudden
      continue;
    }
    link.predictor.match.players.slice(1).forEach((p) => {
      const x = p.pos.x + p.drawOffset.x;
      const z = p.pos.z + p.drawOffset.z;
      const before = last.get(p.id);
      const dx = before ? x - before.x : 0;
      const dz = before ? z - before.z : 0;
      if (before) jumps.push(Math.hypot(dx - before.dx, dz - before.dz) / DT);
      last.set(p.id, { x, z, dx, dz });
    });
  }
  jumps.sort((a, b) => a - b);
  // Sudden changes of speed in m/s. A sprinter braking hard makes about 1 per tick; 20 looks like teleporting.
  expect(jumps[Math.floor(jumps.length * 0.99)]).toBeLessThan(6);
});

test('the ball flies too, and never jumps, when somebody else kicks it 200 ms ago', () => {
  const link = connected(6);
  const bots = new Bots(link.server, 'normal', 1);
  const { match } = link.predictor;
  const drawn = (t: { pos: typeof match.ball.pos; drawOffset: typeof match.ball.pos }) => ({
    x: t.pos.x + t.drawOffset.x, y: t.pos.y + t.drawOffset.y, z: t.pos.z + t.drawOffset.z,
  });
  let last: ReturnType<typeof drawn> | null = null;
  let fastest = 0;
  let lineUps = 0;
  let phase = match.phase;
  for (let t = 0; t < 60 * 60; t++) {
    link.tick(idleInput());
    bots.update([1, 2, 3, 4, 5]);
    if (t === 60 * 30) link.server.ball.place(20, 0); // a goal, so that there is a line-up as well
    if (match.phase === 'kickoff' && phase !== 'kickoff') {
      // Being put in place for a kick-off is the one thing that is meant to be sudden.
      lineUps++;
      expect(near(drawn(match.ball), { x: 0, y: match.ball.pos.y, z: 0 })).toBeLessThan(0.05);
      match.players.forEach((p) => expect(near(drawn(p), p.pos)).toBeLessThan(0.05));
    }
    phase = match.phase;
    const now = drawn(match.ball);
    if (last && phase === 'playing' && t > 60) fastest = Math.max(fastest, near(now, last) / DT);
    last = phase === 'playing' ? now : null;
  }
  expect(lineUps).toBeGreaterThan(0);
  // The hardest shot flies at 32 m/s. Catching up may look faster for a moment, but 150 would be a jump of 2.5 m.
  expect(fastest).toBeLessThan(60);
});
