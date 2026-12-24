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
  console.log(`::notice title=Live game works::Two browsers met in match ${a.code}. Ping ${Math.round(a.ping)} and ${Math.round(b.ping)} ms, their views are ${apart.toFixed(2)} m apart.`);
} finally {
  await browser.close();
}
