/// <reference lib="webworker" />
import { setCacheNameDetails } from 'workbox-core';
import { addPlugins, cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// A new name forces every file to be downloaded again: it heals a phone whose cache holds a web page saved as code
// (see below). Bump only to repair a bad cache; old ones are deleted on activate.
const PRECACHE_SUFFIX = 'v3';
setCacheNameDetails({ suffix: PRECACHE_SUFFIX });

// Never store a web page as a code file. During a deploy a missing file can be answered with index.html and a 200
// (older deployments still do), and a stored one breaks the app on that device for good: the page stays blank, with
// no code running to report it. Refusing it fails this install, so the working version stays until the next try.
addPlugins([
  {
    cacheWillUpdate: async ({ request, response }) => {
      const isHtml = (response.headers.get('content-type') ?? '').includes('text/html');
      const wantsHtml = new URL(request.url).pathname.endsWith('.html');
      return isHtml && !wantsHtml ? null : response;
    },
  },
]);

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// A new deploy installs and WAITS: the open tab keeps the version it loaded
// (its lazy chunks are still in the old precache) until the user taps
// Refresh in the update banner, which posts SKIP_WAITING (see
// src/app/registerServiceWorker.ts). clients.claim() only matters for the very
// first install, which has no previous worker to wait for.
//
// Bridge: pages and workers from before this protocol cannot tell a waiting
// worker to take over, so they would be stuck on the old version until every
// tab closes (days, for an installed phone app). A worker that finds no
// protocol marker therefore takes over at once, and leaves the marker for the
// next deploy, which waits for the banner as designed.
// Bumped to 3 with PRECACHE_SUFFIX: a blank page has no code to tap Refresh, so this one worker must take over by itself.
const PROTOCOL_CACHE = 'thera-sw-protocol-3';
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.has(PROTOCOL_CACHE).then((known) => {
      if (!known) return self.skipWaiting();
    })
  );
});
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => (name.includes('precache') && !name.endsWith(PRECACHE_SUFFIX)) || (name.startsWith('thera-sw-protocol') && name !== PROTOCOL_CACHE))
          .map((name) => caches.delete(name))
      );
      await Promise.all([self.clients.claim(), caches.open(PROTOCOL_CACHE)]);
    })()
  );
});

interface PushData {
  title: string;
  body: string;
  tag: string;
  url: string;
  /** Buzz again when a notification with the same tag is replaced (a burst of bookings becoming "3 new"). */
  renotify?: boolean;
}

self.addEventListener('push', (event) => {
  const data = (event.data?.json() ?? {}) as Partial<PushData>;
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'TheraNet', {
      body: data.body ?? '',
      tag: data.tag ?? 'thera-net',
      icon: '/icon-192.png?v=2',
      data: { url: data.url ?? '/' },
      // renotify is valid on the web but missing from the worker typings.
      ...({ renotify: data.renotify ?? false } as object),
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data?.url as string) ?? '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const existing = clients.find((c): c is WindowClient => 'focus' in c);
      if (existing) {
        await existing.focus();
        await existing.navigate(target);
        return;
      }
      await self.clients.openWindow(target);
    })
  );
});
