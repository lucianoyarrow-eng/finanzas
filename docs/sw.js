// Guarda la app en el teléfono para que abra sin internet. No toca las llamadas a Google.
// VERSION la calcula "npm run version" a partir del contenido: si cambia, el iPhone descarga lo nuevo.
const VERSION = 'c2011b66c9';
const ARCHIVOS = [
  './', 'estilos.css', 'manifest.webmanifest',
  'js/app.js', 'js/api.js', 'js/almacen.js', 'js/cola.js', 'js/conexion.js', 'js/datos.js', 'js/dom.js', 'js/formato.js',
  'js/mes.js', 'js/movimientos.js', 'js/planes.js', 'js/registro.js', 'js/resumen.js',
  'fuentes/sofia-sans.woff2', 'fuentes/sofia-sans-extra-condensed.woff2',
  'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png'
];
const CACHE = 'finanzas-' + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('finanzas-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const pedido = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(pedido, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
