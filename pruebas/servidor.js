// Sirve docs/ y un "Google" falso por HTTPS que ejecuta Codigo.gs y responde como Apps Script:
// el POST devuelve una redirección 302 a script.googleusercontent.com, y OPTIONS (preflight) se rechaza.
const http = require('http'), https = require('https'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { crear } = require('./simulador');
const TIPOS = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
const oir = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));

exports.levantar = async (opciones) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzas-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', dir + '/k', '-out', dir + '/c', '-days', '2', '-subj', '/CN=script.google.com'], { stdio: 'ignore' });
  const cert = { key: fs.readFileSync(dir + '/k'), cert: fs.readFileSync(dir + '/c') };
  fs.rmSync(dir, { recursive: true });
  const sim = crear(opciones); sim.ctx.setup();
  const g = { sim, modo: 'normal', demora: 0, metodos: [], respuestas: new Map() };

  const google = https.createServer(cert, (q, r) => {
    g.metodos.push(q.method + ' ' + q.headers.host);
    if (q.method === 'OPTIONS') { r.writeHead(405); return r.end(); }
    if (q.headers.host.startsWith('script.googleusercontent.com')) {
      const id = q.url.split('=')[1];
      r.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); return r.end(g.respuestas.get(id));
    }
    let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => setTimeout(() => {
      if (g.modo === 'html') { r.writeHead(200, { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' }); return r.end('<html>Inicia sesión</html>'); }
      const texto = sim.ctx.doPost({ postData: { contents: b } }).getContent();
      if (g.modo === 'perderRespuesta') return q.socket.destroy();
      const id = String(g.respuestas.size); g.respuestas.set(id, texto);
      r.writeHead(302, { Location: 'https://script.googleusercontent.com/macros/echo?id=' + id, 'Access-Control-Allow-Origin': '*' }); r.end();
    }, g.demora));
  });
  const docs = path.join(__dirname, '../docs');
  const app = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (!p.startsWith('/finanzas/')) { r.writeHead(404); return r.end(); }
    p = path.join(docs, p.slice(9)); if (p.endsWith('/')) p += 'index.html';
    if (!p.startsWith(docs) || !fs.existsSync(p)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TIPOS[path.extname(p)] || 'text/plain' }); r.end(fs.readFileSync(p));
  });
  const [pg, pa] = [await oir(google), await oir(app)];
  g.app = `http://localhost:${pa}/finanzas/`;
  // Proxy local: dirige los dominios de Google a este servidor y no deja salir nada a internet.
  const proxy = http.createServer((q, r) => { r.writeHead(502); r.end(); });
  proxy.on('connect', (q, s) => {
    s.on('error', () => {});
    if (!/^script\.google(usercontent)?\.com:443$/.test(q.url)) return s.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    const d = net.connect(pg, '127.0.0.1', () => { s.write('HTTP/1.1 200 OK\r\n\r\n'); d.pipe(s); s.pipe(d); });
    d.on('error', () => s.destroy()); d.on('close', () => s.destroy()); s.on('close', () => d.destroy());
  });
  g.navegador = { proxy: { server: 'http://127.0.0.1:' + await oir(proxy), bypass: 'localhost' } };
  g.cerrar = () => { google.closeAllConnections(); app.closeAllConnections(); proxy.closeAllConnections(); for (const x of [google, app, proxy]) x.close(); };
  return g;
};
