/* YOUR AQUARIUM 手机版 Service Worker
 * 更新时把 VERSION 加一，安卓端下一次打开就会换新缓存。
 */
const VERSION = 'aq-mobile-v19';

const CORE = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './reset.html',
  './js/data.js',
  './js/state.js',
  './js/render.js',
  './js/audio.js',
  './js/ui.js',
  './js/ui2.js',
  './js/main.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './assets/species/fish1.webp',
  './assets/species/fish2.webp',
  './assets/species/fish3.webp',
  './assets/species/fish4.webp',
  './assets/species/fish5.webp',
  './assets/species/fish6.webp',
  './assets/species/fish7.webp',
  './assets/species/fish8.webp',
  './assets/species/fish9.webp',
  './assets/plants/plant1.webp',
  './assets/plants/plant2.webp',
  './assets/plants/plant3.webp',
  './assets/plants/plant4.webp',
  './assets/plants/plant5.webp',
  './assets/plants/plant6.webp',
  './assets/plants/plant7.webp',
  './assets/plants/plant8.webp',
  './assets/plants/plant9.webp',
  './assets/plants/plant10.webp'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(cache => cache.addAll(CORE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      const hadOld = keys.some(k => k !== VERSION);
      return Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))
        .then(() => self.clients.claim())
        .then(() => {
          // 旧版本升级：把所有已打开/被旧 SW 控制的窗口强制导航到新页面
          if (!hadOld) return null;
          return self.clients.matchAll({ type: 'window' }).then(list =>
            Promise.all(list.map(c => {
              if (!c.navigate) return null;
              try {
                const u = new URL(c.url);
                u.searchParams.set('swrefresh', Date.now());
                return c.navigate(u.href).catch(() => null);
              } catch (e) { return null; }
            }))
          );
        });
    })
  );
});

function put(req, res) {
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(VERSION).then(c => c.put(req, copy)).catch(() => {});
  }
  return res;
}

function isCodeRequest(req, url) {
  return req.destination === 'script' || req.destination === 'style' ||
    /\.(?:js|css)$/i.test(url.pathname);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // 页面导航：网络优先
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(res => put(req, res)).catch(() =>
        caches.match('./index.html').then(hit => hit || caches.match('./'))
      )
    );
    return;
  }

  // JS / CSS：网络优先，保证更新后一定拿到新代码；断网才回缓存
  if (isCodeRequest(req, url)) {
    event.respondWith(
      fetch(req).then(res => put(req, res)).catch(() =>
        caches.match(req).then(hit => hit || caches.match('./index.html'))
      )
    );
    return;
  }

  // 图片等静态资源：缓存优先
  event.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => put(req, res)).catch(() => caches.match('./index.html'));
    })
  );
});
