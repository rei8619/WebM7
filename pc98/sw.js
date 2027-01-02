// Works without a network once it was opened. Its scope is this folder only.
const PREFIX = 'web98-', CACHE = `${PREFIX}59`;      // VERSION in js/app.js is the same
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css', 'css/easykbd.css', 'css/layout.css', 'css/shelf.css', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
    ...['app', 'audio', 'audio-worklet', 'backup', 'backup_panel', 'bigfile', 'cd', 'cheats', 'cleanpcm', 'config', 'easykbd', 'keys', 'layout', 'layout98', 'machine', 'midistate', 'pack-worker', 'pads', 'romaji', 'roms', 'shelf', 'soundset', 'store', 'synth-worker', 'touchfix'].map((n) => `js/${n}.js`),
    ...['np2', 'np2kai', 'np21kai', 'mt32', 'sc55'].flatMap((n) => [`wasm/${n}.js`, `wasm/${n}.wasm`]), 'wasm/font.bmp'];

self.addEventListener('install', (e) => {
    self.skipWaiting();
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))));
});
self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
// The network first, so that all files are of one version; what was kept when it does not answer.
self.addEventListener('fetch', (e) => {
    const { request } = e;
    if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
    e.respondWith((async () => {
        const cache = await caches.open(CACHE);
        try {
            const wait = new AbortController(), timer = setTimeout(() => wait.abort(), 8000);
            const r = await fetch(request.url, { cache: 'no-cache', signal: wait.signal });
            clearTimeout(timer);
            if (r.ok) e.waitUntil(cache.put(request.url.split(/[?#]/)[0], r.clone()));
            if (r.ok || r.status === 404) return r;
        } catch { /* no network */ }
        return (await cache.match(request, { ignoreSearch: true })) || (request.mode === 'navigate' && await cache.match('./')) || Response.error();
    })());
});
