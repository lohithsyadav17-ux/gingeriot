const CACHE_NAME = 'gingeriot-cache-v2';

// Cache static assets only.
// firebase_config.js is intentionally EXCLUDED — it must always be fetched
// fresh (never served from a stale cache that could persist old credentials).
const urlsToCache = [
    '/',
    '/index.html',
    '/login.html',
    '/style.css',
    '/script.js',
    '/auth.js',
    '/ai_engine.js',
    '/ml_model.js',
    'https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(urlsToCache))
    );
    // Take control immediately without waiting for old SW to expire
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    // Remove old cache versions on activation
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys
                    .filter(key => key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            )
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', event => {
    // Only handle GET requests
    if (event.request.method !== 'GET') return;

    // NEVER cache: Firebase, Firestore, analytics, weather API, or config files
    const url = event.request.url;
    if (
        url.includes('firebase') ||
        url.includes('firestore') ||
        url.includes('googleapis') ||
        url.includes('open-meteo') ||
        url.includes('firebase_config.js') ||
        url.includes('gstatic.com/firebase')
    ) return;

    event.respondWith(
        caches.match(event.request)
            .then(response => {
                if (response) return response; // Serve from cache

                return fetch(event.request).then(networkResponse => {
                    // Only cache valid same-origin responses
                    if (
                        !networkResponse ||
                        networkResponse.status !== 200 ||
                        networkResponse.type !== 'basic'
                    ) {
                        return networkResponse;
                    }

                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then(cache => {
                        cache.put(event.request, responseToCache);
                    });

                    return networkResponse;
                });
            })
    );
});
