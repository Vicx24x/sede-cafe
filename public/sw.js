/*
 * Service worker de Sede Café.
 * - Permite instalar la app en el celular (Android e iPhone) como PWA.
 * - Guarda en caché solo los archivos estáticos de la interfaz (JS/CSS con hash e íconos).
 * - NUNCA guarda respuestas de /api: inventario y pedidos siempre vienen del servidor.
 * - Si no hay internet al abrir la app, muestra /offline.html.
 *
 * Si cambias este archivo, sube el número de versión para que los celulares lo actualicen.
 */
const CACHE_NAME = 'sede-cafe-v1';
const OFFLINE_URL = '/offline.html';
const PRECACHE_URLS = [OFFLINE_URL, '/icons/icon-192.png', '/favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Firebase Auth, Google Fonts y cualquier otro dominio: el navegador lo maneja normal.
  if (url.origin !== self.location.origin) return;
  // Datos de la API y rutas reservadas de Firebase: siempre a la red.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/')) return;

  // Pantallas de la app: primero la red; sin conexión, la página offline.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // JS/CSS generados por Vite (llevan hash) e íconos: primero caché, luego red.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});
