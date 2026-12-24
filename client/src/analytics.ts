import { utcDay, type BrowserCounter } from '../../shared/net/statistics.ts';
import { SERVER_HTTP } from './net/address.ts';
import { settings } from './settings.ts';

/**
 * Counts how often the website is visited and the game is played, without knowing by whom.
 *
 * To count a browser once a day, somebody has to remember that it was counted already. That is the browser
 * itself: it keeps the last day and how many days there were. Neither leaves the browser. The server only
 * hears "one more visitor" or "one more player who came back". See docs/ANALYTICS.md.
 */

const KEY = 'ragdoll-football-days';
/** Seconds to wait before each try. A server that was asleep takes a while to wake up. */
const TRIES = [0, 5, 20, 60];
/** Belongs to the website, not to a person, and everybody can see it in the page. Empty until it is set up. */
const CLOUDFLARE_TOKEN: string | undefined = import.meta.env.VITE_CLOUDFLARE_TOKEN;

let playing = false;

/** Leaves out everyone who switched it off, here or in their browser for all websites. */
export const mayCount = () =>
  settings.counted && navigator.doNotTrack !== '1' && !(navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl;

/** The page was opened. */
export function countVisit() {
  if (!mayCount()) return;
  const day = dayNumber('seen');
  void report(day > 0 && 'visitors', day === 1 && 'newVisitors');
  if (CLOUDFLARE_TOKEN) addCloudflare(CLOUDFLARE_TOKEN);
}

/** Somebody at this screen starts to play. Online matches as such are counted by the server. */
export function countStart(online: boolean) {
  if (!mayCount()) return;
  const day = dayNumber('played');
  void report(day > 0 && 'players', day === 1 && 'newPlayers', day === 2 && 'cameBack', !playing && 'sessions', !online && 'aiStarted');
  playing = true;
}

/** The match they played went on until full time. */
export function countFinish(online: boolean) {
  if (mayCount()) void report(!online && 'aiFinished');
}

/** The how-manieth day this is on which the browser does something, or 0 if today is counted already. */
function dayNumber(what: 'seen' | 'played'): number {
  try {
    const days = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const { last, count } = days[what] ?? { last: '', count: 0 };
    if (last === utcDay()) return 0;
    days[what] = { last: utcDay(), count: count + 1 };
    localStorage.setItem(KEY, JSON.stringify(days));
    return count + 1;
  } catch {
    return 0; // it cannot remember anything, so it would look like somebody new every time
  }
}

async function report(...names: (BrowserCounter | false)[]) {
  const body = names.filter(Boolean).join(',');
  if (!body || !SERVER_HTTP) return;
  // shortcut: what cannot be delivered while the page is open is lost. Store it if the numbers ever have to be exact.
  for (const wait of TRIES) {
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    try {
      // `keepalive` lets it arrive even if the page gets closed at this moment.
      const { status } = await fetch(`${SERVER_HTTP}/count`, { method: 'POST', body, keepalive: true });
      if (status < 500) return;
    } catch {
      // Offline, or the server is not awake yet.
    }
  }
}

/** Cloudflare counts visits and page views of the website. It uses no cookies and stores nothing in the browser. */
function addCloudflare(token: string) {
  const script = document.createElement('script');
  script.type = 'module';
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.dataset.cfBeacon = JSON.stringify({ token, spa: false });
  document.head.append(script);
}
