const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
let playwright; try { playwright = require('playwright'); } catch { /* opcional */ }
const { levantar } = require('./servidor');
const URL_API = 'https://script.google.com/macros/s/ABC123/exec', docs = path.join(__dirname, '../docs');

test('sw.js guarda todos los archivos de la app y su versión está al día', () => {
  const sw = fs.readFileSync(docs + '/sw.js', 'utf8');
  const archivos = fs.readdirSync(docs, { recursive: true }).filter((a) => fs.statSync(path.join(docs, a)).isFile() && !/sw\.js|index\.html|\.txt|\.nojekyll/.test(a));
  for (const a of archivos) assert.ok(sw.includes(`'${a}'`), 'falta en sw.js: ' + a);
  assert.ok(require('./version').alDia, 'ejecuta: npm run version');
});

test('app en el navegador', { skip: !playwright && 'requiere playwright' }, async (t) => {
  let g, nav;
  before(async () => { g = await levantar(); nav = await playwright.chromium.launch(g.navegador); });
  after(async () => { await nav.close(); g.cerrar(); });
  const movs = () => { const a = g.sim.libro.getSheetByName('Transacciones'), n = a.getLastRow() - 1; return n ? a.getRange(2, 1, n, 8).getValues() : []; };
  const abrir = async (conectada = true, extra = {}) => {
    const { defaultBrowserType, ...iphone } = playwright.devices['iPhone 13'];
    const c = await nav.newContext({ ...iphone, ignoreHTTPSErrors: true, locale: 'es-PE', timezoneId: 'America/Lima', ...extra });
    if (conectada) await c.addInitScript(([u, k]) => { if (!localStorage['finanzas.conexion']) localStorage['finanzas.conexion'] = JSON.stringify({ url: u, token: k }); }, [URL_API, g.sim.est.props.TOKEN]);
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.errores = []; p.on('pageerror', (e) => p.errores.push(e.message));
    await p.goto(g.app); return p;
  };
  const teclear = async (p, s) => { for (const k of s) await p.locator('#teclado button', { hasText: k === '.' ? /^\.$/ : k }).click(); };
  const boton = (p) => p.locator('#guardar');
  const esperar = (p, sel, re) => p.locator(sel).filter({ hasText: re }).waitFor({ timeout: 5000 });

  await t.test('en Safari de iPhone pide instalar; luego conecta y valida', async () => {
    const p = await abrir(false); await esperar(p, '#instalar', /pantalla de inicio/); await p.click('#seguir-navegador');
    await p.fill('#url', 'https://ejemplo.com'); await p.click('#conectar'); await esperar(p, '#conexion-error', /terminar en \/exec/);
    await p.fill('#url', 'Mi API: ' + URL_API + ' listo'); await p.fill('#token', 'abcd'); await p.click('#conectar'); await esperar(p, '#conexion-error', /24 caracteres y escribiste 4/);
    await p.fill('#token', 'aaaa-aaaa-aaaa-aaaa-aaaa-aaaa'); await p.click('#conectar'); await esperar(p, '#conexion-error', /no coincide/);
    g.modo = 'html'; await p.click('#conectar'); await esperar(p, '#conexion-error', /Cualquier usuario/); g.modo = 'normal';
    await p.fill('#token', g.sim.est.props.TOKEN.toUpperCase().replace(/-/g, ' ')); await p.click('#conectar'); await p.waitForSelector('#registro:visible');
    await p.click('#abrir-ajustes'); assert.equal(await p.inputValue('#token'), '', 'el token no se vuelve a mostrar'); assert.deepEqual(p.errores, []);
  });
  await t.test('registra gasto e ingreso sin preflight', async () => {
    g.metodos.length = 0; const p = await abrir(); await teclear(p, '1234.567'); assert.equal(await p.textContent('#cifra'), '1,234.56');
    await p.click('text=Comida'); await p.fill('#contexto', 'Menú'); await boton(p).click({ force: true }); await esperar(p, '#guardar', /Guardado ✓\s+S\/ 1,234\.56 en Comida/);
    assert.equal(await p.textContent('#cifra'), '0'); assert.equal(await p.inputValue('#contexto'), '');
    await p.click('text=Ingreso'); await teclear(p, '1500'); await p.click('text=Sueldo'); await boton(p).click({ force: true }); await esperar(p, '#guardar', /en Sueldo/);
    const m = movs(); assert.deepEqual(m.map((f) => [f[2], f[3], f[4], f[5]]), [['Gasto', 'Comida', 'Menú', 1234.56], ['Ingreso', 'Sueldo', '', 1500]]);
    assert.ok(!g.metodos.some((x) => x.startsWith('OPTIONS'))); assert.ok(g.metodos.some((x) => x.includes('googleusercontent'))); assert.deepEqual(p.errores, []);
  });
  await t.test('avisa si faltan datos y un doble toque no duplica', async () => {
    const p = await abrir(), n = movs().length; await boton(p).click({ force: true }); await esperar(p, '#aviso', /monto/); await teclear(p, '5'); await boton(p).click({ force: true }); await esperar(p, '#aviso', /categoría/);
    await p.click('text=Salud'); g.demora = 300; await boton(p).dblclick({ force: true }); await esperar(p, '#guardar', /Guardado ✓/); g.demora = 0; assert.equal(movs().length, n + 1);
  });
  await t.test('respuesta perdida: avisa, sobrevive a cerrar la app y al reintentar queda uno solo con el último monto', async () => {
    const p = await abrir(), n = movs().length; await teclear(p, '10'); await p.click('text=Compras'); g.modo = 'perderRespuesta'; await boton(p).click({ force: true }); await esperar(p, '#aviso', /No se confirmó/);
    await p.reload(); await esperar(p, '#aviso', /sin confirmar/); assert.equal(await p.textContent('#cifra'), '10');
    g.modo = 'normal'; await teclear(p, '5'); await boton(p).click({ force: true }); await esperar(p, '#guardar', /Guardado ✓\s+S\/ 105\.00/);
    assert.equal(movs().length, n + 1); assert.equal(movs().at(-1)[5], 105); assert.equal(await p.evaluate(() => localStorage['finanzas.borrador']), undefined);
  });
  await t.test('abre sin internet y dice que no pudo guardar', async () => {
    const p = await abrir(), n = movs().length; await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => navigator.serviceWorker.controller);
    await p.context().setOffline(true); await p.reload(); await teclear(p, '7'); await p.click('text=Otros'); await boton(p).click({ force: true }); await esperar(p, '#aviso', /No hay internet/);
    await p.context().setOffline(false); await boton(p).click({ force: true }); await esperar(p, '#guardar', /Guardado ✓/); assert.equal(movs().length, n + 1);
  });
  await t.test('trae categorías nuevas de Config y escribe la fecha elegida', async () => {
    g.sim.libro.getSheetByName('Config').getRange('A13').setValue('Mascota'); const p = await abrir(); await p.waitForSelector('text=Mascota');
    await teclear(p, '3'); await p.click('text=Mascota'); await p.fill('#fecha', '2027-02-28'); assert.match(await p.textContent('#fecha-texto'), /28 feb/i); await boton(p).click({ force: true }); await esperar(p, '#guardar', /Mascota/);
    assert.equal(movs().at(-1)[1].toISOString().slice(0, 10), '2027-02-28'); assert.equal(await p.textContent('#fecha-texto'), 'Hoy');
  });
  await t.test('entra completa en pantallas chicas, sin desborde', async () => {
    for (const v of [{ width: 375, height: 647 }, { width: 390, height: 763 }, { width: 430, height: 839 }]) {
      const p = await abrir(true, { viewport: v }); await teclear(p, '999999.99');
      const d = await p.evaluate(() => { const e = document.documentElement, m = document.getElementById('monto'); return { alto: e.scrollHeight - innerHeight, ancho: e.scrollWidth - innerWidth, monto: 19 - m.firstElementChild.getBoundingClientRect().left, min: Math.min(...[...document.querySelectorAll('#registro button:not([hidden])')].filter((b) => b.offsetParent).map((b) => b.offsetHeight)) }; });
      assert.ok(d.alto <= 0 && d.ancho <= 0 && d.monto <= 0 && d.min >= 44, JSON.stringify([v, d]));
    }
  });
});
