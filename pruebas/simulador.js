// Simulación mínima de Google Apps Script para ejecutar Codigo.gs fuera de Google.
// Es estricta a propósito: un rango fuera de la hoja o de tamaño distinto lanza error, como en Sheets.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { HyperFormula, FunctionPlugin, FunctionArgumentType, SimpleRangeValue, CellError, ErrorType, ArraySize } = require('hyperformula');

const colNum = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const esFecha = (f) => /y/.test(f || '');
const LIMA = 5 * 3600000;

class Hoja {
  constructor(nombre) { this.nombre = nombre; this.v = new Map(); this.f = new Map(); this.filas = 1000; this.cols = 26; this.congeladas = 0; this.prot = []; }
  getName() { return this.nombre; }
  getMaxRows() { return this.filas; }
  getLastRow() { let m = 0; for (const [k, v] of this.v) if (v !== '') m = Math.max(m, +k.split(',')[0]); return m; }
  insertRowsAfter(_, n) { this.filas += n; return this; }
  deleteRow(r) {
    if (this.filas - this.congeladas <= 1) throw new Error('No se pueden borrar todas las filas no congeladas');
    for (const mapa of ['v', 'f']) {
      const nuevo = new Map();
      for (const [k, v] of this[mapa]) { const [a, b] = k.split(',').map(Number); if (a !== r) nuevo.set((a > r ? a - 1 : a) + ',' + b, v); }
      this[mapa] = nuevo;
    }
    this.filas--;
  }
  setFrozenRows(n) { this.congeladas = n; } setColumnWidth() {} clear() { this.v.clear(); this.f.clear(); }
  getDataRange() {
    const c = calcular(this.todas());
    return { getDisplayValues: () => Array.from({ length: 40 }, (_, i) => [...'ABCDEFGHIJKLMN'].map((l) => { const v = c(this.nombre, l + (i + 1)); return v && v.value ? String(v.value) : String(v ?? ''); })) };
  }
  getProtections() { return this.prot.slice(); }
  protect() { const p = { setDescription: () => p, setWarningOnly: () => p, remove: () => { this.prot = this.prot.filter((x) => x !== p); } }; this.prot.push(p); return p; }
  getRange(a, b, c = 1, d = 1) {
    if (typeof a === 'string') {
      const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?$/.exec(a); if (!m) throw new Error('A1 inválido ' + a);
      const r = +m[2], k = colNum(m[1]), r2 = m[3] ? (m[4] ? +m[4] : this.filas) : r, k2 = m[3] ? colNum(m[3]) : k;
      return new Rango(this, r, k, r2 - r + 1, k2 - k + 1);
    }
    return new Rango(this, a, b, c, d);
  }
}
class Rango {
  constructor(h, r, c, nr, nc) {
    if (![r, c, nr, nc].every((x) => Number.isInteger(x) && x >= 1) || r + nr - 1 > h.filas || c + nc - 1 > h.cols) throw new Error(`Rango fuera de la hoja ${h.nombre}: ${[r, c, nr, nc]}`);
    Object.assign(this, { h, r, c, nr, nc });
  }
  cada(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(i, j, (this.r + i) + ',' + (this.c + j)); return this; }
  medir(m) { if (m.length !== this.nr || m.some((f) => f.length !== this.nc)) throw new Error(`Tamaño distinto en ${this.h.nombre}: ${m.length}x${m[0].length} vs ${this.nr}x${this.nc}`); }
  setValues(m) {
    this.medir(m);
    return this.cada((i, j, k) => {
      let v = m[i][j]; if (v === undefined || v === null) throw new Error('Valor vacío no permitido');
      if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') v = (v.getTime() - LIMA) / 86400000 + 25569;
      if (typeof v === 'string' && v[0] === "'") v = { t: v.slice(1) };
      this.h.v.set(k, v);
    });
  }
  setValue(v) { return this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(v))); }
  setFormulas(m) { m.flat().forEach((f) => { if (f[0] !== '=') throw new Error('Fórmula sin ='); }); return this.setValues(m); }
  setFormula(f) { return this.setFormulas([[f]]); }
  getValues() {
    const m = Array.from({ length: this.nr }, () => []);
    this.cada((i, j, k) => {
      let v = this.h.v.has(k) ? this.h.v.get(k) : '';
      if (v && v.t !== undefined) v = v.t;
      if (typeof v === 'number' && esFecha(this.h.f.get(k))) v = new this.h.Date((v - 25569) * 86400000 + LIMA);
      m[i][j] = v;
    });
    return m;
  }
  getValue() { return this.getValues()[0][0]; }
  setNumberFormats(m) { this.medir(m); return this.cada((i, j, k) => this.h.f.set(k, m[i][j])); }
  setNumberFormat(f) { return this.cada((i, j, k) => this.h.f.set(k, f)); }
  clearContent() { return this.cada((i, j, k) => this.h.v.delete(k)); }
}
for (const m of ['setFontWeight', 'setBackground', 'setFontColor', 'setFontSize', 'setHorizontalAlignment']) Rango.prototype[m] = function () { return this; };

function crear({ hoy = '2027-01-15' } = {}) {
  const est = { ahora: Date.parse(hoy + 'T15:00:00Z'), props: {}, hojas: [new Hoja('Hoja 1')], triggers: [], fallosAbrir: 0, ocupado: false, logs: [] };
  class Fecha extends Date { constructor(...a) { a.length ? super(...a) : super(est.ahora); } static now() { return est.ahora; } }
  est.hojas[0].Date = Fecha;
  Hoja.prototype.todas = () => est.hojas;
  const libro = {
    getId: () => 'LIBRO', getName: () => 'Finanzas', getSheets: () => est.hojas,
    getSheetByName: (n) => est.hojas.find((h) => h.nombre === n) || null,
    insertSheet: (n) => { const h = new Hoja(n); h.Date = Fecha; est.hojas.push(h); return h; },
    deleteSheet: (h) => { est.hojas = est.hojas.filter((x) => x !== h); },
    setSpreadsheetTimeZone() {}, setSpreadsheetLocale() {}
  };
  const cadena = (o) => new Proxy(o, { get: (t, k, p) => k === 'create' ? () => est.triggers.push({ getHandlerFunction: () => t.fn }) : () => p });
  const ctx = {
    Date: Fecha,
    console: { log: (m) => est.logs.push(m), warn: (m) => est.logs.push(m), error: (m) => est.logs.push(m) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => libro, flush() {}, ProtectionType: { SHEET: 1 },
      openById: (id) => { if (est.fallosAbrir-- > 0) throw new Error('Service Spreadsheets failed while accessing document'); if (id !== 'LIBRO') throw new Error('ID malo'); return libro; }
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => est.props[k] ?? null, setProperty: (k, v) => { est.props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !est.ocupado, releaseLock() {} }) },
    Utilities: {
      sleep() {}, getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 },
      computeDigest: (_, t) => [...crypto.createHash('sha256').update(t).digest()].map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d) => new Date(d.getTime() - LIMA).toISOString().slice(0, 10)
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType() { return this; }, getContent: () => t }) },
    ScriptApp: { getProjectTriggers: () => est.triggers.slice(), deleteTrigger: (t) => { est.triggers = est.triggers.filter((x) => x !== t); }, newTrigger: (fn) => cadena({ fn }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Codigo.gs'), 'utf8'), ctx);
  const api = (accion, datos = {}, token = est.props.TOKEN) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ token, accion, datos }) } }).getContent());
  return { ctx, est, libro, api, fijarHoy: (d) => { est.ahora = Date.parse(d + 'T15:00:00Z'); }, calcular: () => calcular(est.hojas) };
}

// HyperFormula no trae SORT ni CHOOSECOLS, y su FILTER/IFERROR no aceptan tablas como los de Google Sheets.
const ALTO = 60;
const vacio = (v) => (typeof v === 'symbol' || v === null ? '' : v);
const tabla = (f) => SimpleRangeValue.onlyValues(f);
class Extra extends FunctionPlugin {
  filtrar(ast, st) {
    return this.runFunction(ast.args, st, this.metadata('FILTER'), (r, ...conds) => {
      const filas = r.data.filter((_, i) => conds.every((c) => c.data[i][0] === true)).map((f) => f.map(vacio));
      return filas.length ? tabla(filas) : new CellError(ErrorType.NA, 'FILTER sin resultados');
    });
  }
  ordenar(ast, st) { return this.runFunction(ast.args, st, this.metadata('SORT'), (r, c) => tabla(r.data.slice().sort((a, b) => a[c - 1] - b[c - 1]))); }
  elegir(ast, st) { return this.runFunction(ast.args, st, this.metadata('CHOOSECOLS'), (r, ...c) => tabla(r.data.map((f) => c.map((i) => f[i - 1])))); }
  siError(ast, st) {
    let v = this.evaluateAst(ast.args[0], st);
    if (v instanceof CellError) v = this.evaluateAst(ast.args[1], st);
    if (!this.esTabla(ast.args[0])) return v;
    const filas = v instanceof SimpleRangeValue ? v.data : [[v]];
    return tabla(Array.from({ length: ALTO }, (_, i) => Array.from({ length: 4 }, (_, j) => filas[i]?.[j] ?? '')));
  }
  esTabla(a) { return a.procedureName === 'SORT'; }
  tam(ast) { return this.esTabla(ast.args[0]) ? new ArraySize(4, ALTO) : ArraySize.scalar(); }
  uno() { return new ArraySize(1, 1); }
}
const R = { argumentType: FunctionArgumentType.RANGE }, N = { argumentType: FunctionArgumentType.NUMBER }, B = { argumentType: FunctionArgumentType.BOOLEAN };
Extra.implementedFunctions = {
  FILTER: { method: 'filtrar', sizeOfResultArrayMethod: 'uno', enableArrayArithmeticForArguments: true, parameters: [R, R], repeatLastArgs: 1 },
  SORT: { method: 'ordenar', sizeOfResultArrayMethod: 'uno', parameters: [R, N, B] },
  CHOOSECOLS: { method: 'elegir', sizeOfResultArrayMethod: 'uno', parameters: [R, N], repeatLastArgs: 1 },
  IFERROR: { method: 'siError', sizeOfResultArrayMethod: 'tam', parameters: [{ argumentType: FunctionArgumentType.ANY }, { argumentType: FunctionArgumentType.ANY }] }
};
HyperFormula.registerFunctionPlugin(Extra, { enGB: { FILTER: 'FILTER', SORT: 'SORT', CHOOSECOLS: 'CHOOSECOLS', IFERROR: 'IFERROR' } });

function calcular(hojas) {
  const datos = {};
  for (const h of hojas) {
    const m = Array.from({ length: Math.max(h.getLastRow(), 40) }, () => Array(26).fill(null));
    for (const [k, v] of h.v) { const [r, c] = k.split(',').map(Number); if (v !== '') m[r - 1][c - 1] = v && v.t !== undefined ? "'" + v.t : typeof v === 'string' && v[0] === '=' ? v.replace(/;TRUE\b/g, ';TRUE()') : v; }
    datos[h.nombre] = m;
  }
  const hf = HyperFormula.buildFromSheets(datos, { licenseKey: 'gpl-v3', functionArgSeparator: ';', useArrayArithmetic: true });
  return (hoja, a1) => { const m = /^([A-Z]+)(\d+)$/.exec(a1); return hf.getCellValue({ sheet: hf.getSheetId(hoja), row: +m[2] - 1, col: colNum(m[1]) - 1 }); };
}
module.exports = { crear };
