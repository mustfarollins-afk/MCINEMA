/* Mustafa Alkabir — تخزين دائم بالخلفية: البوسترات + بيانات TMDB + مكتبات الواجهة
   - الصور: كاش أولاً (تبقى محفوظة لأطول مدة يسمح بها الجهاز)
   - بيانات TMDB: تظهر فوراً من الكاش وتتحدّث بالخلفية
   - المكتبات والخطوط: كاش أولاً */
const V = 'v4';
const IMG = 'mk-img-' + V, API = 'mk-api-' + V, STATIC = 'mk-static-' + V;
const SHELL = 'mk-shell-' + V;
const KEEP = [IMG, API, STATIC, SHELL];
const MAX_IMG = 2500, MAX_API = 600;

const STATIC_HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com',
  'cdn.tailwindcss.com', 'code.jquery.com', 'use.fontawesome.com', 'kit.fontawesome.com', 'ka-f.fontawesome.com'];

// نحفظ الصفحة المفتوحة من أول زيارة، حتى تكون الفتحة الثانية فورية
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(pages.map(p => c.add(p.url.split('#')[0]).catch(() => {})));
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('mk-') && !KEEP.includes(n)).map(n => caches.delete(n)));
    try { if (self.registration.navigationPreload) await self.registration.navigationPreload.enable(); } catch (e) {}
    await self.clients.claim();
  })());
});

let putCount = 0;
async function trim(name, max) {
  try {
    const c = await caches.open(name);
    const keys = await c.keys();
    if (keys.length > max) await Promise.all(keys.slice(0, keys.length - max).map(k => c.delete(k)));
  } catch (e) {}
}
function maybeTrim() {
  if (++putCount % 60 === 0) { trim(IMG, MAX_IMG); trim(API, MAX_API); }
}

/* صور TMDB / يوتيوب: كاش أولاً */
async function cacheFirstImage(req) {
  const c = await caches.open(IMG);
  const hit = await c.match(req.url);
  if (hit) return hit;
  try {
    // نجلبها بنمط CORS حتى تنخزن كاملة (بدون ردود معتمة تاخذ مساحة زيادة)
    const res = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (res && res.status === 200) { c.put(req.url, res.clone()).then(maybeTrim).catch(() => {}); return res; }
    return res;
  } catch (e) {
    try { return await fetch(req); } catch (e2) { return Response.error(); }
  }
}

/* بيانات TMDB: من الكاش فوراً، وتتحدّث بالخلفية */
async function staleWhileRevalidate(req, event) {
  const c = await caches.open(API);
  const hit = await c.match(req.url);
  const net = fetch(req.url, { credentials: 'omit' }).then(res => {
    if (res && res.status === 200) c.put(req.url, res.clone()).then(maybeTrim).catch(() => {});
    return res;
  });
  if (hit) { event.waitUntil(net.catch(() => {})); return hit; }
  return net;
}

/* مكتبات وخطوط: كاش أولاً */
async function cacheFirstStatic(req) {
  const c = await caches.open(STATIC);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.status === 200 || res.type === 'opaque')) c.put(req, res.clone()).catch(() => {});
    return res;
  } catch (e) { return Response.error(); }
}

/* الهيكل (index/manifest): من الكاش فوراً، والنسخة الجديدة تنحفظ بالخلفية للفتحة الجاية */
async function shell(req, event) {
  const c = await caches.open(SHELL);
  const hit = await c.match(req, { ignoreSearch: true });
  const old = hit && req.mode === 'navigate' ? hit.clone().text() : null;
  const fresh = (async () => {
    const pre = event.preloadResponse ? await event.preloadResponse : null;
    const r = pre || await fetch(req.url, { cache: 'no-cache' });
    if (r && r.status === 200 && !r.redirected) {
      const next = old ? r.clone().text() : null;
      await c.put(req, r.clone()).catch(() => {});
      if (old && (await old) !== (await next)) {   // نزلت نسخة جديدة: نبلّغ الصفحة المفتوحة
        await new Promise(res => setTimeout(res, 2000));
        const page = await self.clients.get(event.resultingClientId || event.clientId);
        if (page) page.postMessage('mk-update');
      }
    }
    return r;
  })();
  event.waitUntil(fresh.catch(() => {}));
  if (hit) return hit;
  try { return await fresh; } catch (e) { return Response.error(); }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let u;
  try { u = new URL(req.url); } catch (e) { return; }
  if (u.origin === location.origin && (req.mode === 'navigate' || /(manifest\.webmanifest|icon-192\.png|icon-512\.png|icon-maskable-512\.png|apple-touch-icon\.png|favicon-32\.png)$/.test(u.pathname))) { event.respondWith(shell(req, event)); return; }
  if (u.protocol !== 'https:') return;
  const h = u.hostname;
  if (h === 'image.tmdb.org' || h === 'i.ytimg.com') { event.respondWith(cacheFirstImage(req)); return; }
  if (h === 'api.themoviedb.org') { event.respondWith(staleWhileRevalidate(req, event)); return; }
  if (STATIC_HOSTS.indexOf(h) !== -1) { event.respondWith(cacheFirstStatic(req)); return; }
});

/* إشعارات الحلقات الجديدة */
const NOTIFY_API = 'https://mk-notify.' + location.hostname.split('.').slice(1).join('.') + '/api/notifications';

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let items = [];
    try {
      const sub = await self.registration.pushManager.getSubscription();
      const r = await fetch(NOTIFY_API + '/pending?endpoint=' + encodeURIComponent(sub.endpoint), { cache: 'no-store' });
      items = (await r.json()).items || [];
    } catch (e) {}
    if (!items.length) items = [{ title: 'حلقة جديدة', body: 'نزلت حلقة جديدة في مفضلتك' }];
    const pages = await self.clients.matchAll({ type: 'window' });
    for (const n of items) {
      await self.registration.showNotification(n.title, {
        body: n.body, icon: n.icon || 'icon-192.png', tag: 'mk-' + (n.showId || 'new'), dir: 'rtl', lang: 'ar'
      });
      pages.forEach(p => p.postMessage({ type: 'PUSH_RECEIVED', ...n }));
    }
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window' });
    if (pages.length) return pages[0].focus();
    return self.clients.openWindow('./');
  })());
});
