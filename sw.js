// sw.js
// アプリ本体(HTML/CSS/JS)をキャッシュして、オフラインでも起動できるようにする。
// cache-first なので、ファイルを更新したら CACHE の番号を上げること。
// 上げないと、端末には古い内容が表示され続ける。

const CACHE = 'mylog-v1';

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/app.js',
  './js/db.js',
  './js/session.js',
  './js/util.js',
  './js/ui/dialog.js',
  './js/ui/stepper.js',
  './js/ui/workout.js',
  './js/ui/history.js',
  './js/ui/exercises.js',
  './js/ui/templates.js',
  './vendor/dexie.mjs',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

// インストール時: 必要なファイルをまとめてキャッシュ
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

// 有効化時: 古いバージョンのキャッシュを削除
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// 通信時: キャッシュにあればそれを返し、なければネットワークへ
self.addEventListener('fetch', (e) => {
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
