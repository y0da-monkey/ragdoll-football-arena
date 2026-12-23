/**
 * Keeps a copy of the game in the browser, so that it opens without an internet connection after the
 * first visit. The page itself is always fetched fresh when there is a connection, so updates arrive
 * straight away; files in assets/ have a new name whenever they change, so stored ones never go stale.
 */
const CACHE = `ragdoll-${new URL(location).searchParams.get('v')}`;
/** Some hosts mark files as varying by request header. Ours never do, so a stored copy always fits. */
const ANY = { ignoreVary: true, ignoreSearch: true };

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(storeEverything());
});

self.addEventListener('activate', (event) => event.waitUntil(dropOldVersions().then(() => self.clients.claim())));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(url.pathname.includes('/assets/') ? storedFirst(request) : freshFirst(request));
});

async function storeEverything() {
  const cache = await caches.open(CACHE);
  const page = await (await fetch('./')).text();
  const files = [...page.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
  const fonts = [];
  for (const sheet of files.filter((f) => f.endsWith('.css'))) {
    const css = await (await fetch(sheet)).text();
    for (const m of css.matchAll(/url\(([^)]+\.woff2)\)/g)) fonts.push(new URL(m[1], new URL(sheet, location)).href);
  }
  await cache.addAll(['./', ...files, ...fonts]);
}

async function dropOldVersions() {
  for (const name of await caches.keys()) if (name.startsWith('ragdoll-') && name !== CACHE) await caches.delete(name);
}

async function storedFirst(request) {
  return (await caches.match(request, ANY)) ?? fetch(request);
}

async function freshFirst(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const stored = await caches.match(request, ANY);
    if (stored) return stored;
    throw error;
  }
}
