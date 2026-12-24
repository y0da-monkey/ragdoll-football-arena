import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Stats } from '../server/Stats.ts';
import { utcDay } from '../shared/net/statistics.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'stats-'));

test('counts add up per day and survive a restart', async () => {
  const file = join(folder(), 'stats.json');
  const before = new Stats(file);
  before.count('players');
  before.count('players');
  before.count('sessions');
  await before.save();

  const after = new Stats(file);
  after.count('players');
  expect(after.report).toEqual({ saved: true, days: { [utcDay()]: { players: 3, sessions: 1 } } });
});

test('counts are written down by themselves after a moment', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const file = join(folder(), 'stats.json');
  const stats = new Stats(file);
  stats.count('visitors');
  vi.advanceTimersByTime(10_000);
  vi.useRealTimers();
  await vi.waitFor(() => expect(readFileSync(file, 'utf8')).toContain('"visitors":1'));
});

test('a damaged file is put aside, not overwritten', () => {
  const place = folder();
  writeFileSync(join(place, 'stats.json'), '{"2026-12-24":{"play');
  const stats = new Stats(join(place, 'stats.json'));
  expect(stats.report).toEqual({ saved: true, days: {} });
  const spare = readdirSync(place).find((name) => name.includes('damaged'))!;
  expect(readFileSync(join(place, spare), 'utf8')).toBe('{"2026-12-24":{"play');
});

test('without a place to keep them it still counts, and says that nothing is saved', () => {
  const complaint = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const stats of [new Stats(), new Stats('/no/such/folder/stats.json')]) {
    stats.count('sessions');
    expect(stats.report).toEqual({ saved: false, days: { [utcDay()]: { sessions: 1 } } });
  }
  expect(complaint).toHaveBeenCalledTimes(1);
});

describe('what a browser reports', () => {
  let storage: Map<string, string>;
  let sent: string[];

  /** Open the website on a certain day. What the browser has stored stays from one time to the next. */
  async function open(day: string, browser: object = {}) {
    vi.setSystemTime(`${day}T12:00:00Z`);
    vi.resetModules(); // a page load starts from scratch
    vi.stubGlobal('navigator', browser);
    const analytics = await import('../client/src/analytics.ts');
    analytics.countVisit();
    return analytics;
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    storage = new Map();
    sent = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) });
    vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => (sent.push(body), new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const reports = async () => {
    await vi.advanceTimersByTimeAsync(0);
    return sent.splice(0);
  };

  test('one visitor a day, however often the page gets loaded', async () => {
    await open('2026-12-24');
    expect(await reports()).toEqual(['visitors,newVisitors']);
    await open('2026-12-24');
    expect(await reports()).toEqual([]);
    await open('2026-12-25');
    expect(await reports()).toEqual(['visitors']);
  });

  test('visitors only become players with their first match, and return on a later day', async () => {
    let page = await open('2026-12-24');
    await reports();
    page.countStart(false);
    page.countFinish(false);
    page.countStart(false);
    expect(await reports()).toEqual(['players,newPlayers,sessions,aiStarted', 'aiFinished', 'aiStarted']);
    page = await open('2026-12-24');
    page.countStart(true); // the server counts online matches itself
    page.countFinish(true);
    expect(await reports()).toEqual(['sessions']);
    page = await open('2026-12-26');
    page.countStart(false);
    expect(await reports()).toEqual(['visitors', 'players,cameBack,sessions,aiStarted']);
    page = await open('2026-12-27');
    page.countStart(false);
    expect(await reports()).toEqual(['visitors', 'players,sessions,aiStarted']);
  });

  test('nothing at all from people who do not want to be counted', async () => {
    for (const browser of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
      const page = await open('2026-12-24', browser);
      page.countStart(false);
      expect(page.mayCount()).toBe(false);
    }
    storage.set('ragdoll-football-arena', '{"counted":false}');
    (await open('2026-12-24')).countStart(false);
    expect(await reports()).toEqual([]);
    expect([...storage.keys()]).toEqual(['ragdoll-football-arena']);
  });

  test('a browser that cannot remember anything is never counted as a new person', async () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    (await open('2026-12-24')).countStart(false);
    expect(await reports()).toEqual(['sessions,aiStarted']);
  });

  test('a server that was asleep gets told again', async () => {
    let awake = false;
    vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
      if (!awake) throw new TypeError('Failed to fetch');
      sent.push(body);
      return new Response(null, { status: 204 });
    });
    await open('2026-12-24');
    expect(await reports()).toEqual([]);
    awake = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await reports()).toEqual(['visitors,newVisitors']);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(await reports()).toEqual([]);
  });
});
