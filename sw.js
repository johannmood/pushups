// Keeps the whole app on the phone, so it opens without a network, and
// shows the reminders (push).
// Change VERSION whenever a file changes, or phones keep the old one.
const VERSION = 'v9';
const STATE = 'state'; // the day's numbers, written by js/notify.js

importScripts('push/due.js');
const FILES = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
  'js/camera.js',
  'js/counter.js',
  'js/crunch.js',
  'js/duo.js',
  'js/notify.js',
  'js/photos.js',
  'js/plan.js',
  'js/store.js',
  'js/tracker.js',
  'push/due.js',
  'manifest.webmanifest',
  'fonts/rubik.woff2',
  'fonts/outfit.woff2',
  'fonts/newsreader.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.js',
  'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'models/blaze_face_short_range.tflite',
];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's HTTP cache: GitHub Pages lets it keep
  // files 10 minutes, and an update must not pack yesterday's files.
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== STATE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)),
  );
});

// A push carries no words, only "now". The words come from the numbers the
// app left in Cache Storage, against this phone's own clock. A push must
// always end in a notification, or iOS stops delivering them.
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let state = {};
    try {
      const hit = await (await caches.open(STATE)).match('state');
      if (hit) state = await hit.json();
    } catch {}
    const now = new Date();
    const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const yesterday = new Date(now);
    yesterday.setHours(12, 0, 0, 0);
    yesterday.setDate(yesterday.getDate() - 1);
    const clock = { day: key(now), yesterday: key(yesterday), minutes: now.getHours() * 60 + now.getMinutes() };
    const body = pushupText(state.settings || {}, state.status, clock);
    await self.registration.showNotification('Liegestütze', {
      body,
      tag: 'pushups',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) if ('focus' in w) return w.focus();
    return self.clients.openWindow('./');
  })());
});
