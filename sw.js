const CACHE = 'lifelog-v20';
const ASSETS = ['./','./index.html','./css/style.css','./js/app.js','./js/rest-timer.js','./js/rest-ui.js','./js/exercises.js','./js/dialogs.js','./js/workout-plan.js','./js/plan-editor.js','./js/substitutions.js','./js/substitution-groups.js','./js/db.js','./js/validation.js','./js/business.js','./js/schema.js','./schemas/data.schema.json','./js/workout.js','./js/workout-time.js','./js/workout-review.js','./js/catalog.js','./js/updates.js','./manifest.json','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(ASSETS.map(url => new Request(url,{cache:'reload'})));
  // Change the controller, but let the page decide when its saved state may reload.
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await self.clients.claim();
  for (const key of await caches.keys()) if(key.startsWith('lifelog-') && key!==CACHE) await caches.delete(key);
})()));
self.addEventListener('message', event => {if(event.data?.type==='SKIP_WAITING')self.skipWaiting();});
self.addEventListener('fetch', event => {
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==location.origin)return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(event.request);
    return cached || fetch(event.request);
  }));
});
