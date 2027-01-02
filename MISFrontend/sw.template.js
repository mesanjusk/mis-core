// Keeps MIS itself on the device, so that it opens without internet. What MIS
// shows is kept apart from this, in src/offline.
//
// vite.config.js fills in the two values below and writes the result as /sw.js.
const VERSION = '__VERSION__';
const FILES = __FILES__;

const CURRENT = `mis-${VERSION}`;
const FONTS = 'mis-fonts';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

async function fetchFile(cache, url) {
  // A file with the same name has the same content: take it from the last version.
  const have = url.startsWith('/assets/') && await caches.match(url);
  const answer = have || await fetch(url, { cache: url.startsWith('/assets/') ? 'default' : 'reload' });
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  await cache.put(url, answer);
}

// All files or none: until every one is here, the last complete version stays.
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CURRENT);
    const left = ['/index.html', ...FILES];
    const worker = async () => { while (left.length) await fetchFile(cache, left.shift()); };
    await Promise.all(Array.from({ length: 6 }, worker));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    // A tab that is still open may need a page of the version before this one.
    const before = names.filter(name => name.startsWith('mis-') && name !== CURRENT && name !== FONTS).pop();
    await Promise.all(names.filter(name => ![CURRENT, FONTS, before].includes(name)).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function openPage(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const page = await (await caches.open(CURRENT)).match('/index.html');
    if (page) return page;
    throw error;
  }
}

async function font(request) {
  const cache = await caches.open(FONTS);
  const have = await cache.match(request);
  if (have) return have;
  const answer = await fetch(request);
  if (answer.ok || answer.type === 'opaque') await cache.put(request, answer.clone());
  return answer;
}

// Anything not answered here, the server of MIS above all, goes its normal way.
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (FONT_HOSTS.includes(url.hostname)) event.respondWith(font(request));
  else if (url.origin !== self.location.origin) return;
  else if (request.mode === 'navigate') event.respondWith(openPage(request));
  else if (FILES.includes(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.match(url.pathname).then(have => have || fetch(request)));
  }
});

self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || 'Notification';
  const options = {
    body: data.body || 'You have a new notification.',
    icon: '/icon.svg',
    badge: '/icon.svg',
    data: data.url || '/' 
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(windowClients => {
        for (const client of windowClients) {
          if (client.url.includes(url) && 'focus' in client) {
            return client.focus();
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(url);
        }
      })
  );
});
