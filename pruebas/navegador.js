// Ayudas compartidas por las pruebas que abren la app en un navegador.
let playwright; try { playwright = require('playwright'); } catch { /* opcional */ }
const { levantar } = require('./servidor');
const URL_API = 'https://script.google.com/macros/s/ABC123/exec';

exports.falta = !playwright && 'requiere playwright';
exports.URL_API = URL_API;
exports.preparar = async () => {
  const g = await levantar(), nav = await playwright.chromium.launch(g.navegador);
  const movs = () => { const a = g.sim.libro.getSheetByName('Transacciones'), n = a.getLastRow() - 1; return n ? a.getRange(2, 1, n, 8).getValues() : []; };
  const abrir = async (conectada = true, extra = {}) => {
    const { defaultBrowserType, ...iphone } = playwright.devices['iPhone 13'];
    const c = await nav.newContext({ ...iphone, ignoreHTTPSErrors: true, locale: 'es-PE', timezoneId: 'America/Lima', ...extra });
    if (conectada) await c.addInitScript(([u, k]) => { if (!localStorage['finanzas.conexion']) localStorage['finanzas.conexion'] = JSON.stringify({ url: u, token: k }); }, [URL_API, g.sim.est.props.TOKEN]);
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.errores = []; p.on('dialog', (d) => { p.dialogo = d.message(); d.accept(); }); p.on('pageerror', (e) => p.errores.push(e.message));
    await p.goto(g.app); return p;
  };
  const teclear = async (p, s) => { for (const k of s) await p.locator('#teclado button', { hasText: k === '.' ? /^\.$/ : k }).click(); };
  const boton = (p) => p.locator('#guardar');
  const esperar = (p, sel, re) => p.locator(sel).filter({ hasText: re }).waitFor({ timeout: 5000 });

  const cerrar = async () => { await nav.close(); g.cerrar(); };
  return { g, movs, abrir, teclear, boton, esperar, cerrar };
};
