/**
 * FINANZAS PERSONALES — backend en Google Apps Script
 *
 * Funciones que puedes ejecutar tú desde el editor:
 *   setup()               Crea las hojas, el token y el trigger diario. Se puede repetir sin perder datos.
 *   probarApi()           Escribe, edita y borra un gasto de prueba para confirmar que todo funciona.
 *   regenerarToken()      Cambia el token secreto (si se filtró). Luego hay que ponerlo de nuevo en el iPhone.
 *   procesarRecurrentes() Registra los gastos recurrentes que ya tocan (el trigger la llama sola cada día).
 *
 * Las funciones que terminan en "_" son internas.
 * El token NUNCA se escribe en este archivo: vive en las propiedades de la secuencia de comandos.
 */

const VERSION = '1.0.0';
const ZONA = 'America/Lima';
const ANIO_INICIAL = 2027;

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CATEGORIAS = ['Compras', 'Comida', 'Transporte', 'Consumibles', 'Entretenimiento',
  'Suscripciones', 'Salud', 'Educación', 'Servicios básicos', 'Otros'];
const FUENTES = ['Sueldo', 'Propina', 'Otros ingresos'];

const H_TRANS = 'Transacciones';
const H_CONFIG = 'Config';
const H_RESUMEN = 'Resumen';
const COLUMNAS = ['ID', 'Fecha', 'Tipo', 'Categoría', 'Contexto', 'Monto', 'Origen', 'Creado'];

const F_SOLES = '"S/ "#,##0.00';
const F_FECHA = 'dd/mm/yyyy';
const F_FECHA_HORA = 'dd/mm/yyyy hh:mm';
const FORMATOS_FILA = ['@', F_FECHA, '@', '@', '@', F_SOLES, '@', F_FECHA_HORA];

// Posiciones dentro de Config. Los datos empiezan en la fila 4.
const CFG = {
  FILA: 4,
  CATEGORIAS: { col: 1, filas: 20 },
  FUENTES: { col: 3, filas: 10 },
  RECURRENTES: { col: 5, filas: 50, ancho: 8 }, // ID, Nombre, Monto, Categoría, Día, Activo, Desde, Último mes
  DISTRIBUCION: { col: 14, filas: 300, ancho: 5 } // Año, Mes, Gastar, Ahorrar, Invertir
};

const TINTA = '#1c2a24';
const PAPEL = '#eef1ea';

/* ------------------------------------------------------------------ */
/* Web App                                                            */
/* ------------------------------------------------------------------ */

/** Prueba de vida. No pide token porque no devuelve ningún dato personal. */
function doGet(e) {
  const salida = { ok: true, app: 'finanzas', version: VERSION, mensaje: 'La API responde' };
  if (e && e.parameter && e.parameter.prueba === 'hoja') {
    try {
      const libro = libro_();
      const faltan = [H_TRANS, H_CONFIG, H_RESUMEN].concat(MESES)
        .filter(function (n) { return !libro.getSheetByName(n); });
      salida.ok = faltan.length === 0;
      salida.mensaje = salida.ok ? 'La API puede abrir tu Google Sheets' : 'Faltan hojas: ejecuta setup()';
    } catch (err) {
      salida.ok = false;
      salida.mensaje = err.message;
    }
  }
  return json_(salida);
}

/** Todas las operaciones reales entran por aquí: { token, accion, datos }. */
function doPost(e) {
  try {
    let pedido;
    try {
      pedido = JSON.parse(e.postData.contents);
    } catch (err) {
      throw error_('DATOS', 'La petición no tiene un formato válido.');
    }
    if (!pedido || typeof pedido !== 'object') throw error_('DATOS', 'La petición no tiene un formato válido.');
    validarToken_(pedido.token);
    const accion = Object.prototype.hasOwnProperty.call(ACCIONES, pedido.accion) && ACCIONES[pedido.accion];
    if (!accion) throw error_('DATOS', 'Acción desconocida.');
    const datos = pedido.datos || {};
    const resultado = accion.escribe
      ? conCandado_(function () { return accion.fn(datos); })
      : accion.fn(datos);
    return json_({ ok: true, datos: resultado });
  } catch (err) {
    if (!err.codigo) console.error(err.stack || err);
    return json_({ ok: false, codigo: err.codigo || 'SERVIDOR', error: err.message || String(err) });
  }
}

const ACCIONES = {
  inicio: { fn: inicio_ },
  listar: { fn: listar_ },
  crear: { fn: crear_, escribe: true },
  editar: { fn: editar_, escribe: true },
  borrar: { fn: borrar_, escribe: true },
  guardarDistribucion: { fn: guardarDistribucion_, escribe: true },
  guardarRecurrente: { fn: guardarRecurrente_, escribe: true },
  borrarRecurrente: { fn: borrarRecurrente_, escribe: true }
};

/* ------------------------------------------------------------------ */
/* Acciones                                                           */
/* ------------------------------------------------------------------ */

/** Todo lo que la app necesita al abrir, en una sola llamada. */
function inicio_(datos) {
  const config = leerConfig_();
  const anio = datos.anio === undefined ? config.anio : entero_(datos.anio, 2000, 2100, 'El año');
  config.version = VERSION;
  config.hoy = hoy_();
  config.movimientos = movimientos_(anio);
  config.anioMovimientos = anio;
  return config;
}

function listar_(datos) {
  const anio = entero_(datos.anio, 2000, 2100, 'El año');
  const mes = datos.mes === undefined ? null : entero_(datos.mes, 1, 12, 'El mes');
  return { movimientos: movimientos_(anio, mes) };
}

/**
 * Registra una o varias transacciones: { transacciones: [...] }.
 * Un ID que ya existe se ignora y se informa como "duplicado": reintentar nunca duplica.
 * Una transacción inválida no impide guardar las demás.
 */
function crear_(datos) {
  const lista = datos.transacciones;
  if (!Array.isArray(lista) || !lista.length) throw error_('DATOS', 'No llegó ninguna transacción.');
  if (lista.length > 200) throw error_('DATOS', 'Demasiadas transacciones en un solo envío.');
  const config = leerConfig_();
  const vistos = idsExistentes_();
  const nuevas = [];
  const resultados = lista.map(function (t) {
    const id = t && typeof t.id === 'string' ? t.id : null;
    try {
      const limpia = validarTransaccion_(t, config);
      if (vistos[limpia.id]) return { id: limpia.id, estado: 'duplicado' };
      vistos[limpia.id] = true;
      limpia.origen = 'manual';
      nuevas.push(limpia);
      return { id: limpia.id, estado: 'guardado' };
    } catch (err) {
      if (!err.codigo) throw err;
      return { id: id, estado: 'rechazado', error: err.message };
    }
  });
  agregarFilas_(nuevas);
  return { resultados: resultados };
}

function editar_(datos) {
  const limpia = validarTransaccion_(datos.transaccion, leerConfig_());
  const fila = filaDe_(limpia.id);
  if (!fila) throw error_('NO_EXISTE', 'Ese movimiento ya no existe.');
  // Solo Fecha..Monto: el ID, el origen y la fecha de creación no cambian.
  hoja_(H_TRANS).getRange(fila, 2, 1, 5)
    .setNumberFormats([FORMATOS_FILA.slice(1, 6)])
    .setValues([[serial_(limpia.fecha), limpia.tipo, texto_(limpia.categoria), texto_(limpia.contexto), limpia.monto]]);
  return { id: limpia.id };
}

function borrar_(datos) {
  const id = validarId_(datos.id);
  const fila = filaDe_(id);
  if (!fila) return { id: id, yaNoExistia: true };
  const hoja = hoja_(H_TRANS);
  // Sheets no permite borrar la última fila no congelada: se asegura una libre.
  if (hoja.getMaxRows() <= 2) hoja.insertRowsAfter(hoja.getMaxRows(), 100);
  hoja.deleteRow(fila);
  return { id: id };
}

function guardarDistribucion_(datos) {
  const anio = entero_(datos.anio, 2000, 2100, 'El año');
  const mes = entero_(datos.mes, 1, 12, 'El mes');
  const fila = [anio, mes, monto_(datos.gastar, true), monto_(datos.ahorrar, true), monto_(datos.invertir, true)];
  const tabla = leerTabla_(CFG.DISTRIBUCION);
  let i = tabla.findIndex(function (f) { return Number(f[0]) === anio && Number(f[1]) === mes; });
  if (i < 0) i = tabla.findIndex(function (f) { return f[0] === ''; });
  if (i < 0) throw error_('DATOS', 'La tabla de distribución está llena.');
  rangoTabla_(CFG.DISTRIBUCION, i, 1).setValues([fila]);
  return { anio: anio, mes: mes, gastar: fila[2], ahorrar: fila[3], invertir: fila[4] };
}

function guardarRecurrente_(datos) {
  const r = datos.recurrente || {};
  const id = validarId_(r.id);
  const nombre = String(r.nombre || '').trim().slice(0, 80);
  if (!nombre) throw error_('DATOS', 'Falta el nombre del gasto recurrente.');
  const monto = monto_(r.monto);
  const dia = entero_(r.dia, 1, 31, 'El día');
  const activo = r.activo !== false;
  if (leerConfig_().categorias.indexOf(r.categoria) < 0) throw error_('DATOS', 'La categoría no existe en Config.');

  const tabla = leerTabla_(CFG.RECURRENTES);
  let i = tabla.findIndex(function (f) { return f[0] === id; });
  const anterior = i >= 0 ? tabla[i] : null;
  if (i < 0) i = tabla.findIndex(function (f) { return f[0] === '' && f[1] === ''; });
  if (i < 0) throw error_('DATOS', 'La tabla de recurrentes está llena.');

  // Al crearlo o reactivarlo se cuenta desde hoy: no se cobran meses pasados.
  const reactivado = anterior && !esActivo_(anterior[5]) && activo;
  const desde = anterior && !reactivado && anterior[6] !== '' ? fechaTexto_(anterior[6]) : hoy_();
  const ultimo = anterior ? anterior[7] : '';
  rangoTabla_(CFG.RECURRENTES, i, 1).setValues([[id, texto_(nombre), monto, texto_(r.categoria), dia,
    activo ? 'Sí' : 'No', serial_(desde), ultimo]]);
  SpreadsheetApp.flush();
  registrarRecurrentes_();
  return { recurrentes: leerConfig_().recurrentes };
}

/** Quita la definición. Los gastos que ya registró se conservan. */
function borrarRecurrente_(datos) {
  const id = validarId_(datos.id);
  const i = leerTabla_(CFG.RECURRENTES).findIndex(function (f) { return f[0] === id; });
  if (i >= 0) rangoTabla_(CFG.RECURRENTES, i, 1).clearContent();
  return { id: id };
}

/* ------------------------------------------------------------------ */
/* Gastos recurrentes                                                 */
/* ------------------------------------------------------------------ */

/** La ejecuta el trigger cada día. Si Google se saltó un día, recupera lo pendiente. */
function procesarRecurrentes() {
  const n = conCandado_(registrarRecurrentes_);
  console.log('Gastos recurrentes registrados: ' + n);
}

/**
 * Doble protección contra duplicados: el ID fijo por mes (rec-<id>-AAAA-MM) y la columna
 * "Último mes", que además evita que reaparezca un cargo que borraste a propósito.
 */
function registrarRecurrentes_() {
  const hoy = hoy_();
  const mesHoy = numeroMes_(hoy);
  const vistos = idsExistentes_();
  const nuevas = [];
  const cambios = [];

  leerTabla_(CFG.RECURRENTES).forEach(function (f, i) {
    const nombre = sinApostrofo_(f[1]).trim();
    const monto = Number(f[2]);
    const dia = Number(f[4]);
    if (!nombre || !esActivo_(f[5]) || !(monto > 0) || !(dia >= 1 && dia <= 31)) return;
    const id = f[0] || Utilities.getUuid(); // por si lo escribiste a mano en Config
    const desde = f[6] === '' ? hoy : fechaTexto_(f[6]);
    let ultimo = Number(f[7]) || 0;

    let mes = Math.max(numeroMes_(desde), ultimo ? mesSiguiente_(ultimo) : 0);
    for (; mes <= mesHoy; mes = mesSiguiente_(mes)) {
      const anio = Math.floor(mes / 100);
      const m = mes % 100;
      const ultimoDia = new Date(Date.UTC(anio, m, 0)).getUTCDate();
      const fecha = anio + '-' + dos_(m) + '-' + dos_(Math.min(dia, ultimoDia));
      if (fecha > hoy) break;
      ultimo = mes;
      if (fecha < desde) continue;
      const idCargo = 'rec-' + id + '-' + anio + '-' + dos_(m);
      if (vistos[idCargo]) continue;
      vistos[idCargo] = true;
      nuevas.push({ id: idCargo, fecha: fecha, tipo: 'Gasto', categoria: String(f[3]) || 'Otros',
        contexto: nombre, monto: Math.round(monto * 100) / 100, origen: 'recurrente' });
    }
    if (id !== f[0] || f[6] === '' || ultimo !== (Number(f[7]) || 0)) {
      cambios.push({ i: i, id: id, desde: desde, ultimo: ultimo || '' });
    }
  });

  agregarFilas_(nuevas);
  SpreadsheetApp.flush(); // primero los gastos, después la marca de "ya registrado"
  const hoja = hoja_(H_CONFIG);
  cambios.forEach(function (c) {
    const fila = CFG.FILA + c.i;
    hoja.getRange(fila, CFG.RECURRENTES.col).setValue(c.id);
    hoja.getRange(fila, CFG.RECURRENTES.col + 6, 1, 2).setValues([[serial_(c.desde), c.ultimo]]);
  });
  return nuevas.length;
}

/* ------------------------------------------------------------------ */
/* Lectura y escritura de hojas                                       */
/* ------------------------------------------------------------------ */

/** Abre el libro por su ID. Reintenta porque Google a veces falla de forma pasajera. */
function libro_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw error_('SIN_CONFIG', 'Falta ejecutar setup() en Apps Script.');
  let ultimo;
  for (let intento = 0; intento < 3; intento++) {
    if (intento) Utilities.sleep(500 * intento);
    try {
      return SpreadsheetApp.openById(id);
    } catch (err) {
      ultimo = err;
    }
  }
  throw error_('HOJA', 'Google no pudo abrir la hoja de cálculo: ' + ultimo.message);
}

function hoja_(nombre) {
  const hoja = libro_().getSheetByName(nombre);
  if (!hoja) throw error_('SIN_CONFIG', 'Falta la hoja "' + nombre + '". Ejecuta setup() en Apps Script.');
  return hoja;
}

function rangoTabla_(def, indice, filas) {
  return hoja_(H_CONFIG).getRange(CFG.FILA + indice, def.col, filas, def.ancho || 1);
}

function leerTabla_(def) {
  return rangoTabla_(def, 0, def.filas).getValues();
}

function leerConfig_() {
  const lista = function (def) {
    return leerTabla_(def).map(function (f) { return String(f[0]).trim(); }).filter(String);
  };
  return {
    anio: Number(hoja_(H_CONFIG).getRange('B1').getValue()) || ANIO_INICIAL,
    categorias: lista(CFG.CATEGORIAS),
    fuentes: lista(CFG.FUENTES),
    recurrentes: leerTabla_(CFG.RECURRENTES)
      .filter(function (f) { return f[0] !== ''; })
      .map(function (f) {
        return { id: f[0], nombre: sinApostrofo_(f[1]), monto: Number(f[2]), categoria: String(f[3]),
          dia: Number(f[4]), activo: esActivo_(f[5]) };
      }),
    distribuciones: leerTabla_(CFG.DISTRIBUCION)
      .filter(function (f) { return f[0] !== ''; })
      .map(function (f) {
        return { anio: Number(f[0]), mes: Number(f[1]), gastar: Number(f[2]) || 0,
          ahorrar: Number(f[3]) || 0, invertir: Number(f[4]) || 0 };
      })
  };
}

function movimientos_(anio, mes) {
  const hoja = hoja_(H_TRANS);
  const n = hoja.getLastRow() - 1;
  if (n < 1) return [];
  const prefijo = anio + '-' + (mes ? dos_(mes) + '-' : '');
  return hoja.getRange(2, 1, n, COLUMNAS.length).getValues()
    .filter(function (f) { return f[0] !== '' && f[1] !== ''; })
    .map(function (f) {
      return { id: String(f[0]), fecha: fechaTexto_(f[1]), tipo: f[2], categoria: String(f[3]),
        contexto: sinApostrofo_(f[4]), monto: Number(f[5]), origen: f[6] };
    })
    .filter(function (t) { return t.fecha.indexOf(prefijo) === 0; });
}

function columnaIds_() {
  const hoja = hoja_(H_TRANS);
  const n = hoja.getLastRow() - 1;
  return n < 1 ? [] : hoja.getRange(2, 1, n, 1).getValues().map(function (f) { return String(f[0]); });
}

function idsExistentes_() {
  const mapa = Object.create(null);
  columnaIds_().forEach(function (id) { mapa[id] = true; });
  return mapa;
}

function filaDe_(id) {
  const i = columnaIds_().indexOf(id);
  return i < 0 ? 0 : i + 2;
}

function agregarFilas_(lista) {
  if (!lista.length) return;
  const hoja = hoja_(H_TRANS);
  const ahora = new Date();
  const primera = hoja.getLastRow() + 1;
  const sobran = hoja.getMaxRows() - (primera + lista.length - 1);
  if (sobran < 1) hoja.insertRowsAfter(hoja.getMaxRows(), 200 - sobran);
  hoja.getRange(primera, 1, lista.length, COLUMNAS.length)
    .setNumberFormats(lista.map(function () { return FORMATOS_FILA; }))
    .setValues(lista.map(function (t) {
      return [t.id, serial_(t.fecha), t.tipo, texto_(t.categoria), texto_(t.contexto), t.monto, t.origen, ahora];
    }));
}

/** Evita que dos escrituras simultáneas se pisen. */
function conCandado_(fn) {
  const candado = LockService.getScriptLock();
  if (!candado.tryLock(20000)) throw error_('OCUPADO', 'La hoja está ocupada. Intenta de nuevo en unos segundos.');
  try {
    const resultado = fn();
    SpreadsheetApp.flush();
    return resultado;
  } finally {
    candado.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Validación y utilidades                                            */
/* ------------------------------------------------------------------ */

function validarToken_(recibido) {
  const guardado = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!guardado) throw error_('SIN_CONFIG', 'Falta ejecutar setup() en Apps Script.');
  if (typeof recibido !== 'string' || normalizarToken_(recibido) !== normalizarToken_(guardado)) {
    throw error_('TOKEN', 'El token no es correcto.');
  }
}

/** Los guiones, espacios y mayúsculas no importan: el teclado del iPhone suele agregarlos. */
function normalizarToken_(t) {
  return t.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function validarTransaccion_(t, config) {
  if (!t || typeof t !== 'object') throw error_('DATOS', 'La transacción está vacía.');
  const limpia = { id: validarId_(t.id), fecha: validarFecha_(t.fecha), tipo: t.tipo,
    categoria: t.categoria, contexto: String(t.contexto || '').trim().slice(0, 200), monto: monto_(t.monto) };
  if (limpia.tipo !== 'Gasto' && limpia.tipo !== 'Ingreso') throw error_('DATOS', 'El tipo debe ser Gasto o Ingreso.');
  const validas = limpia.tipo === 'Gasto' ? config.categorias : config.fuentes;
  if (validas.indexOf(limpia.categoria) < 0) {
    throw error_('DATOS', 'La categoría "' + limpia.categoria + '" no existe en Config.');
  }
  return limpia;
}

function validarId_(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{8,80}$/.test(id)) throw error_('DATOS', 'El ID no es válido.');
  return id;
}

function validarFecha_(f) {
  const p = typeof f === 'string' && /^(20\d\d)-(\d\d)-(\d\d)$/.exec(f);
  if (p) {
    const d = new Date(Date.UTC(+p[1], +p[2] - 1, +p[3]));
    if (d.toISOString().slice(0, 10) === f) return f;
  }
  throw error_('DATOS', 'La fecha no es válida.');
}

function monto_(v, permiteCero) {
  const n = typeof v === 'number' ? Math.round(v * 100) / 100 : NaN;
  if (!(n >= 0 && n <= 9999999) || (n === 0 && !permiteCero)) throw error_('DATOS', 'El monto no es válido.');
  return n;
}

function entero_(v, min, max, nombre) {
  if (typeof v !== 'number' || Math.floor(v) !== v || v < min || v > max) {
    throw error_('DATOS', nombre + ' no es válido.');
  }
  return v;
}

/** Un texto que empieza con "=" se guardaría como fórmula: el apóstrofo lo fuerza a texto. */
function texto_(s) {
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}

/** Al leer, quita ese apóstrofo si Sheets lo conservó como parte del texto. */
function sinApostrofo_(v) {
  return String(v).replace(/^'(?=[=+\-@'])/, '');
}

/** AAAA-MM-DD -> número de serie de Sheets. Así ninguna zona horaria puede mover el día. */
function serial_(fecha) {
  const p = fecha.split('-').map(Number);
  return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000 + 25569;
}

function fechaTexto_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, ZONA, 'yyyy-MM-dd');
  if (typeof v === 'number') return new Date(Math.round((Math.floor(v) - 25569) * 86400000)).toISOString().slice(0, 10);
  return String(v);
}

function hoy_() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd'); }
function dos_(n) { return (n < 10 ? '0' : '') + n; }
function numeroMes_(fecha) { return Number(fecha.slice(0, 4)) * 100 + Number(fecha.slice(5, 7)); }
function mesSiguiente_(m) { return m % 100 === 12 ? m + 89 : m + 1; }
function esActivo_(v) { return v === true || /^s[ií]$/i.test(String(v).trim()); }

function error_(codigo, mensaje) {
  const err = new Error(mensaje);
  err.codigo = codigo;
  return err;
}

function json_(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* Instalación                                                        */
/* ------------------------------------------------------------------ */

function setup() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  if (!libro) throw new Error('Abre Apps Script desde tu Google Sheets: Extensiones > Apps Script.');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SHEET_ID', libro.getId());

  libro.setSpreadsheetTimeZone(ZONA);
  try { libro.setSpreadsheetLocale('es_PE'); } catch (err) { console.warn('No se pudo fijar la región Perú: ' + err.message); }

  crearTransacciones_(libro);
  crearConfig_(libro);
  MESES.forEach(function (nombre, i) { crearMes_(libro, nombre, i + 1); });
  crearResumen_(libro);

  // Quita la hoja vacía con la que nace todo libro nuevo.
  ['Hoja 1', 'Hoja1', 'Sheet1'].forEach(function (n) {
    const h = libro.getSheetByName(n);
    if (h && h.getLastRow() === 0) libro.deleteSheet(h);
  });

  if (!props.getProperty('TOKEN')) props.setProperty('TOKEN', nuevoToken_());

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'procesarRecurrentes') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('procesarRecurrentes').timeBased().everyDays(1).atHour(5).inTimezone(ZONA).create();

  SpreadsheetApp.flush();
  console.log('✓ Setup completo: ' + libro.getSheets().length + ' hojas listas en "' + libro.getName() + '".');
  console.log('✓ El token está en Configuración del proyecto > Propiedades de la secuencia de comandos.');
}

function regenerarToken() {
  PropertiesService.getScriptProperties().setProperty('TOKEN', nuevoToken_());
  console.log('✓ Token nuevo creado. El anterior ya no funciona: cópialo otra vez en tu iPhone.');
}

/** 24 caracteres (120 bits) sin letras confusas, en grupos de 4 para copiarlo fácil. */
function nuevoToken_() {
  const letras = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    Utilities.getUuid() + Utilities.getUuid());
  return bytes.slice(0, 24).map(function (b) { return letras[b & 31]; }).join('').match(/.{4}/g).join('-');
}

function hojaNueva_(libro, nombre) {
  return libro.getSheetByName(nombre) || libro.insertSheet(nombre, libro.getSheets().length);
}

function encabezado_(rango) {
  rango.setFontWeight('bold').setBackground(PAPEL).setFontColor(TINTA);
}

function titulo_(rango) {
  rango.setFontWeight('bold').setFontSize(11).setFontColor(TINTA);
}

function crearTransacciones_(libro) {
  const hoja = hojaNueva_(libro, H_TRANS);
  hoja.getRange(1, 1, 1, COLUMNAS.length).setValues([COLUMNAS]);
  encabezado_(hoja.getRange(1, 1, 1, COLUMNAS.length));
  hoja.setFrozenRows(1);
  FORMATOS_FILA.forEach(function (f, i) {
    hoja.getRange(2, i + 1, hoja.getMaxRows() - 1, 1).setNumberFormat(f);
  });
  [110, 95, 80, 130, 240, 100, 95, 130].forEach(function (w, i) { hoja.setColumnWidth(i + 1, w); });
}

/** Los valores solo se escriben la primera vez: repetir setup() respeta tus cambios. */
function crearConfig_(libro) {
  const existia = !!libro.getSheetByName(H_CONFIG);
  const hoja = hojaNueva_(libro, H_CONFIG);
  const F = CFG.FILA;
  const rec = CFG.RECURRENTES;
  const dis = CFG.DISTRIBUCION;
  if (!existia || hoja.getLastRow() === 0) {
    hoja.getRange('A1:B1').setValues([['Año', ANIO_INICIAL]]);
    hoja.getRange(F, CFG.CATEGORIAS.col, CATEGORIAS.length, 1).setValues(CATEGORIAS.map(function (c) { return [c]; }));
    hoja.getRange(F, CFG.FUENTES.col, FUENTES.length, 1).setValues(FUENTES.map(function (c) { return [c]; }));
  }
  const cabeceras = [
    [CFG.CATEGORIAS.col, ['Categorías de gasto']],
    [CFG.FUENTES.col, ['Fuentes de ingreso']],
    [rec.col, ['ID recurrente', 'Nombre', 'Monto', 'Categoría', 'Día', 'Activo', 'Desde', 'Último mes']],
    [dis.col, ['Año', 'Mes', 'Para gastar', 'Para ahorrar', 'Para invertir']]
  ];
  cabeceras.forEach(function (c) {
    const r = hoja.getRange(F - 1, c[0], 1, c[1].length);
    r.setValues([c[1]]);
    encabezado_(r);
  });
  titulo_(hoja.getRange('A1:B1'));
  hoja.getRange('B1').setNumberFormat('0');
  hoja.getRange(2, rec.col).setValue('Gastos recurrentes');
  hoja.getRange(2, dis.col).setValue('Distribución mensual');
  titulo_(hoja.getRange(2, rec.col));
  titulo_(hoja.getRange(2, dis.col));
  hoja.getRange(F, rec.col, rec.filas, 2).setNumberFormat('@');
  hoja.getRange(F, rec.col + 2, rec.filas, 1).setNumberFormat(F_SOLES);
  hoja.getRange(F, rec.col + 4, rec.filas, 1).setNumberFormat('0');
  hoja.getRange(F, rec.col + 6, rec.filas, 1).setNumberFormat(F_FECHA);
  hoja.getRange(F, rec.col + 7, rec.filas, 1).setNumberFormat('0');
  hoja.getRange(F, dis.col, dis.filas, 2).setNumberFormat('0');
  hoja.getRange(F, dis.col + 2, dis.filas, 3).setNumberFormat(F_SOLES);
  hoja.setFrozenRows(F - 1);
  hoja.setColumnWidth(CFG.CATEGORIAS.col, 160);
  hoja.setColumnWidth(CFG.FUENTES.col, 150);
}

/**
 * Las fórmulas usan ";" (válido en cualquier región) y columnas completas,
 * para que borrar o insertar filas en Transacciones nunca las rompa.
 */
function formulasMes_(m) {
  const T = "Transacciones!";
  const anio = 'Config!$B$1';
  const ini = 'DATE(' + anio + ';' + m + ';1)';
  const fin = 'DATE(' + anio + ';' + (m + 1) + ';1)';
  const enMes = T + '$B:$B;">="&' + ini + ';' + T + '$B:$B;"<"&' + fin;
  const suma = function (tipo, celda) {
    return 'SUMIFS(' + T + '$F:$F;' + T + '$C:$C;"' + tipo + '";' + (celda ? T + '$D:$D;' + celda + ';' : '') + enMes + ')';
  };
  const filtro = function (rango, tipo, celda) {
    return 'FILTER(' + T + rango + ';' + T + '$C:$C="' + tipo + '";' +
      (celda ? T + '$D:$D=' + celda + ';' : '') + T + '$B:$B>=' + ini + ';' + T + '$B:$B<' + fin + ')';
  };
  const rangoDis = function (n) {
    const col = String.fromCharCode(64 + CFG.DISTRIBUCION.col + n);
    return 'Config!$' + col + '$' + CFG.FILA + ':$' + col + '$' + (CFG.FILA + CFG.DISTRIBUCION.filas - 1);
  };
  const delMes = rangoDis(0) + ';' + anio + ';' + rangoDis(1) + ';' + m;
  const dist = function (n) { return '=SUMIFS(' + rangoDis(n) + ';' + delMes + ')'; };

  const categorias = [];
  for (let i = 0; i < CFG.CATEGORIAS.filas; i++) {
    const f = 5 + i;
    const origen = 'Config!$A$' + (CFG.FILA + i);
    categorias.push(['=IF(' + origen + '="";"";' + origen + ')', '=IF($F' + f + '="";"";' + suma('Gasto', '$F' + f) + ')']);
  }
  const fuentes = [];
  for (let i = 0; i < CFG.FUENTES.filas; i++) {
    const f = 5 + i;
    const origen = 'Config!$C$' + (CFG.FILA + i);
    fuentes.push(['=IF(' + origen + '="";"";' + origen + ')',
      '=IF($I' + f + '="";"";' + suma('Ingreso', '$I' + f) + ')',
      '=IF($I' + f + '="";"";IFERROR(TEXTJOIN(", ";TRUE;' + filtro('$E:$E', 'Ingreso', '$I' + f) + ');""))']);
  }
  return {
    titulo: '="' + MESES[m - 1] + ' "&' + anio,
    lista: '=IFERROR(SORT(CHOOSECOLS(' + filtro('$B:$F', 'Gasto') + ';1;3;4;5);1;TRUE);"Sin gastos este mes")',
    categorias: categorias,
    totalGastos: '=' + suma('Gasto'),
    fuentes: fuentes,
    totalIngresos: '=' + suma('Ingreso'),
    distribucion: [
      ['Para gastar', dist(2)],
      ['Para ahorrar', dist(3)],
      ['Para invertir', dist(4)],
      ['Total asignado', '=SUM($N$5:$N$7)'],
      ['Sin asignar', '=$N$12-$N$8']
    ],
    balance: [
      ['Ingresos', '=' + suma('Ingreso')],
      ['Gastos', '=' + suma('Gasto')],
      ['Balance', '=$N$12-$N$13'],
      ['Disponible', '=IF(COUNTIFS(' + delMes + ')>0;$N$5-$N$13;$N$14)']
    ]
  };
}

function crearMes_(libro, nombre, m) {
  const hoja = hojaNueva_(libro, nombre);
  const f = formulasMes_(m);
  hoja.clear();
  hoja.getRange('A1').setFormula(f.titulo).setFontSize(16).setFontWeight('bold').setFontColor(TINTA);
  [['A3', 'Gastos del mes'], ['F3', 'Gasto por categoría'], ['I3', 'Ingresos por fuente'],
    ['M3', 'Distribución'], ['M11', 'Balance del mes']].forEach(function (t) {
    titulo_(hoja.getRange(t[0]).setValue(t[1]));
  });
  [['A4:D4', ['Fecha', 'Categoría', 'Contexto', 'Monto']], ['F4:G4', ['Categoría', 'Monto']],
    ['I4:K4', ['Fuente', 'Monto', 'Contexto']], ['M4:N4', ['Destino', 'Monto']]].forEach(function (t) {
    encabezado_(hoja.getRange(t[0]).setValues([t[1]]));
  });
  hoja.getRange('A5').setFormula(f.lista);
  hoja.getRange(5, 6, f.categorias.length, 2).setFormulas(f.categorias);
  hoja.getRange('F25').setValue('Total');
  hoja.getRange('G25').setFormula(f.totalGastos);
  hoja.getRange(5, 9, f.fuentes.length, 3).setFormulas(f.fuentes);
  hoja.getRange('I15').setValue('Total');
  hoja.getRange('J15').setFormula(f.totalIngresos);
  hoja.getRange(5, 13, f.distribucion.length, 2).setValues(f.distribucion);
  hoja.getRange(12, 13, f.balance.length, 2).setValues(f.balance);
  ['F25:G25', 'I15:J15', 'M8:N8', 'M14:N15'].forEach(function (r) { hoja.getRange(r).setFontWeight('bold'); });
  hoja.getRange('A5:A').setNumberFormat(F_FECHA).setHorizontalAlignment('left');
  ['D5:D', 'G5:G', 'J5:J', 'N5:N'].forEach(function (r) { hoja.getRange(r).setNumberFormat(F_SOLES); });
  hoja.setFrozenRows(4);
  [95, 130, 220, 100, 30, 140, 100, 30, 130, 100, 200, 30, 120, 110].forEach(function (w, i) {
    hoja.setColumnWidth(i + 1, w);
  });
  avisarAlEditar_(hoja);
}

function crearResumen_(libro) {
  const hoja = hojaNueva_(libro, H_RESUMEN);
  hoja.clear();
  hoja.getRange('A1').setFormula('="Resumen "&Config!$B$1').setFontSize(16).setFontWeight('bold').setFontColor(TINTA);
  const cab = ['Mes', 'Ingresos', 'Gastos', 'Ahorrado', 'Invertido', 'Balance'];
  encabezado_(hoja.getRange('A4:F4').setValues([cab]));
  hoja.getRange('A5:F16').setValues(MESES.map(function (n) {
    return [n].concat(['12', '13', '6', '7', '14'].map(function (f) { return '=' + n + '!$N$' + f; }));
  }));
  hoja.getRange('A17:F17').setValues([['Total'].concat(['B', 'C', 'D', 'E', 'F'].map(function (c) {
    return '=SUM(' + c + '5:' + c + '16)';
  }))]).setFontWeight('bold');
  encabezado_(hoja.getRange('H4:I4').setValues([['Indicador del año', 'Valor']]));
  hoja.getRange('H5:I10').setValues([
    ['Total ingresos', '=$B$17'], ['Total gastos', '=$C$17'], ['Total ahorrado', '=$D$17'],
    ['Total invertido', '=$E$17'], ['Tasa de ahorro', '=IF($B$17=0;0;$D$17/$B$17)'], ['Balance', '=$F$17']
  ]);
  hoja.getRange('B5:F17').setNumberFormat(F_SOLES);
  hoja.getRange('I5:I10').setNumberFormat(F_SOLES);
  hoja.getRange('I9').setNumberFormat('0.0%');
  hoja.setFrozenRows(4);
  [110, 110, 110, 110, 110, 110, 30, 150, 120].forEach(function (w, i) { hoja.setColumnWidth(i + 1, w); });
  avisarAlEditar_(hoja);
}

/** Las vistas son solo fórmulas: Sheets avisará si intentas escribir encima. */
function avisarAlEditar_(hoja) {
  hoja.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
  hoja.protect().setDescription('Vista automática: se calcula desde Transacciones').setWarningOnly(true);
}

/* ------------------------------------------------------------------ */
/* Prueba completa desde el editor                                    */
/* ------------------------------------------------------------------ */

/** Usa el mismo camino que la app (doPost con token) y borra lo que crea. */
function probarApi() {
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  const llamar = function (accion, datos, tokenUsado) {
    return JSON.parse(doPost({ postData: { contents: JSON.stringify({
      token: tokenUsado || token, accion: accion, datos: datos }) } }).getContent());
  };
  const revisar = function (nombre, pasa, respuesta) {
    if (!pasa) throw new Error('✗ ' + nombre + ' — respuesta: ' + JSON.stringify(respuesta).slice(0, 300));
    console.log('✓ ' + nombre);
  };
  let r = llamar('inicio', {}, 'token-falso');
  revisar('Rechaza un token incorrecto', !r.ok && r.codigo === 'TOKEN', r);
  r = llamar('inicio', {});
  revisar('Lee la configuración', r.ok && r.datos.categorias.length > 0 && r.datos.fuentes.length > 0, r);

  const anio = r.datos.anio;
  const t = { id: Utilities.getUuid(), fecha: anio + '-01-01', tipo: 'Gasto',
    categoria: r.datos.categorias[0], contexto: 'PRUEBA (se borra sola)', monto: 1.5 };
  const buscar = function () {
    return llamar('listar', { anio: anio, mes: 1 }).datos.movimientos.filter(function (x) { return x.id === t.id; });
  };
  try {
    r = llamar('crear', { transacciones: [t] });
    revisar('Guarda un gasto', r.ok && r.datos.resultados[0].estado === 'guardado', r);
    r = llamar('crear', { transacciones: [t] });
    revisar('Ignora el mismo gasto repetido', r.ok && r.datos.resultados[0].estado === 'duplicado', r);
    r = buscar();
    revisar('Lo lee una sola vez, con su fecha y monto', r.length === 1 && r[0].fecha === t.fecha && r[0].monto === 1.5, r);
    t.monto = 2.75;
    r = llamar('editar', { transaccion: t });
    revisar('Lo edita', r.ok && buscar()[0].monto === 2.75, r);
    SpreadsheetApp.flush();
    [H_RESUMEN].concat(MESES).forEach(function (n) {
      const errores = [].concat.apply([], hoja_(n).getDataRange().getDisplayValues())
        .filter(function (v) { return v.charAt(0) === '#'; });
      revisar('Fórmulas de ' + n + ' sin errores', errores.length === 0, errores);
    });
    const enero = hoja_(MESES[0]).getDataRange().getDisplayValues();
    revisar('El gasto aparece en la hoja Enero', enero.some(function (f) { return f[2] === t.contexto; }), enero.slice(4, 6));
  } finally {
    r = llamar('borrar', { id: t.id });
  }
  revisar('Lo borra', r.ok && buscar().length === 0, r);
  console.log('✓ TODO BIEN: la API funciona.');
}
