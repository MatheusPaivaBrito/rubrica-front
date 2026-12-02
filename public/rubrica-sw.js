importScripts('./ngsw-worker.js');

const settingsCache = 'rubrica-settings-menu-v1';
const settingsLifetimeMs = 60_000;

self.addEventListener('message', event => {
  const { type, account, workspace, canEditIdentity } = event.data ?? {};
  const port = event.ports[0];
  if (type !== 'RUBRICA_SETTINGS_READ' && type !== 'RUBRICA_SETTINGS_WRITE') return;
  if (!port || !event.source || new URL(event.source.url).origin !== self.location.origin) return;
  if (typeof account !== 'string' || !account || typeof workspace !== 'string' || !workspace) return;

  const key = new URL('/__rubrica_settings_cache__', self.location.origin);
  key.search = new URLSearchParams({ account, workspace }).toString();

  event.waitUntil((async () => {
    const cache = await caches.open(settingsCache);
    if (type === 'RUBRICA_SETTINGS_WRITE' && typeof canEditIdentity === 'boolean') {
      await cache.put(key.href, Response.json({ canEditIdentity, expiresAt: Date.now() + settingsLifetimeMs }));
      port.postMessage(null);
      return;
    }
    const response = await cache.match(key.href);
    const cached = response && await response.json();
    port.postMessage(cached?.expiresAt > Date.now() && typeof cached.canEditIdentity === 'boolean'
      ? cached.canEditIdentity : null);
  })().catch(() => port.postMessage(null)));
});
