/* Service worker del panel: permite instalarlo como app. No guarda datos de la agencia:
   la API siempre va a la red. Solo muestra un aviso si no hay conexión al abrir el panel. */
const OFFLINE = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión</title>
<body style="font:16px system-ui;background:#0d0d10;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:20px">
<div><h1>Sin conexión</h1><p>El panel necesita internet para mostrar datos actualizados.</p><p><button onclick="location.reload()" style="font:inherit;padding:10px 18px;border-radius:10px;border:0;background:#d3202a;color:#fff">Reintentar</button></p></div></body></html>`;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
