const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { preparar, falta, URL_API } = require('./navegador');
const docs = path.join(__dirname, '../docs');

test('sw.js guarda todos los archivos de la app y su versión está al día', () => {
  const sw = fs.readFileSync(docs + '/sw.js', 'utf8');
  const archivos = fs.readdirSync(docs, { recursive: true }).filter((a) => fs.statSync(path.join(docs, a)).isFile() && !/sw\.js|index\.html|\.txt|\.nojekyll/.test(a));
  for (const a of archivos) assert.ok(sw.includes(`'${a}'`), 'falta en sw.js: ' + a);
  assert.ok(require('./version').alDia, 'ejecuta: npm run version');
});

test('app en el navegador', { skip: falta }, async (t) => {
  let g, movs, abrir, teclear, boton, esperar, cerrar;
  before(async () => { ({ g, movs, abrir, teclear, boton, esperar, cerrar } = await preparar()); });
  after(() => cerrar());

  await t.test('en Safari de iPhone pide instalar; luego conecta y valida', async () => {
    const p = await abrir(false); await esperar(p, '#instalar', /pantalla de inicio/); await p.click('#seguir-navegador');
    await p.fill('#url', 'https://ejemplo.com'); await p.click('#conectar'); await esperar(p, '#conexion-error', /terminar en \/exec/);
    await p.fill('#url', 'Mi API: ' + URL_API + ' listo'); await p.fill('#token', 'abcd'); await p.click('#conectar'); await esperar(p, '#conexion-error', /24 caracteres y escribiste 4/);
    await p.fill('#token', 'aaaa-aaaa-aaaa-aaaa-aaaa-aaaa'); await p.click('#conectar'); await esperar(p, '#conexion-error', /no coincide/);
    g.modo = 'html'; await p.click('#conectar'); await esperar(p, '#conexion-error', /Cualquier usuario/); g.modo = 'normal';
    await p.fill('#token', g.sim.est.props.TOKEN.toUpperCase().replace(/-/g, ' ')); await p.click('#conectar'); await p.waitForSelector('#registro:visible');
    await p.click('#nav >> text=Movimientos'); await p.click('#engranaje'); await esperar(p, '#conexion-titulo', /Ajustes/); await p.click('#volver-conexion'); await p.waitForSelector('#movimientos:visible'); await p.click('#engranaje'); assert.equal(await p.inputValue('#token'), '', 'el token no se vuelve a mostrar'); assert.deepEqual(p.errores, []);
  });
  await t.test('registra gasto e ingreso sin preflight', async () => {
    g.metodos.length = 0; const p = await abrir(); await teclear(p, '1234.567'); assert.equal(await p.textContent('#cifra'), '1,234.56');
    await p.click('text=Comida'); await p.fill('#contexto', 'Menú'); await boton(p).click({ force: true }); await esperar(p, '#guardar', /Guardado ✓\s+S\/ 1,234\.56 en Comida/);
    assert.equal(await p.textContent('#cifra'), '0'); assert.equal(await p.inputValue('#contexto'), '');
    await p.click('.tipos >> text=Ingreso'); await teclear(p, '1500'); await p.click('text=Sueldo'); await boton(p).click({ force: true }); await esperar(p, '#guardar', /en Sueldo/);
    const m = movs(); assert.deepEqual(m.map((f) => [f[2], f[3], f[4], f[5]]), [['Gasto', 'Comida', 'Menú', 1234.56], ['Ingreso', 'Sueldo', '', 1500]]);
    assert.ok(!g.metodos.some((x) => x.startsWith('OPTIONS'))); assert.ok(g.metodos.some((x) => x.includes('googleusercontent'))); assert.deepEqual(p.errores, []);
  });
  await t.test('avisa si faltan datos y un doble toque no duplica', async () => {
    const p = await abrir(), n = movs().length; await boton(p).click({ force: true }); await esperar(p, '#aviso', /monto/); await teclear(p, '5'); await boton(p).click({ force: true }); await esperar(p, '#aviso', /categoría/);
    await p.click('text=Salud'); g.demora = 300; await boton(p).dblclick({ force: true }); await esperar(p, '#guardar', /Guardado ✓/); g.demora = 0; assert.equal(movs().length, n + 1);
  });
  await t.test('respuesta perdida: queda pendiente, sobrevive a cerrar la app y no se duplica', async () => {
    const p = await abrir(), n = movs().length; await teclear(p, '10'); await p.click('text=Compras'); g.modo = 'perderRespuesta'; await boton(p).click({ force: true }); await esperar(p, '#guardar', /Guardado en el teléfono/); await esperar(p, '#aviso', /1 sin enviar\. No se pudo llegar/);
    assert.equal(movs().length, n + 1, 'Google sí lo recibió'); await p.reload(); await esperar(p, '#aviso', /1 sin enviar/); g.modo = 'normal'; await p.click('#aviso-accion'); await p.waitForSelector('#aviso', { state: 'hidden' });
    assert.equal(movs().length, n + 1); assert.equal(await p.evaluate(() => localStorage['finanzas.cola']), '[]'); assert.deepEqual(p.errores, []);
  });
  await t.test('trae categorías nuevas de Config y escribe la fecha elegida', async () => {
    g.sim.libro.getSheetByName('Config').getRange('A14').setValue('Mascota'); const p = await abrir(); await p.waitForSelector('text=Mascota');
    await teclear(p, '3'); await p.click('text=Mascota'); await p.fill('#fecha', '2027-02-28'); assert.match(await p.textContent('#fecha-texto'), /28 feb/i); await boton(p).click({ force: true }); await esperar(p, '#guardar', /Mascota/);
    assert.equal(movs().at(-1)[1].toISOString().slice(0, 10), '2027-02-28'); assert.equal(await p.textContent('#fecha-texto'), 'Hoy');
  });
  await t.test('resumen: cifras, orden, cambio de mes y de año, copia local y sin internet', async () => {
    const p = await abrir(); await p.click('#nav >> text=Resumen');
    const T = (sel) => p.textContent(sel), ir = async (anio, mes) => { while (await T('#resumen .anio') !== anio) await p.click(Number(anio) > Number(await T('#resumen .anio')) ? '#resumen .siguiente' : '#resumen .anterior'); await p.selectOption('#resumen .selector-mes select', mes); };
    const id = require('crypto').randomUUID, x = (fecha, tipo, categoria, monto) => ({ id: id(), fecha, tipo, categoria, monto, contexto: '' });
    assert.ok(g.sim.api('crear', { transacciones: [x('2030-03-01', 'Gasto', 'Comida', 0.1), x('2030-03-31', 'Gasto', 'Comida', 0.2), x('2030-03-15', 'Gasto', 'Salud', 80), x('2030-03-02', 'Ingreso', 'Sueldo', 1000), x('2030-04-01', 'Gasto', 'Otros', 1500), x('2029-12-31', 'Gasto', 'Otros', 7)] }).ok);
    g.sim.api('guardarDistribucion', { anio: 2030, mes: 4, gastar: 600, ahorrar: 0, invertir: 0 });
    await ir('2030', '3'); await esperar(p, '#disponible', /^S\/ 919\.70$/); assert.equal(await T('#gastado'), 'S/ 80.30'); assert.equal(await T('#ingresado'), 'S/ 1,000.00');
    assert.deepEqual(await p.locator('#ranking li').allTextContents(), ['SaludS/ 80.00', 'ComidaS/ 0.30']);
    await p.click('#tendencia [data-mes="4"]'); assert.equal(await T('#disponible'), 'S/ −900.00'); assert.match(await T('#disponible-nota'), /600/); assert.equal(await p.inputValue('#resumen .selector-mes select'), '4'); assert.equal(await T('#tendencia-gastos'), 'S/ 1,500.00');
    await p.click('#lineas [data-mes="1"]'); assert.match(await T('#ranking-vacio'), /Sin gastos en enero/); await p.click('#resumen .anterior'); await esperar(p, '#gastado', /^S\/ 7\.00$/); assert.equal(await T('#resumen .anio'), '2029');
    await p.click('text=Ver en tabla'); assert.equal(await p.locator('#tabla-anual tr').last().textContent(), 'Dic0.007.00−7.00');
    // lo recién guardado se ve de inmediato, aunque ya no haya internet
    await ir('2030', '3'); await p.click('#nav >> text=Registrar'); await teclear(p, '9'); await p.click('text=Compras'); await p.fill('#fecha', '2030-03-05'); await boton(p).click({ force: true }); await esperar(p, '#guardar', /Guardado ✓/);
    await p.context().setOffline(true); await p.click('#nav >> text=Resumen'); assert.equal(await T('#gastado'), 'S/ 89.30');
    await p.click('#resumen .pie button'); await esperar(p, '#resumen .pie p', /No hay internet.*guardados hoy/); assert.equal(await T('#gastado'), 'S/ 89.30');
    await ir('2031', '1'); await esperar(p, '#resumen .pie p', /No se pudieron traer/); assert.equal(await p.isVisible('#resumen .datos'), false); await p.context().setOffline(false); await p.click('#resumen .pie button'); await p.waitForSelector('#resumen .datos:visible'); assert.deepEqual(p.errores, []);
  });
  await t.test('gráfico de líneas: un punto por mes, sin inventar ceros antes del primer dato ni en meses futuros', async () => {
    const p = await abrir(), hoy = new Date(Date.now() - 5 * 3600e3), anio = hoy.getUTCFullYear(), mes = hoy.getUTCMonth() + 1, n = (s) => p.locator('#lineas ' + s).count();
    const poner = async (a, movs) => { await p.evaluate(([a, m]) => { localStorage['finanzas.datos.' + a] = JSON.stringify({ actualizado: Date.now(), movimientos: m.map(([mes, tipo, monto], i) => ({ id: 'linea-' + a + i, fecha: `${a}-${mes}-10`, tipo, categoria: 'Otros', monto, contexto: '', origen: 'manual' })) }); }, [a, movs]); };
    await p.waitForFunction(() => localStorage['finanzas.config']); await p.context().setOffline(true);
    await poner(anio - 1, [['03', 'Gasto', 50], ['05', 'Ingreso', 200]]); await poner(anio, [['01', 'Gasto', 50]]); await poner(anio + 1, [['02', 'Gasto', 5], ['04', 'Gasto', 5]]); await poner(anio + 2, []);
    await p.click('#nav >> text=Resumen'); assert.equal(await n('.punto-gasto'), mes, 'hasta el mes actual'); assert.equal(await n('.punto-ingreso'), mes);
    const ir = async (b, a) => { while (await p.textContent('#resumen .anio') !== String(a)) await p.click('#resumen .' + b); };
    await ir('anterior', anio - 1); assert.equal(await n('.punto-gasto'), 10, 'marzo a diciembre'); assert.equal((await p.getAttribute('#lineas .linea-gasto', 'points')).split(' ').length, 10);
    await ir('siguiente', anio + 1); assert.equal(await n('.punto-gasto'), 3, 'febrero a abril'); await ir('siguiente', anio + 2); assert.equal(await n('circle'), 0); assert.deepEqual(p.errores, []);
  });
  await t.test('por día, categoría tocable y comparación con el mes anterior', async () => {
    const p = await abrir(), T = (x) => p.textContent(x);
    const poner = async (a, movs, plan = []) => p.evaluate(([a, m, plan]) => { localStorage['finanzas.datos.' + a] = JSON.stringify({ actualizado: Date.now(), movimientos: m.map(([fecha, tipo, categoria, monto], i) => ({ id: 'dia-' + a + i, fecha, tipo, categoria, monto, contexto: '', origen: 'manual' })) }); const c = JSON.parse(localStorage['finanzas.config']); c.distribuciones = plan; localStorage['finanzas.config'] = JSON.stringify(c); }, [a, movs, plan]);
    await p.waitForFunction(() => localStorage['finanzas.config']); await p.waitForTimeout(300); await p.context().setOffline(true);
    // 18 de marzo de 2027: quedan 14 días contando hoy.
    await p.clock.setFixedTime(new Date('2027-03-18T17:00:00Z')); const M = (m, d) => `2027-${m}-${d}`;
    await poner(2027, [[M('03', '02'), 'Ingreso', 'Sueldo', 1000], [M('03', '05'), 'Gasto', 'Comida', 100], [M('03', '18'), 'Gasto', 'Salud', 30], [M('03', '18'), 'Gasto', 'Inversión', 200], [M('03', '06'), 'Gasto', 'ahorros', 50], [M('03', '07'), 'Gasto', 'Otros', 20], [M('03', '08'), 'Gasto', 'Compras', 10],
      [M('02', '10'), 'Gasto', 'Comida', 60], [M('02', '18'), 'Gasto', 'Transporte', 40], [M('02', '19'), 'Gasto', 'Salud', 500], [M('02', '03'), 'Gasto', 'Inversiones', 900], [M('01', '30'), 'Gasto', 'Otros', 25], [M('01', '31'), 'Gasto', 'Otros', 70]]);
    await p.click('#nav >> text=Resumen'); for (let i = 0; i < 40 && !(await T('#resumen .anio') === '2027' && await p.inputValue('#resumen .selector-mes select') === '3'); i++) await p.click('#resumen .' + (await T('#resumen .anio') < '2027' || (await T('#resumen .anio') === '2027' && Number(await p.inputValue('#resumen .selector-mes select')) < 3) ? 'siguiente' : 'anterior'));
    assert.equal(await T('#disponible'), 'S/ 590.00'); assert.equal(await T('#diario-cifra'), 'S/ 42.14', '590 / 14, hacia abajo'); assert.match(await T('#diario-nota'), /Quedan 14 días/);
    // del 1 al 30 de cada mes (el 31 no cuenta), sin ahorro ni inversiones
    assert.equal(await T('#comparacion-titulo'), 'Gasto comparado con febrero'); assert.equal(await T('#comparacion-cifra'), 'S/ 440.00 menos'); assert.match(await T('#comparacion-nota'), /Del 1 al 30 .*Marzo todavía no termina/);
    const cols = () => p.locator('#comparacion > div').evaluateAll((d) => d.map((x) => [x.querySelector('.total').textContent, ...[...x.querySelectorAll('li span:first-child')].map((s) => s.textContent)]));
    assert.deepEqual(await cols(), [['S/ 160.00', 'Comida', 'Salud', 'Otros'], ['S/ 600.00', 'Salud', 'Comida', 'Transporte']]);
    // pie: sin ahorro ni inversiones, suma 100 y cada categoría conserva su color entre meses
    const claves = () => p.locator('#pie-claves li').evaluateAll((l) => l.map((x) => [x.querySelector('span').textContent, x.querySelector('b').textContent, x.querySelector('i').style.background])), pie = await claves();
    assert.deepEqual(pie.map((x) => x.slice(0, 2)), [['Comida', '63%'], ['Salud', '19%'], ['Otros', '12%'], ['Compras', '6%']]); assert.equal(await p.locator('#pie-gasto path').count(), 4); assert.equal(await T('#pie-total'), 'S/ 160.00'); assert.equal(new Set(pie.map((x) => x[2])).size, 4);
    await p.click('#resumen .anterior'); assert.deepEqual((await claves()).find((x) => x[0] === 'Comida')[2], pie[0][2]); await p.click('#resumen .anterior'); assert.equal(await p.locator('#pie-gasto circle').count(), 1, 'una sola categoría: círculo completo'); assert.equal((await claves())[0][1], '100%');
    await p.click('#resumen .siguiente'); await p.click('#resumen .siguiente'); await p.locator('#pie-gasto path').first().click(); await esperar(p, '#filtro-nombre', /Solo Comida/); await p.click('#nav >> text=Resumen');
    // tocar una categoría muestra solo sus gastos; la pestaña vuelve a mostrar todo
    await p.click('#ranking >> text=Comida'); await p.waitForSelector('#movimientos:visible'); assert.equal(await p.locator('#lista-movimientos li').count(), 1); assert.equal(await T('#filtro-total'), 'S/ 100.00'); await p.click('text=Ver todos'); assert.equal(await p.locator('#lista-movimientos li').count(), 7);
    await p.click('#nav >> text=Resumen'); await p.click('#ranking >> text=Salud'); await p.click('#lista-movimientos button'); await p.click('#editar >> text=Volver'); assert.equal(await p.locator('#lista-movimientos li').count(), 1, 'al volver de editar sigue el filtro'); await p.click('#nav >> text=Movimientos'); assert.equal(await p.locator('#lista-movimientos li').count(), 7);
    // mes pasado: completo y sin "Por día"; enero necesita diciembre del año anterior
    await p.click('#nav >> text=Resumen'); await p.click('#resumen .anterior'); assert.equal(await p.isVisible('#diario'), false); assert.equal(await T('#comparacion-cifra'), 'S/ 575.00 más'); assert.doesNotMatch(await T('#comparacion-nota'), /todavía/); assert.deepEqual(await cols(), [['S/ 600.00', 'Salud', 'Comida', 'Transporte'], ['S/ 25.00', 'Otros']]);
    await p.evaluate(() => localStorage.removeItem('finanzas.datos.2026')); await p.click('#resumen .anterior'); await esperar(p, '#comparacion-nota', /No se pudieron traer los datos de diciembre de 2026/);
    await p.context().setOffline(false); await p.click('#resumen .pie button'); await p.waitForSelector('#comparacion:visible'); assert.deepEqual(p.errores, []);
  });
  await t.test('el resumen coincide con las hojas de Google', async () => {
    g.sim.libro.getSheetByName('Config').getRange('B1').setValue(2030); const c = g.sim.calcular();
    assert.equal(Math.round(c('Marzo', 'N15') * 100), 91070); assert.equal(c('Abril', 'N15'), -900);
  });
  await t.test('de 9 a 12 categorías se ven todas, sin huecos ni texto cortado', async () => {
    for (const n of [9, 10, 11, 12]) for (const v of [{ width: 375, height: 647 }, { width: 393, height: 793 }]) {
      const p = await abrir(true, { viewport: v }); await p.waitForFunction(() => localStorage['finanzas.config']); await p.context().setOffline(true);
      const nombres = ['Compras', 'Comida', 'Transporte', 'Consumibles', 'Entretenimiento', 'Suscripciones', 'Salud', 'Educación', 'Otros', 'Servicios básicos', 'Mascota', 'Regalos'].slice(0, n);
      await p.evaluate((c) => { localStorage['finanzas.config'] = JSON.stringify({ ...JSON.parse(localStorage['finanzas.config']), categorias: c }); }, nombres); await p.click('#nav >> text=Resumen'); await p.click('#nav >> text=Registrar');
      const r = await p.evaluate(() => { const c = document.getElementById('categorias'), b = [...c.children], u = b.at(-1).getBoundingClientRect(); return { n: b.length, oculto: c.scrollHeight - c.clientHeight, hueco: Math.round(innerWidth - u.right), cortado: b.filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent), alto: document.documentElement.scrollHeight - innerHeight }; });
      assert.deepEqual(r, { n, oculto: 0, hueco: 0, cortado: [], alto: 0 }, JSON.stringify(v)); await p.context().close();
    }
  });
  await t.test('entra completa en pantallas chicas, sin desborde', async () => {
    for (const v of [{ width: 375, height: 647 }, { width: 390, height: 763 }, { width: 430, height: 839 }]) {
      const p = await abrir(true, { viewport: v }); await teclear(p, '999999.99');
      const d = await p.evaluate(() => { const e = document.documentElement, m = document.getElementById('monto'); return { alto: e.scrollHeight - innerHeight, ancho: e.scrollWidth - innerWidth, monto: 19 - m.firstElementChild.getBoundingClientRect().left, min: Math.min(...[...document.querySelectorAll('#registro button:not([hidden])')].filter((b) => b.offsetParent).map((b) => b.offsetHeight)) }; });
      await p.context().setOffline(true); await p.click('#categorias >> text=Comida'); await boton(p).click(); await esperar(p, '#aviso', /1 sin enviar\. No hay internet/); await teclear(p, '88888.88');
      const c = await p.evaluate(() => ({ alto: document.documentElement.scrollHeight - innerHeight, tapado: document.getElementById('guardar').getBoundingClientRect().bottom - document.getElementById('nav').getBoundingClientRect().top, pisa: document.getElementById('cifra').getBoundingClientRect().bottom - document.getElementById('contexto').getBoundingClientRect().top }));
      assert.ok(c.alto <= 0 && c.tapado <= 0.5 && c.pisa <= 12, 'con aviso: ' + JSON.stringify([v, c])); await p.context().setOffline(false);
      await p.click('#nav >> text=Resumen'); await p.waitForSelector('#tendencia svg'); const sobra = () => p.evaluate(() => Math.max(0, ...[...document.querySelectorAll('main:not([hidden]) *, #nav *')].map((e) => Math.ceil(e.getBoundingClientRect().right - innerWidth)))); assert.equal(await sobra(), 0);
      for (const ruta of [['#nav >> text=Resumen', '#abrir-distribucion'], ['#nav >> text=Movimientos'], ['#nav >> text=Recurrentes', '#agregar-recurrente'], ['#nav >> text=Resumen', '#engranaje']]) for (const paso of ruta) { await p.click(paso); assert.equal(await sobra(), 0, paso); }
      assert.ok(d.alto <= 0 && d.ancho <= 0 && d.monto <= 0 && d.min >= 44, JSON.stringify([v, d]));
    }
  });
});
