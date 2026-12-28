import { leer, escribir } from './almacen.js';
import { llamar } from './api.js';

// Copia local de los movimientos por año: el resumen abre al instante y también sin internet.
const clave = (anio) => 'datos.' + anio;
const enCurso = new Map();
let cambiosLocales = 0;

export const leerAnio = (anio) => leer(clave(anio));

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
  cambiosLocales++;
  const anio = Number(t.fecha.slice(0, 4));
  const datos = leerAnio(anio);
  if (!datos) return;
  datos.movimientos = datos.movimientos.filter((m) => m.id !== t.id).concat({ ...t, origen: 'manual' });
  escribir(clave(anio), datos);
}

/** Suma en céntimos para no arrastrar errores de decimales. */
const sumar = (lista) => lista.reduce((s, m) => s + Math.round(m.monto * 100), 0) / 100;
const restar = (a, b) => Math.round((a - b) * 100) / 100;

export function calcularMes(anio, mes) {
  const prefijo = `${anio}-${String(mes).padStart(2, '0')}-`;
  const delMes = (leerAnio(anio)?.movimientos || []).filter((m) => m.fecha.startsWith(prefijo));
  const gastos = delMes.filter((m) => m.tipo === 'Gasto');
  const gastado = sumar(gastos);
  const ingresado = sumar(delMes.filter((m) => m.tipo === 'Ingreso'));
  const plan = leer('config')?.distribuciones?.find((d) => d.anio === anio && d.mes === mes);
  const categorias = [...new Set(gastos.map((m) => m.categoria))]
    .map((nombre) => ({ nombre, monto: sumar(gastos.filter((m) => m.categoria === nombre)) }))
    .sort((a, b) => b.monto - a.monto || a.nombre.localeCompare(b.nombre, 'es'));
  // Misma regla que la celda "Disponible" de cada hoja mensual.
  return { gastado, ingresado, categorias, paraGastar: plan ? plan.gastar : null,
    disponible: restar(plan ? plan.gastar : ingresado, gastado), balance: restar(ingresado, gastado) };
}
