/**
 * Checks the published game over the real internet: `npx tsx tests/browser/live.ts`.
 *
 * Two browsers open the website, press Play, and have to end up in the same match on the real server.
 * On GitHub it runs from the Actions tab: "Check the live game". Results show up as notices there.
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import type { App } from '../../client/src/App.ts';
import type { OnlineSession } from '../../client/src/net/OnlineSession.ts';

declare const app: App; // the game puts itself on `window`

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function pressPlay() {
  const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  await page.addInitScript(() => localStorage.setItem('ragdoll-football-arena', '{"counted":false}')); // a test is not a visitor
  await page.goto(process.env.GAME ?? 'https://y0da-monkey.github.io/ragdoll-football-arena/');
  await page.waitForFunction(() => 'app' in window);
  await page.evaluate(() => (app.world.stage.render = () => {})); // no graphics card here, so do not draw
  await page.locator('button:text-is("Play")').click();
  return page;
}

const look = async (page: Awaited<ReturnType<typeof pressPlay>>) =>
  page.evaluate(() => {
    const session = app.game.session as OnlineSession;
    const { net } = app as unknown as { net: { room: { code: string } | null } };
    return { code: net.room?.code, id: session.localId, ping: session.ping, clock: session.match.clock, spots: session.match.players.map((p) => ({ ...p.pos })) };
  });

try {
  const pages = [await pressPlay(), await pressPlay()];
  await Promise.all(pages.map((p) => p.waitForFunction(() => app.game.session.localId !== null, null, { timeout: 60_000 })));
  await Promise.all(pages.map((p) => p.waitForFunction(() => app.game.session.match.phase === 'playing', null, { timeout: 30_000 })));
  await pages[0].keyboard.down('KeyW');
  await pages[0].waitForTimeout(1500);
  await pages[0].keyboard.up('KeyW');
  await pages[0].waitForTimeout(4000);

  const [a, b] = await Promise.all(pages.map(look));
  assert.ok(a.code, 'the first browser should be in an online match, not against AI');
  assert.equal(a.code, b.code, 'both should be in the same match');
  assert.notEqual(a.id, b.id);
  assert.ok(Math.abs(a.clock - b.clock) < 1, `clocks should agree: ${a.clock} and ${b.clock}`);
  const apart = Math.hypot(a.spots[a.id].x - b.spots[a.id].x, a.spots[a.id].z - b.spots[a.id].z);
  assert.ok(apart < 1.5, `both should see the first player in the same place, but they are ${apart.toFixed(1)} m apart`);

  // Shots by others arrive late. The ball has to fly to where it is by now, not jump there.
  const fastest = await pages[0].evaluate(
    () =>
      new Promise<number>((resolve) => {
        const { view, session } = app.game;
        const end = performance.now() + 25_000;
        let last = { x: 0, y: 0, z: 0, at: 0 };
        let top = 0;
        const timer = setInterval(() => {
          const now = { ...view.ball.pos, at: performance.now() };
          if (session.match.phase !== 'playing') last.at = 0;
          else if (now.at - last.at < 50) return;
          else if (last.at) top = Math.max(top, Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z) / ((now.at - last.at) / 1000));
          if (session.match.phase === 'playing') last = now;
          if (now.at < end) return;
          clearInterval(timer);
          resolve(top);
        }, 10);
      }),
  );
  assert.ok(fastest < 75, `the ball seemed to move at ${fastest.toFixed(0)} m/s, so it must have jumped`);
  const ping = `Ping ${Math.round(a.ping)} and ${Math.round(b.ping)} ms`;
  console.log(`::notice title=Live game works::Two browsers met in match ${a.code}. ${ping}, their views are ${apart.toFixed(2)} m apart. In 25 seconds the ball never looked faster than ${fastest.toFixed(0)} m/s.`);
} finally {
  await browser.close();
}
