const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const { preparar, falta } = require('./navegador');
const id = require('crypto').randomUUID;

test('movimientos, distribución, recurrentes y modo sin internet', { skip: falta }, async (t) => {
  let g, movs, abrir, teclear, boton, esperar, cerrar;
  before(async () => { ({ g, movs, abrir, teclear, boton, esperar, cerrar } = await preparar()); });
  after(() => cerrar());
  t.beforeEach(() => { g.modo = 'normal'; g.demora = 0; });
  const T = (p, sel) => p.textContent(sel), cola = (p) => p.evaluate(() => JSON.parse(localStorage['finanzas.cola'] || '[]'));
  const pestaña = (p, n) => p.click('#nav >> text=' + n);
  const registrar = async (p, monto, categoria, contexto = '') => { await pestaña(p, 'Registrar'); await teclear(p, monto); await p.click('#categorias >> text=' + categoria); if (contexto) await p.fill('#contexto', contexto); await boton(p).click({ force: true }); };
  const fila = (p, texto) => p.locator('#lista-movimientos button', { hasText: texto });
  const sinRed = async (p) => { await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => navigator.serviceWorker.controller); await p.context().setOffline(true); };

  await t.test('edita y borra un movimiento ya guardado', async () => {
    const p = await abrir(); await registrar(p, '25', 'Comida', 'Almuerzo'); await esperar(p, '#guardar', /Guardado ✓/); await pestaña(p, 'Movimientos');
    assert.match(await T(p, '#lista-movimientos h2'), /^Hoy, \d+ de /); await fila(p, 'Almuerzo').click(); assert.equal(await p.inputValue('#form-editar [name=monto]'), '25.00');
    await p.fill('#form-editar [name=monto]', 'abc'); await p.click('#form-editar [type=submit]'); await esperar(p, '#form-editar .error', /monto mayor que cero/);
    await p.fill('#form-editar [name=monto]', '1,234.5'); await p.selectOption('#form-editar [name=categoria]', 'Salud'); await p.fill('#form-editar [name=contexto]', '=1+1'); await p.click('#form-editar [type=submit]'); await fila(p, 'S/ 1,234.50').waitFor();
    assert.deepEqual(movs().map((f) => [f[2], f[3], f[5]]), [['Gasto', 'Salud', 1234.5]]); assert.equal(movs()[0][4].replace(/^'/, ''), '=1+1', 'texto, no fórmula');
    await fila(p, 'Salud').click(); await p.click('#form-editar .opcion >> text=Ingreso'); assert.deepEqual(await p.locator('#form-editar [name=categoria] option').allTextContents(), ['Sueldo', 'Propina', 'Otros ingresos']);
    await p.selectOption('#form-editar [name=categoria]', 'Propina'); await p.click('#form-editar [type=submit]'); await fila(p, '+ S/ 1,234.50').waitFor(); assert.equal(movs()[0][2], 'Ingreso');
    await fila(p, 'Propina').click(); await p.click('#borrar'); await p.waitForSelector('#movimientos-vacio:visible'); assert.match(p.dialogo, /No se puede deshacer/); assert.equal(movs().length, 0); assert.deepEqual(p.errores, []);
  });
  await t.test('sin internet no deja cambiar lo ya guardado, lo dice, y no pierde lo escrito', async () => {
    const p = await abrir(); await registrar(p, '8', 'Otros', 'Taxi'); await esperar(p, '#guardar', /Guardado ✓/); await pestaña(p, 'Movimientos'); await fila(p, 'Taxi').click(); await p.context().setOffline(true);
    await p.fill('#form-editar [name=monto]', '9'); await p.click('#form-editar [type=submit]'); await esperar(p, '#form-editar .error', /necesitas conexión/); assert.equal(await p.inputValue('#form-editar [name=monto]'), '9');
    await p.click('#borrar'); await esperar(p, '#form-editar .error', /necesitas conexión/); assert.equal(movs()[0][5], 8);
    await p.context().setOffline(false); g.sim.api('borrar', { id: movs()[0][0] }); await p.click('#form-editar [type=submit]'); await esperar(p, '#form-editar .error', /ya no existe/); await p.click('#editar >> text=Volver'); assert.equal(await fila(p, 'Taxi').count(), 0);
  });
  await t.test('cola: registra, edita y borra sin internet; sobrevive a cerrar y se envía sola al volver la señal', async () => {
    const p = await abrir(); await sinRed(p); await registrar(p, '1', 'Comida', 'uno'); await esperar(p, '#guardar', /Guardado en el teléfono/); await registrar(p, '2', 'Comida', 'dos'); await registrar(p, '3', 'Comida', 'tres');
    await esperar(p, '#aviso', /3 sin enviar\. No hay internet/); await pestaña(p, 'Movimientos'); assert.equal(await p.locator('#lista-movimientos >> text=Pendiente de enviar').count(), 3);
    await fila(p, 'dos').click(); await p.fill('#form-editar [name=monto]', '22'); await p.click('#form-editar [type=submit]'); await fila(p, 'S/ 22.00').waitFor(); await fila(p, 'tres').click(); await p.click('#borrar'); await p.waitForSelector('#movimientos:visible'); assert.equal(await fila(p, 'tres').count(), 0);
    await pestaña(p, 'Resumen'); assert.equal(await T(p, '#gastado'), 'S/ 23.00'); assert.equal(movs().length, 0);
    await p.reload(); await esperar(p, '#aviso', /2 sin enviar/); await p.context().setOffline(false); await p.waitForSelector('#aviso', { state: 'hidden' });
    assert.deepEqual(movs().map((f) => [f[4], f[5]]).sort(), [['dos', 22], ['uno', 1]]); assert.deepEqual(await cola(p), []); assert.deepEqual(p.errores, []); movs().forEach((f) => g.sim.api('borrar', { id: f[0] }));
  });
  await t.test('editar o borrar algo cuya respuesta se perdió corrige también la hoja', async () => {
    const p = await abrir(); g.modo = 'perderRespuesta'; await registrar(p, '4', 'Comida', 'cuatro'); await esperar(p, '#aviso', /1 sin enviar/); await registrar(p, '5', 'Comida', 'cinco'); await esperar(p, '#aviso', /2 sin enviar/); assert.equal(movs().length, 2);
    await pestaña(p, 'Movimientos'); await fila(p, 'cuatro').click(); await p.fill('#form-editar [name=monto]', '44'); await p.click('#form-editar [type=submit]'); await fila(p, 'S/ 44.00').waitFor(); await fila(p, 'cinco').click(); await p.click('#borrar'); await p.waitForSelector('#movimientos:visible');
    g.modo = 'normal'; await pestaña(p, 'Registrar'); await p.click('#aviso-accion'); await p.waitForSelector('#aviso', { state: 'hidden' }); await p.waitForFunction(() => localStorage['finanzas.cola'] === '[]');
    assert.deepEqual(movs().map((f) => [f[4], f[5]]), [['cuatro', 44]]); await pestaña(p, 'Movimientos'); assert.equal(await p.locator('#lista-movimientos li').count(), 1); g.sim.api('borrar', { id: movs()[0][0] });
  });
  await t.test('se puede registrar el siguiente mientras el anterior viaja', async () => {
    const p = await abrir(); g.demora = 700; await registrar(p, '6', 'Comida', 'seis'); await teclear(p, '7'); assert.equal(await T(p, '#cifra'), '7'); await p.click('#categorias >> text=Salud'); await boton(p).click({ force: true }); g.demora = 0;
    await esperar(p, '#guardar', /Guardado ✓\s+S\/ 7\.00/); assert.deepEqual(movs().map((f) => f[5]), [6, 7]); assert.deepEqual(await cola(p), []); movs().forEach((f) => g.sim.api('borrar', { id: f[0] }));
  });
  await t.test('un movimiento rechazado se avisa, no traba a los demás y se corrige', async () => {
    const p = await abrir(); await p.evaluate((x) => { localStorage['finanzas.cola'] = JSON.stringify([{ t: { id: x, fecha: '2029-05-10', tipo: 'Gasto', categoria: 'Borrada', contexto: 'viejo', monto: 3 }, intentos: 0 }]); }, id());
    await p.reload(); await esperar(p, '#aviso', /Rechazado: La categoría "Borrada"/); await registrar(p, '12', 'Comida'); await esperar(p, '#guardar', /Guardado ✓/); assert.equal(movs().length, 1);
    await p.click('#aviso-accion'); assert.equal(await T(p, '#movimientos .anio'), '2029'); await fila(p, 'viejo').click(); await p.selectOption('#form-editar [name=categoria]', 'Otros'); await p.click('#form-editar [type=submit]'); await p.waitForFunction(() => localStorage['finanzas.cola'] === '[]');
    assert.deepEqual(movs().map((f) => f[3]).sort(), ['Comida', 'Otros']); assert.deepEqual(p.errores, []);
  });
  await t.test('token cambiado: lo pide de nuevo sin perder lo pendiente', async () => {
    const p = await abrir(), n = movs().length, bueno = g.sim.est.props.TOKEN; await p.waitForFunction(() => localStorage['finanzas.config']); g.sim.est.props.TOKEN = 'zzzz-zzzz-zzzz-zzzz-zzzz-zzzz'; await teclear(p, '13'); await p.click('#categorias >> text=Comida'); await boton(p).click({ force: true }); await esperar(p, '#conexion-error', /token/i);
    assert.equal((await cola(p)).length, 1); await p.fill('#token', g.sim.est.props.TOKEN); await p.click('#conectar'); await p.waitForFunction(() => localStorage['finanzas.cola'] === '[]'); assert.equal(movs().length, n + 1); g.sim.est.props.TOKEN = bueno;
  });
  await t.test('distribución: resta en vivo, guarda, cambia el disponible y copia la del mes anterior', async () => {
    const p = await abrir(); g.sim.api('crear', { transacciones: [{ id: id(), fecha: '2030-01-05', tipo: 'Ingreso', categoria: 'Sueldo', monto: 1000, contexto: '' }, { id: id(), fecha: '2030-01-06', tipo: 'Gasto', categoria: 'Comida', monto: 100.1, contexto: '' }] });
    await pestaña(p, 'Resumen'); while (await T(p, '#resumen .anio') !== '2030') await p.click('#resumen .siguiente'); await p.selectOption('#resumen .selector-mes select', '1'); await esperar(p, '#disponible', /899\.90/); assert.equal(await T(p, '#abrir-distribucion'), 'Distribuir el mes'); await p.click('#abrir-distribucion');
    const F = (n) => `#form-distribucion [name=${n}]`; assert.equal(await T(p, '#distribucion-ingresos'), 'S/ 1,000.00'); await p.fill(F('gastar'), '600'); await p.fill(F('ahorrar'), '300,50'); assert.equal(await T(p, '#distribucion-resto'), 'S/ 99.50'); await p.fill(F('invertir'), '200'); assert.match(await T(p, '#distribucion-resto-texto'), /de más/); assert.equal(await T(p, '#distribucion-resto'), 'S/ 100.50'); await p.fill(F('invertir'), '99.50');
    await p.click('#form-distribucion [type=submit]'); await esperar(p, '#disponible', /^S\/ 499\.90$/); g.sim.libro.getSheetByName('Config').getRange('B1').setValue(2030); assert.equal(Math.round(g.sim.calcular()('Enero', 'N15') * 100), 49990);
    await p.click('#resumen .siguiente'); await p.click('#abrir-distribucion'); await p.click('#copiar-distribucion'); assert.equal(await p.inputValue(F('ahorrar')), '300.50'); await p.context().setOffline(true); await p.click('#form-distribucion [type=submit]'); await esperar(p, '#form-distribucion .error', /No hay internet/); assert.deepEqual(p.errores, []);
  });
  await t.test('recurrentes: crea, se registra una sola vez, pausa y borra sin tocar lo ya registrado', async () => {
    g.sim.fijarHoy(new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10)); const p = await abrir(), n = movs().length; await pestaña(p, 'Ajustes'); await p.click('#ajustes >> text=recurrentes'); await p.click('#agregar-recurrente'); await p.click('#form-recurrente [type=submit]'); await esperar(p, '#form-recurrente .error', /nombre/);
    await p.fill('#form-recurrente [name=nombre]', 'Spotify'); await p.fill('#form-recurrente [name=monto]', '20.90'); assert.equal(await p.inputValue('#form-recurrente [name=categoria]'), 'Suscripciones'); await p.click('#form-recurrente [type=submit]'); await esperar(p, '#recurrentes-total', /S\/ 20\.90 al mes/);
    assert.match(await T(p, '#lista-recurrentes'), /Spotify.*Suscripciones, día \d+/); assert.equal(movs().length, n + 1, 'tocaba hoy'); g.sim.ctx.procesarRecurrentes(); assert.equal(movs().length, n + 1);
    await p.click('#nav >> text=Movimientos'); await fila(p, 'Spotify').waitFor(); await pestaña(p, 'Ajustes'); await p.click('#ajustes >> text=recurrentes'); await p.click('#lista-recurrentes >> text=Spotify'); await p.uncheck('#form-recurrente [name=activo]'); await p.click('#form-recurrente [type=submit]'); await esperar(p, '#lista-recurrentes', /En pausa/); await esperar(p, '#recurrentes-total', /no tienes/);
    await p.click('#lista-recurrentes >> text=Spotify'); await p.click('#borrar-recurrente'); await p.waitForSelector('#recurrentes:visible'); assert.equal(await p.locator('#lista-recurrentes li').count(), 0); assert.equal(movs().length, n + 1); assert.deepEqual(p.errores, []);
  });
});
