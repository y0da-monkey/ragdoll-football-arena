import { utcDay, type Counter, type Statistics } from '../../../shared/net/statistics.ts';
import { SERVER_HTTP } from '../net/address.ts';
import { h } from '../ui/dom.ts';
import { choice } from '../ui/menus.ts';

/** The statistics page: asks the server what it has counted and adds it up. What the numbers mean: docs/ANALYTICS.md. */

const RANGES: [number, string][] = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [Infinity, 'All']];
const DAY_MS = 86_400_000;

const page = document.querySelector('main')!;
const title = h('h1', {}, 'The game in numbers');
const news = h('p', { class: 'note', role: 'status' }, 'Asking the server. If it was asleep, that can take a minute…');
const numbers = h('div', { class: 'numbers' });
page.append(title, news, numbers);

try {
  const answer = await fetch(`${SERVER_HTTP}/stats`, { signal: AbortSignal.timeout(90_000) });
  if (!answer.ok) throw new Error(`The server said ${answer.status}`);
  const statistics: Statistics = await answer.json();
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  news.textContent = `As of ${time}. A visitor or player is one browser on one day. Days start at midnight UTC.`;
  if (!statistics.saved) {
    news.after(h('p', { class: 'warning' }, 'These numbers are not kept yet: they start again whenever the server restarts. docs/DEPLOYMENT.md says how to change that.'));
  }
  const show = (range: number) => numbers.replaceChildren(...tables(statistics, range));
  news.after(choice('Period', RANGES, 1, show));
  show(1);
} catch (error) {
  console.error(error);
  news.textContent = 'The server is not answering, so there are no numbers to show. Reload the page to try again.';
}

function tables({ days }: Statistics, range: number) {
  const since = Number.isFinite(range) ? new Date(Date.parse(utcDay()) - (range - 1) * DAY_MS).toISOString().slice(0, 10) : '';
  const rows = Object.entries(days).filter(([day]) => day >= since).sort(([a], [b]) => (a < b ? 1 : -1));
  if (!rows.length) return [h('p', {}, 'Nobody has been here in this period yet.')];

  const sum = (...what: Counter[]) => rows.reduce((total, [, day]) => total + what.reduce((n, key) => n + (day[key] ?? 0), 0), 0);
  const back = sum('players') - sum('newPlayers');
  const widest = Math.max(1, ...rows.flatMap(([, day]) => [day.visitors ?? 0, day.players ?? 0]));
  const bar = (n = 0, kind: string) => h('td', { class: `bar ${kind}` }, h('i', { style: `--share: ${n / widest}` }), h('span', {}, whole(n)));
  const pair = (all = 0, done = 0) => h('td', {}, all ? `${whole(all)} (${whole(done)})` : '0');

  return [
    group('On the website', [['Visitors', sum('visitors'), `${whole(sum('newVisitors'))} for the first time`]]),
    group('In the game', [
      ['Players', sum('players'), `${whole(sum('newPlayers'))} for the first time`],
      ['Returning players', back, `${whole(sum('cameBack'))} came back for the first time`],
      ['Game sessions', sum('sessions'), 'Visits with at least one match'],
      ['Matches played', sum('aiStarted', 'onlineStarted'), `${whole(sum('aiStarted'))} against AI, ${whole(sum('onlineStarted'))} online`],
      ['Matches completed', sum('aiFinished', 'onlineFinished'), `${whole(sum('aiFinished'))} against AI, ${whole(sum('onlineFinished'))} online`],
      ['Online matches joined', sum('onlineJoins'), 'Once per person and match'],
    ]),
    h('h2', {}, 'Day by day'),
    h(
      'div',
      { class: 'scroller' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, ...['Day', 'Visitors', 'Players', 'Sessions', 'Against AI (completed)', 'Online (completed)', 'Joined'].map((name) => h('th', { scope: 'col' }, name)))),
        h(
          'tbody',
          {},
          ...rows.map(([day, n]) =>
            h(
              'tr',
              {},
              h('th', { scope: 'row' }, new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })),
              bar(n.visitors, 'visitors'),
              bar(n.players, 'players'),
              h('td', {}, whole(n.sessions)),
              pair(n.aiStarted, n.aiFinished),
              pair(n.onlineStarted, n.onlineFinished),
              h('td', {}, whole(n.onlineJoins)),
            ),
          ),
        ),
      ),
    ),
  ];
}

function group(name: string, tiles: [string, number, string][]) {
  return h(
    'section',
    {},
    h('h2', {}, name),
    h('dl', {}, ...tiles.map(([label, value, note]) => h('div', {}, h('dt', {}, label), h('dd', {}, whole(value)), h('dd', { class: 'note' }, note)))),
  );
}

function whole(n = 0) {
  return n.toLocaleString('en');
}
