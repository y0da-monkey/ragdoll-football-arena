/**
 * Plays the real, built game in real browsers against the real server: `npm run test:browser`.
 *
 * Six separate browser sessions join one room, play, drop out and come back. The unit tests cover the
 * rules; this checks that everything still works once it is put together.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright';
import { build, preview } from 'vite';
import type { App } from '../../client/src/App.ts';
import type { OnlineSession } from '../../client/src/net/OnlineSession.ts';
import { startServer } from '../../server/server.ts';
import { utcDay, type Statistics } from '../../shared/net/statistics.ts';

declare const app: App; // the game puts itself on `window`

const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });

const server = await startServer({ port: 0, reconnectSeconds: 20, resultSeconds: 60, queueSeconds: 8 });
process.env.VITE_SERVER_URL = `ws://localhost:${server.port}`;
const outDir = `${process.cwd()}/${OUT}/site`;
await build({ root: 'client', logLevel: 'error', build: { outDir, emptyOutDir: true } });
const site = await preview({ root: 'client', build: { outDir }, preview: { port: 0 }, logLevel: 'error' });
const url = site.resolvedUrls!.local[0];

const browser: Browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const problems: string[] = [];

/** Open the game in a browser session of its own. Without a graphics card drawing is slow, so it only happens for pictures. */
async function open(path = '', viewport = { width: 960, height: 540 }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(url + path);
  await page.waitForFunction(() => 'app' in window);
  await page.evaluate(() => {
    const stage = app.world.stage;
    Object.assign(window, { draw: stage.render.bind(stage) });
    stage.render = () => {};
  });
  return page;
}

async function picture(page: Page, name: string) {
  await page.evaluate(() => (window as unknown as { draw(): void }).draw());
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

const button = (page: Page, text: string) => page.locator(`button:visible:text-is("${text}")`).last();
const phase = (page: Page, wanted: string) =>
  page.waitForFunction((w) => app.game.session.match.phase === w, wanted, { timeout: 30_000 });
const look = (page: Page) =>
  page.evaluate(() => {
    const session = app.game.session as OnlineSession;
    const { match, localId, players } = session;
    return {
      id: localId, clock: match.clock, phaseTime: match.phaseTime, score: match.score.join('-'), phase: match.phase, ping: session.ping,
      names: players.map((p) => p.name), me: { ...match.players[localId].pos }, state: match.players[localId].state,
    };
  });

async function step(name: string, run: () => Promise<void>) {
  const start = Date.now();
  await run();
  assert.deepEqual(problems, [], `errors in the browser console during "${name}"`);
  console.log(`  ok  ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
}

try {
  await step('smooth: nothing is made ready in the middle of a match, and the picture stays light', async () => {
    const page = await open('', { width: 320, height: 180 });
    const made = () =>
      page.evaluate(() => {
        const { memory, programs } = app.world.stage.renderer.info;
        return { shaders: programs!.length, textures: memory.textures, shapes: memory.geometries };
      });
    const play = (seconds: number) =>
      page.evaluate((ticks) => {
        for (let i = 0; i < ticks; i++) {
          app.advance(1 / 60);
          if (i % 12 === 0) app.world.stage.render();
        }
      }, seconds * 60);
    await page.evaluate(() => {
      app.manual = true;
      delete (app.world.stage as { render?: unknown }).render; // this one is about drawing, so really draw
      app.startOffline();
    });
    await play(0.2);
    const ready = await made();
    await play(3.5); // the countdown is over
    await page.evaluate(() => {
      const { ball } = app.game.session.match;
      ball.place(18.5, 0);
      ball.launch({ x: 25, y: 0, z: 0 });
    });
    await play(1);
    assert.equal(await page.evaluate(() => app.game.session.match.score[0]), 1, 'the shot goes in');
    await play(18); // celebration, the next kick-off, tackles and shots by the AI
    assert.deepEqual(await made(), ready, 'the first kick, fall or goal would hold up the picture');
    const { calls, triangles } = await page.evaluate(() => app.world.stage.renderer.info.render);
    assert.ok(calls <= 130, `${calls} draw calls`);
    assert.ok(triangles <= 330_000, `${triangles} triangles`);
    await page.close();
  });

  const solo = await open();

  await step('offline: start from the menu, run, shoot, pause and resume', async () => {
    await picture(solo, 'menu');
    await button(solo, 'Play against AI').click();
    await button(solo, 'Start match').click();
    await phase(solo, 'playing');
    const from = await look(solo);
    await solo.keyboard.down('KeyW');
    await solo.waitForTimeout(700);
    await solo.keyboard.up('KeyW');
    const to = await look(solo);
    assert.ok(Math.hypot(to.me.x - from.me.x, to.me.z - from.me.z) > 2, 'W should make the player run');
    await picture(solo, 'offline');
    await solo.evaluate(() => app.input.onPause());
    const paused = await look(solo);
    await solo.waitForTimeout(500);
    assert.equal((await look(solo)).phaseTime, paused.phaseTime, 'time should stand still while paused');
    await button(solo, 'Resume').click();
    await solo.waitForTimeout(400);
    assert.notEqual((await look(solo)).phaseTime, paused.phaseTime, 'time should run again after resuming');
  });

  await step('sound: kicks can be heard, and nothing hums or hisses in between', async () => {
    const [, idle, kick] = await solo.evaluate(async () => {
      const { ctx, master } = app.sound as unknown as { ctx: AudioContext; master: GainNode };
      const meter = ctx.createAnalyser();
      meter.fftSize = 16384; // a third of a second, so that a slow test machine misses nothing
      master.connect(meter);
      const wave = new Float32Array(meter.fftSize);
      const loudest: number[] = [];
      app.game.paused = true;
      // Let everything ring out, listen to the silence, then to a kick.
      for (const [seconds, power] of [[1.5, 0], [1, 0], [0.3, 1]]) {
        let peak = 0;
        if (power) app.sound.kick(power);
        for (const end = ctx.currentTime + seconds; ctx.currentTime < end; await new Promise((r) => setTimeout(r, 10))) {
          meter.getFloatTimeDomainData(wave);
          for (const v of wave) peak = Math.max(peak, Math.abs(v));
        }
        loudest.push(peak);
      }
      app.game.paused = false;
      return loudest;
    });
    assert.ok(idle < 0.001, `silence expected between sounds, heard ${idle.toFixed(3)}`);
    assert.ok(kick > 0.05, `a kick should be audible, heard ${kick.toFixed(3)}`);
  });

  await step('offline: a match against AI reaches full time and offers a rematch', async () => {
    await solo.evaluate(() => (app.game.session.match.clock = 0.5));
    await solo.evaluate(() => (app.game.session.match.score = [2, 1]));
    await button(solo, 'Rematch').waitFor({ timeout: 15_000 });
    await picture(solo, 'results');
    await button(solo, 'Return to menu').click();
    await button(solo, 'Play').waitFor();
  });

  await step('statistics: a visitor, a player, a match and a second visit are told apart', async () => {
    const counted = async () => {
      const { days }: Statistics = await (await fetch(`http://localhost:${server.port}/stats`)).json();
      return { ...days[utcDay()] };
    };
    const before = await counted();
    /** What has been added since `before`. Reports take a moment to arrive. */
    const added = async (expected: object) => {
      let news = {};
      for (let i = 0; i < 40; i++) {
        news = Object.fromEntries(Object.entries(await counted()).map(([k, n]) => [k, n - (before[k as keyof typeof before] ?? 0)]).filter(([, n]) => n));
        if (JSON.stringify(Object.entries(news).sort()) === JSON.stringify(Object.entries(expected).sort())) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.deepEqual(news, expected);
    };
    const page = await open();
    await added({ visitors: 1, newVisitors: 1 });
    const playToTheEnd = async () => {
      await page.evaluate(() => app.startOffline());
      await phase(page, 'playing');
      await page.evaluate(() => Object.assign(app.game.session.match, { clock: 0.05, score: [2, 1] }));
      await phase(page, 'ended');
    };
    await playToTheEnd();
    const once = { visitors: 1, newVisitors: 1, players: 1, newPlayers: 1, sessions: 1, aiStarted: 1, aiFinished: 1 };
    await added(once);
    await page.reload();
    await page.waitForFunction(() => 'app' in window);
    await playToTheEnd(); // the same person, so only the session and the match are new
    await added({ ...once, sessions: 2, aiStarted: 2, aiFinished: 2 });

    // Somebody who switched it off in the settings leaves no trace.
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await button(page, 'Settings').click();
    await added({ ...once, visitors: 2, newVisitors: 2, sessions: 2, aiStarted: 2, aiFinished: 2 });
    await page.locator('label:has-text("Count me in the statistics") input').click();
    await button(page, 'Back').click();
    await playToTheEnd();
    await page.waitForTimeout(500);
    await added({ ...once, visitors: 2, newVisitors: 2, sessions: 2, aiStarted: 2, aiFinished: 2 });

    // The page that shows it all.
    const { visitors, players } = await counted();
    await page.goto(`${url}stats.html`);
    const tile = (name: string) => page.locator('dl > div', { has: page.locator(`dt:text-is("${name}")`) }).locator('dd').first().innerText();
    await page.locator('dl').first().waitFor();
    assert.deepEqual([await tile('Visitors'), await tile('Players')], [String(visitors), String(players)]);
    await page.screenshot({ path: `${OUT}/statistics.png` });
    await page.close();
  });

  await step('offline: after one visit the game opens without internet', async () => {
    await solo.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await solo.context().setOffline(true);
    await solo.reload();
    await solo.waitForFunction(() => 'app' in window);
    await button(solo, 'Play').click(); // looks for people, cannot reach the server, and starts against AI
    await solo.locator('.feed', { hasText: 'against AI' }).waitFor();
    await phase(solo, 'playing');
    problems.length = 0; // the browser reports the failed connection, as it should
  });
  await solo.context().close();

  // ---- Six people, one room ------------------------------------------------------------------

  const names = ['Ada', 'Ben', 'Cleo', 'Dev', 'Eva', 'Finn'];
  const pages: Page[] = [];

  await step('online: six browsers meet in a private room', async () => {
    const host = await open();
    await button(host, 'Create private room').click();
    await host.locator('input[type=text]').fill(names[0]);
    await button(host, 'Continue').click();
    const code = await host.locator('output.code').textContent();
    pages.push(host);
    for (const name of names.slice(1)) {
      // Half of them follow the invite link, the others type in the code.
      const invited = pages.length % 2 === 1;
      const page = await open(invited ? `?room=${code}` : '', { width: 640, height: 360 });
      if (!invited) {
        await button(page, 'Join room').click();
        await page.locator('input.code').fill(code!);
      }
      await button(page, 'Join room').click();
      await page.locator('input[type=text]').fill(name);
      await button(page, 'Continue').click();
      await button(page, 'I am ready').click();
      pages.push(page);
    }
    await button(host, 'Start match').waitFor();
    await picture(host, 'lobby');
  });

  await step('online: the match starts for everyone, with the same players', async () => {
    await button(pages[0], 'Start match').click();
    await Promise.all(pages.map((p) => phase(p, 'playing')));
    const views = await Promise.all(pages.map(look));
    for (const v of views) assert.deepEqual([...v.names].sort(), [...names].sort());
    assert.deepEqual(views.map((v) => v.id).sort(), [0, 1, 2, 3, 4, 5]);
  });

  await step('online: everybody runs about at once and all screens agree', async () => {
    const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
    for (let round = 0; round < 8; round++) {
      const held = pages.map((_, i) => keys[(round + i) % 4]);
      await Promise.all(pages.map((p, i) => p.keyboard.down(held[i])));
      if (round % 3 === 0) await Promise.all(pages.map((p) => p.keyboard.press('KeyE')));
      await pages[0].waitForTimeout(500);
      await Promise.all(pages.map((p, i) => p.keyboard.up(held[i])));
    }
    const room = [...server.lobby.rooms.values()][0];
    // Nobody presses anything now, so within moments every screen should show what the server has.
    const compare = async (page: Page) => {
      const v = await look(page);
      const match = room.match!;
      const real = match.players[v.id];
      const off = Math.hypot(v.me.x - real.pos.x, v.me.z - real.pos.z);
      const same = v.score === match.score.join('-') && v.phase === match.phase && Math.abs(v.clock - match.clock) < 1 && off < 0.5;
      return { same, report: `${v.names[v.id]}: ${off.toFixed(2)} m off, ping ${Math.round(v.ping)} ms, ${v.phase}/${match.phase}, ${v.state}/${real.state}` };
    };
    for (const page of pages) {
      let result = await compare(page);
      for (let tries = 0; tries < 20 && !result.same; tries++) {
        await page.waitForTimeout(250);
        result = await compare(page);
      }
      assert.ok(result.same, result.report);
      console.log(`      ${result.report}`);
    }
    await picture(pages[0], 'online');
    await picture(pages[1], 'online-other-screen');
  });

  await step('online: a goal shows up on every screen', async () => {
    const room = [...server.lobby.rooms.values()][0];
    const before = room.match!.score[0];
    await Promise.all(pages.map((p) => phase(p, 'playing')));
    room.match!.ball.place(18.5, 0);
    room.match!.ball.touchedBy(0);
    room.match!.ball.launch({ x: 15, y: 0, z: 0 });
    await Promise.all(pages.map((p) => p.waitForFunction((n) => app.game.session.match.score[0] === n, before + 1, { timeout: 5000 })));
    await pages[0].locator('.shout svg[aria-label="Goal!"]').waitFor({ timeout: 4000 });
  });

  await step('online: a dropped connection is resumed, with AI filling in meanwhile', async () => {
    const [witness, dropper] = [pages[0], pages[2]];
    const seat = (await look(dropper)).id;
    // Like a Wi-Fi drop: nothing gets through any more, in either direction, and nobody says why.
    await dropper.evaluate(() => {
      const { socket } = (app as unknown as { net: { socket: WebSocket } }).net;
      socket.onmessage = null;
      socket.send = () => {};
    });
    const away = (id: number) => app.game.session.players[id].name.endsWith('(away)');
    await witness.waitForFunction(away, seat, { timeout: 15_000 });
    await witness.waitForFunction((id) => !app.game.session.players[id].name.endsWith('(away)'), seat, { timeout: 15_000 });
    assert.equal((await look(dropper)).id, seat);
  });

  await step('online: reloading the page puts you back in the match', async () => {
    const page = pages[3];
    const seat = (await look(page)).id;
    await page.reload();
    await page.waitForFunction(() => 'app' in window && app.game.session.localId !== null, null, { timeout: 20_000 });
    assert.equal((await look(page)).id, seat);
  });

  await step('online: leaving hands the player to the AI', async () => {
    const leaver = pages.pop()!;
    const seat = (await look(leaver)).id;
    await leaver.evaluate(() => app.input.onPause());
    await button(leaver, 'Leave match').click();
    await button(leaver, 'Play').waitFor();
    await pages[0].waitForFunction((id) => app.game.session.players[id].bot, seat, { timeout: 5000 });
  });

  await step('online: full time, results and a rematch', async () => {
    const room = [...server.lobby.rooms.values()][0];
    room.match!.clock = 0.3;
    room.match!.score = [3, 1];
    await Promise.all(pages.map((p) => button(p, 'Rematch').waitFor({ timeout: 20_000 })));
    await picture(pages[0], 'online-results');
    await Promise.all(pages.map((p) => button(p, 'Rematch').click()));
    await Promise.all(pages.map((p) => p.waitForFunction(() => app.game.session.match.score.join() === '0,0', null, { timeout: 15_000 })));
  });
  for (const p of pages) await p.context().close();

  await step('online: Play puts two strangers in the same queue and then in the same match', async () => {
    const [a, b] = [await open(), await open()];
    await button(a, 'Play').click();
    await a.getByText('You are the first one here').waitFor();
    await button(b, 'Play').click();
    await a.getByText('2 of 6 players').waitFor();
    await picture(a, 'queue');
    await Promise.all([a, b].map((p) => p.waitForFunction(() => app.game.session.localId !== null))); // the menu is gone
    const [one, two] = [await look(a), await look(b)];
    assert.notEqual(one.id, two.id);
    assert.equal(await a.evaluate(() => app.game.session.players.filter((p) => p.bot).length), 4);
    // Somebody who comes later drops straight into the match, in place of an AI player.
    const c = await open();
    await button(c, 'Play').click();
    await a.waitForFunction(() => app.game.session.players.filter((p) => p.bot).length === 3, null, { timeout: 5000 });
  });

  console.log(`\nAll browser tests passed. Pictures are in ${OUT}/.`);
} catch (error) {
  console.error('\nFAILED:', error, problems.length ? `\nBrowser console:\n${[...new Set(problems)].join('\n')}` : '');
  process.exitCode = 1;
} finally {
  await browser.close();
  await site.close();
  await server.close();
  process.exit();
}
