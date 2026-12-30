// 画面の骨組みを端末に保存し、オフラインでも起動できるようにする。
// 通信できるときは新しいものを取りにいき、失敗したときだけ保存した版を使う。
const CACHE = 'contacts-shell-v18';
// 512px のアイコンは、ホーム画面に入れるときに manifest から読むだけなので、入れない
const SHELL = [
  './',
  './index.html',
  './app/tokens.css',
  './app/app.css',
  './app/desktop.css',
  './app/main.js',
  './app/router.js',
  './app/panes.js',
  './app/shortcuts.js',
  './app/history.js',
  './app/sockets.js',
  './app/store.js',
  './app/dom.js',
  './app/dictate.js',
  './app/format.js',
  './app/bech32.js',
  './app/relay-list.js',
  './app/relay.js',
  './app/events.js',
  './app/read-model.js',
  './app/account.js',
  './app/blocked.js',
  './app/blocks.js',
  './app/cache.js',
  './app/list-local.js',
  './app/sync.js',
  './app/pictures.js',
  './app/profile-places.js',
  './app/secret.js',
  './app/keys.js',
  './app/screens/keys.js',
  './app/passkey.js',
  './app/origin.js',
  './app/other-tab.js',
  './app/signin.js',
  './app/signer.js',
  './app/signer-sheets.js',
  './app/base64.js',
  './app/nip44.js',
  './app/local-sign.js',
  './app/backup.js',
  './app/vendor/nostr.js',
  './app/components.js',
  './app/screens/welcome.js',
  './app/screens/lists.js',
  './app/screens/contacts.js',
  './app/screens/card.js',
  './app/screens/notfound.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/art-192.png',
  './icons/apple-touch-icon.png',
];

// ── 人の写真（共通部品 pictures） ──
// ページが PICTURES に入れた写真は、ネットワークより先に出す。入っていなければ普通に取りに行く。
// activate で古いキャッシュを消すときは、PICTURES を残す。
const PICTURES = 'twig-pictures-v1';
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.destination !== 'image') return;
  if (new URL(request.url).origin === self.location.origin) return;
  event.respondWith(
    caches
      .open(PICTURES)
      .then((cache) => cache.match(request.url, { ignoreVary: true }))
      .catch(() => undefined)
      .then((hit) => hit || fetch(request)),
  );
});

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key !== PICTURES).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html'))),
  );
});
