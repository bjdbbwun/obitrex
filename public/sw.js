// The app shell, so the page opens with no connection at all.
//
// Only same-origin GETs are cached, and /api/ is never served from the cache:
// a stale verdict would be worse than no verdict. Navigations go to the network
// first and fall back to the cached shell; built assets are cache-first because
// their names change when they change.

const CACHE = 'sussbury-shell-v1';
// Where a shared picture waits for the page to pick it up. The share sheet posts
// to /share, the worker keeps the picture here, and the page reads it once and
// deletes it. Nothing leaves the device at this step.
const SHARE_CACHE = 'sussbury-share-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
    ).then(() => self.clients.claim()),
  );
});

// A shared picture arrives as a POST to /share. It is kept in a cache the page
// reads once, and the person is sent to the share screen with the picture waiting
// there: a phone's share sheet cannot hand a file to a page in the URL.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method === 'POST' && new URL(request.url).pathname === '/share') {
    event.respondWith(
      (async () => {
        try {
          const form = await request.formData();
          const cache = await caches.open(SHARE_CACHE);
          const fields = {
            title: String(form.get('title') ?? ''),
            text: String(form.get('text') ?? ''),
            url: String(form.get('url') ?? ''),
            at: Date.now(),
            hasImage: false,
          };
          const file = form.get('image');
          if (file && typeof file !== 'string' && file.size > 0) {
            await cache.put(
              '/shared-image',
              new Response(file, {
                headers: {
                  'Content-Type': file.type || 'application/octet-stream',
                  'X-File-Name': encodeURIComponent(file.name || 'shared-image'),
                },
              }),
            );
            fields.hasImage = true;
          }
          await cache.put('/shared-fields', new Response(JSON.stringify(fields), {
            headers: { 'Content-Type': 'application/json' },
          }));
          return Response.redirect('/share?shared=1', 303);
        } catch {
          return Response.redirect('/share?shared=0', 303);
        }
      })(),
    );
    return;
  }
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // The two Plex faces come from Google Fonts. They are cached like the rest,
  // so an offline screen still renders in the right typeface.
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== self.location.origin && !isFont) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then((hit) => hit || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
