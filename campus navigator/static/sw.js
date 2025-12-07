const CACHE_NAME = 'mru-navigator-v1';
const ASSETS = [
  '/',
  '/static/style.css',
  '/static/script.js',
  '/static/pois.json',
  '/static/map-app.js',
  '/static/manifest.json'
];

self.addEventListener('install', (e)=>{
  e.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e)=>{
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e)=>{
  const req = e.request;
  const url = new URL(req.url);
  // Avoid interfering with tile/image heavy loads; cache static assets and manifests/images
  if(url.pathname.startsWith('/static/') || url.pathname === '/'){
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(r=>{ if(r && r.status===200){ const copy = r.clone(); caches.open(CACHE_NAME).then(c=>c.put(req, copy)); } return r; }).catch(()=> caches.match(req))));
    return;
  }
  // Default: network-first, fallback to cache
  e.respondWith(fetch(req).catch(()=> caches.match(req)));
});

self.addEventListener('message', (e)=>{
  if(!e.data) return;
  if(e.data.action === 'downloadOffline'){
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).then(()=>{
      console.log('Offline assets cached');
    }).catch(err=>console.warn('Offline cache failed', err));
  }
});
