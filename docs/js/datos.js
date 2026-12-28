import { leer, escribir, claves } from './almacen.js';
import { llamar } from './api.js';

// Copia local de los movimientos por año: el resumen abre al instante y también sin internet.
const PREDETERMINADA = {
  categorias: ['Compras', 'Comida', 'Transporte', 'Consumibles', 'Entretenimiento', 'Suscripciones', 'Salud', 'Educación', 'Servicios básicos', 'Otros'],
  fuentes: ['Sueldo', 'Propina', 'Otros ingresos']
};
const clave = (anio) => 'datos.' + anio;
const enCurso = new Map();
let cambiosLocales = 0;

/** Configuración guardada; antes de la primera descarga, las categorías originales. */
export const leerConfig = () => leer('config') || PREDETERMINADA;
export const leerAnio = (anio) => leer(clave(anio));
const aniosGuardados = () => claves().filter((k) => k.startsWith('datos.')).map((k) => Number(k.slice(6)));

export function guardarConfig({ anio, categorias, fuentes, recurrentes, distribuciones, version }) {
  escribir('config', { anio, categorias, fuentes, recurrentes, distribuciones, version });
}

export function guardarAnio(anio, movimientos) {
  escribir(clave(anio), { movimientos, actualizado: Date.now() });
}

/** Trae configuración y movimientos de un año. Dos pedidos iguales a la vez comparten la misma llamada. */
export function refrescar(anio) {
  if (!enCurso.has(anio)) enCurso.set(anio, pedir(anio).finally(() => enCurso.delete(anio)));
  return enCurso.get(anio);
}

async function pedir(anio) {
  for (;;) {
    const antes = cambiosLocales;
    const r = await llamar('inicio', { anio });
    // Si guardaste algo mientras Google respondía, esa respuesta ya es vieja: se pide otra vez.
    if (antes !== cambiosLocales) continue;
    guardarConfig(r);
    guardarAnio(anio, r.movimientos);
    return;
  }
}

/** Suma a la copia local un movimiento que Google ya confirmó. */
export function anotar(t) {
  olvidar(t.id);
  const anio = Number(t.fecha.slice(0, 4));
  const datos = leerAnio(anio);
  if (!datos) return;
  datos.movimientos = datos.movimientos.concat({ ...t, origen: t.origen || 'manual' });
  escribir(clave(anio), datos);
}

/** Quita un movimiento de todas las copias locales. */
export function olvidar(id) {
  cambiosLocales++;
  aniosGuardados().forEach((anio) => {
    const datos = leerAnio(anio);
    if (datos.movimientos.some((m) => m.id === id)) {
      escribir(clave(anio), { ...datos, movimientos: datos.movimientos.filter((m) => m.id !== id) });
    }
  });
}

export function ajustarConfig(fn) {
  cambiosLocales++;
  guardarConfig(fn(leerConfig()));
}

/** Movimientos confirmados más los que esperan en la cola, sin repetir. */
function movimientos(anio) {
  const cola = leer('cola') || [];
  const ids = new Set(cola.map((p) => p.t.id));
  return (leerAnio(anio)?.movimientos || []).filter((m) => !ids.has(m.id))
    .concat(cola.filter((p) => !p.borrado && p.t.fecha.startsWith(`${anio}-`))
      .map((p) => ({ ...p.t, origen: 'manual', pendiente: true, error: p.error })));
}

export function buscar(id) {
  const cola = (leer('cola') || []).filter((p) => !p.borrado).map((p) => Number(p.t.fecha.slice(0, 4)));
  return [...new Set(aniosGuardados().concat(cola))].flatMap(movimientos).find((m) => m.id === id);
}

const delMes = (anio, mes) => movimientos(anio).filter((m) => m.fecha.startsWith(`${anio}-${String(mes).padStart(2, '0')}-`));

/** Del más reciente al más antiguo; en un mismo día, primero el último registrado. */
export const movimientosDelMes = (anio, mes) => delMes(anio, mes).reverse().sort((a, b) => b.fecha.localeCompare(a.fecha));

/** Suma en céntimos para no arrastrar errores de decimales. */
const sumar = (lista) => lista.reduce((s, m) => s + Math.round(m.monto * 100), 0) / 100;
const restar = (a, b) => Math.round((a - b) * 100) / 100;

const porCategoria = (gastos) => [...new Set(gastos.map((m) => m.categoria))]
  .map((nombre) => ({ nombre, monto: sumar(gastos.filter((m) => m.categoria === nombre)) }))
  .sort((a, b) => b.monto - a.monto || a.nombre.localeCompare(b.nombre, 'es'));

/** Ahorro e inversión son montos fijos: no cuentan en el objetivo diario ni en la comparación entre meses. */
const esFijo = (categoria) => /^(ahorr|inver[st])/.test(categoria.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase());

/** Gasto sin ahorro ni inversiones entre dos días del mes, ambos incluidos. */
export function gastoVariable(anio, mes, desde = 1, hasta = 31) {
  const gastos = delMes(anio, mes).filter((m) => {
    const dia = Number(m.fecha.slice(8, 10));
    return m.tipo === 'Gasto' && !esFijo(m.categoria) && dia >= desde && dia <= hasta;
  });
  return { total: sumar(gastos), categorias: porCategoria(gastos) };
}

export function calcularMes(anio, mes) {
  const lista = delMes(anio, mes);
  const gastos = lista.filter((m) => m.tipo === 'Gasto');
  const gastado = sumar(gastos);
  const ingresado = sumar(lista.filter((m) => m.tipo === 'Ingreso'));
  const plan = leerConfig().distribuciones?.find((d) => d.anio === anio && d.mes === mes);
  // Misma regla que la celda "Disponible" de cada hoja mensual.
  return { gastado, ingresado, categorias: porCategoria(gastos), paraGastar: plan ? plan.gastar : null,
    disponible: restar(plan ? plan.gastar : ingresado, gastado), balance: restar(ingresado, gastado) };
}
