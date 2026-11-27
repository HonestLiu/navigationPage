const CACHE_NAME = 'navigation-shell-v1';
const ROOT_URL = new URL('/', self.location.origin).href;

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        const page = await fetch(ROOT_URL);
        if (page.ok) {
            await cache.put(ROOT_URL, page.clone());
            const html = await page.text();
            const references = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
                .map(match => new URL(match[1], self.location.origin).href)
                .filter(url => new URL(url).origin === self.location.origin);
            await Promise.all(references.map(async url => {
                try {
                    const response = await fetch(url);
                    if (!response.ok) return;
                    await cache.put(url, response.clone());
                    if (url.endsWith('.css')) {
                        const css = await response.text();
                        const fonts = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)]
                            .map(match => new URL(match[1], url).href)
                            .filter(asset => new URL(asset).origin === self.location.origin);
                        await Promise.all(fonts.map(asset => cache.add(asset).catch(() => undefined)));
                    }
                } catch { /* continue installing if a nonessential asset is unavailable */ }
            }));
        }
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith('navigation-shell-') && key !== CACHE_NAME).map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const response = await fetch(request);
                if (response.ok) {
                    const cache = await caches.open(CACHE_NAME);
                    await cache.put(ROOT_URL, response.clone());
                }
                return response;
            } catch {
                return (await caches.match(ROOT_URL)) || Response.error();
            }
        })());
        return;
    }

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
            const response = await fetch(request);
            if (response.ok) await cache.put(request, response.clone());
            return response;
        } catch {
            return Response.error();
        }
    })());
});
