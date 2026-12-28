const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID: uuid } = require('crypto');
const { crear } = require('./simulador');
const nuevo = (o) => { const s = crear(o); s.ctx.setup(); return s; };
const gasto = (x = {}) => ({ id: uuid(), fecha: '2027-01-10', tipo: 'Gasto', categoria: 'Comida', contexto: 'Menú', monto: 12.5, ...x });
const movs = (s, anio = 2027) => s.api('listar', { anio }).datos.movimientos;

test('setup crea 15 hojas, token y un solo trigger; repetirlo no pierde nada', () => {
  const s = nuevo(); assert.equal(s.est.hojas.length, 15); assert.match(s.est.props.TOKEN, /^([a-km-np-z2-9]{4}-){5}[a-km-np-z2-9]{4}$/);
  s.api('crear', { transacciones: [gasto()] }); s.libro.getSheetByName('Config').getRange('A14').setValue('Mascota');
  const token = s.est.props.TOKEN; s.ctx.setup();
  assert.equal(s.est.hojas.length, 15); assert.equal(s.est.triggers.length, 1); assert.equal(s.est.props.TOKEN, token);
  assert.equal(movs(s).length, 1); assert.ok(s.api('inicio').datos.categorias.includes('Mascota'));
  assert.ok(!s.est.logs.join().includes(token));
});
test('GET responde sin token y no filtra datos', () => {
  const s = crear(); const get = (p) => JSON.parse(s.ctx.doGet({ parameter: p || {} }).getContent());
  assert.equal(get().ok, true); assert.equal(get({ prueba: 'hoja' }).ok, false);
  s.ctx.setup(); assert.equal(get({ prueba: 'hoja' }).ok, true);
  assert.ok(!JSON.stringify(get({ prueba: 'hoja' })).includes(s.est.props.TOKEN));
});
test('token: rechaza ausente o falso y tolera mayúsculas y espacios', () => {
  const s = nuevo();
  for (const t of [undefined, null, '', 'x', 5, {}]) assert.equal(JSON.parse(s.ctx.doPost({ postData: { contents: JSON.stringify({ token: t, accion: 'inicio' }) } }).getContent()).codigo, 'TOKEN');
  assert.ok(s.api('inicio', {}, ' ' + s.est.props.TOKEN.toUpperCase().replace(/-/g, ' ')).ok);
  assert.equal(crear().api('inicio', {}, 'x').codigo, 'SIN_CONFIG');
  assert.equal(JSON.parse(s.ctx.doPost({ postData: { contents: 'basura' } }).getContent()).codigo, 'DATOS');
  assert.equal(s.api('constructor').codigo, 'DATOS');
});
test('idempotencia: reintentos y repetidos en el mismo lote no duplican', () => {
  const s = nuevo(), t = gasto();
  assert.deepEqual(s.api('crear', { transacciones: [t, t] }).datos.resultados.map((r) => r.estado), ['guardado', 'duplicado']);
  assert.equal(s.api('crear', { transacciones: [t] }).datos.resultados[0].estado, 'duplicado'); assert.equal(movs(s).length, 1);
});
test('datos inválidos se rechazan sin bloquear a los válidos', () => {
  const s = nuevo();
  const malos = [{ monto: 0 }, { monto: -1 }, { monto: '5' }, { monto: null }, { fecha: '2027-02-30' }, { fecha: 'hoy' }, { tipo: 'X' }, { categoria: 'Nada' }, { categoria: 'Sueldo' }, { id: 'a b' }].map(gasto);
  const r = s.api('crear', { transacciones: [...malos, null, gasto()] }).datos.resultados;
  assert.equal(r.filter((x) => x.estado === 'rechazado').length, 11); assert.equal(r.at(-1).estado, 'guardado'); assert.equal(movs(s).length, 1);
});
test('la fecha no se corre y el texto con = no es fórmula', () => {
  const s = nuevo(), t = gasto({ fecha: '2027-12-31', contexto: '=1+1' }); s.api('crear', { transacciones: [t] });
  assert.equal(movs(s)[0].fecha, '2027-12-31'); assert.equal(movs(s)[0].contexto, '=1+1');
});
test('editar y borrar', () => {
  const s = nuevo(), t = gasto(), o = gasto(); s.api('crear', { transacciones: [t, o] });
  assert.ok(s.api('editar', { transaccion: { ...t, monto: 20, fecha: '2027-02-01' } }).ok);
  assert.equal(movs(s).find((x) => x.id === t.id).monto, 20); assert.equal(movs(s).find((x) => x.id === o.id).monto, 12.5);
  assert.equal(s.api('editar', { transaccion: gasto() }).codigo, 'NO_EXISTE');
  assert.ok(s.api('borrar', { id: t.id }).ok); assert.equal(s.api('borrar', { id: t.id }).datos.yaNoExistia, true); assert.equal(movs(s).length, 1);
});
test('crece más allá de las 1000 filas iniciales', () => {
  const s = nuevo(); for (let i = 0; i < 6; i++) assert.ok(s.api('crear', { transacciones: Array.from({ length: 200 }, () => gasto()) }).ok);
  assert.equal(movs(s).length, 1200);
});
test('reintenta si Google falla, y avisa si sigue fallando o está ocupado', () => {
  const s = nuevo(); s.est.fallosAbrir = 2; assert.ok(s.api('inicio').ok);
  s.est.fallosAbrir = 99; assert.equal(s.api('inicio').codigo, 'HOJA'); s.est.fallosAbrir = 0;
  s.est.ocupado = true; assert.equal(s.api('crear', { transacciones: [gasto()] }).codigo, 'OCUPADO');
});
test('recurrentes: sin duplicar, recupera días, fin de mes, pausa y borrado', () => {
  const s = nuevo({ hoy: '2027-01-15' }); const n = () => movs(s).map((m) => m.fecha).sort();
  const r = { id: uuid(), nombre: 'Spotify', monto: 20.9, categoria: 'Suscripciones', dia: 31, activo: true };
  assert.ok(s.api('guardarRecurrente', { recurrente: r }).ok); assert.deepEqual(n(), []);
  s.api('guardarRecurrente', { recurrente: { ...r, id: uuid(), nombre: 'Pasado', dia: 5 } }); assert.deepEqual(n(), [], 'el día 5 ya pasó');
  s.fijarHoy('2027-03-02'); s.ctx.procesarRecurrentes(); s.ctx.procesarRecurrentes();
  assert.deepEqual(n(), ['2027-01-31', '2027-02-05', '2027-02-28']);
  s.api('borrar', { id: movs(s).find((m) => m.fecha === '2027-02-28').id }); s.ctx.procesarRecurrentes(); assert.equal(n().length, 2, 'lo borrado no reaparece');
  s.api('guardarRecurrente', { recurrente: { ...r, activo: false } }); s.fijarHoy('2027-06-10'); s.ctx.procesarRecurrentes();
  assert.deepEqual(n(), ['2027-01-31', '2027-02-05', '2027-03-05', '2027-04-05', '2027-05-05', '2027-06-05']);
  s.api('guardarRecurrente', { recurrente: r }); assert.equal(n().length, 6, 'reactivar no cobra meses pasados');
  s.fijarHoy('2028-01-01'); s.ctx.procesarRecurrentes(); assert.ok(n().includes('2027-12-31'));
  s.api('borrarRecurrente', { id: r.id }); assert.equal(s.api('inicio').datos.recurrentes.length, 1);
});
test('las fórmulas de los meses y del resumen cuadran', () => {
  const s = nuevo();
  s.api('crear', { transacciones: [
    gasto({ fecha: '2027-01-31', monto: 30, contexto: 'B' }), gasto({ fecha: '2027-01-01', monto: 10, contexto: 'A' }),
    gasto({ categoria: 'Salud', monto: 5 }), gasto({ fecha: '2027-02-01', monto: 99 }), gasto({ fecha: '2026-01-10', monto: 1000 }), gasto({ fecha: '2027-12-31', monto: 7 }),
    gasto({ tipo: 'Ingreso', categoria: 'Sueldo', monto: 1000 }), gasto({ tipo: 'Ingreso', categoria: 'Otros ingresos', monto: 50, contexto: 'Clases' })] });
  s.api('guardarDistribucion', { anio: 2027, mes: 1, gastar: 1, ahorrar: 1, invertir: 1 });
  s.api('guardarDistribucion', { anio: 2027, mes: 1, gastar: 600, ahorrar: 300, invertir: 100 });
  let c = s.calcular(); const val = (h, o) => { for (const [k, v] of Object.entries(o)) assert.equal(c(h, k), v, h + '!' + k); };
  val('Enero', { A1: 'Enero 2027', B5: 'Comida', C5: 'A', D5: 10, D6: 5, D7: 30, F6: 'Comida', G6: 40, G11: 5, G5: 0, F13: 'Servicios básicos', F14: 'Otros', F15: '', G25: 45, J5: 1000, J7: 50, K7: 'Clases', J15: 1050, N5: 600, N8: 1000, N9: 50, N12: 1050, N13: 45, N14: 1005, N15: 555 });
  val('Febrero', { N13: 99, N15: -99 }); val('Marzo', { A5: 'Sin gastos este mes', K5: '' }); val('Diciembre', { N13: 7 });
  val('Resumen', { A1: 'Resumen 2027', B5: 1050, C17: 151, D17: 300, E17: 100, F17: 899, I10: 899 }); assert.ok(Math.abs(c('Resumen', 'I9') - 300 / 1050) < 1e-9);
  s.libro.getSheetByName('Config').getRange('B1').setValue(2026); c = s.calcular(); val('Enero', { A1: 'Enero 2026', N13: 1000, N5: 0 });
});
test('probarApi pasa y no deja rastros', () => { const s = nuevo(); s.ctx.probarApi(); assert.match(s.est.logs.at(-1), /TODO BIEN/); assert.equal(movs(s).length, 0); });
