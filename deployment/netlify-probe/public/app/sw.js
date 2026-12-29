// Nessuna copia dei dati privati, nessuna coda di invio sul dispositivo.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate' ||
      !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ritmo · Offline</title>' +
    '<style>body{margin:12vh auto;padding:24px;max-width:28rem;color:#153e34;background:#f5f6f1;font:17px/1.5 system-ui}a{display:inline-block;padding:12px 20px;background:#115344;color:white;border-radius:12px;text-decoration:none}</style>' +
    '<main><h1>Ritmo è offline</h1><p>Per programmare un messaggio occorre una connessione. Gli invii già registrati restano nel cloud.</p><a href="/app/">Riprova</a></main></html>',
    {headers:{'Content-Type':'text/html; charset=UTF-8','Cache-Control':'no-store'}})));
});
