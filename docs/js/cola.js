import { leer, escribir } from './almacen.js';
import { llamar } from './api.js';
import { anotar, olvidar } from './datos.js';

// Movimientos que Google todavía no confirmó. Cada uno se guarda aquí ANTES de intentar enviarlo.
// t: el movimiento · intentos: veces enviado · editado/borrado: cambió después de un envío · error: Google lo rechazó
const REINTENTO_MS = 30000;
let enviando = null;
let reloj;
let avisar = () => {};

/** Por qué falló el último envío; vacío si salió bien. */
export let motivo = '';

export const pendientes = () => leer('cola') || [];
export const visibles = () => pendientes().filter((p) => !p.borrado);
export const alCambiarCola = (fn) => { avisar = fn; };

function guardar(lista) {
  escribir('cola', lista);
  avisar();
}
const cambiar = (id, fn) => guardar(pendientes().map((p) => (p.t.id === id ? fn(p) : p)));
const sacar = (id) => guardar(pendientes().filter((p) => p.t.id !== id));

export const encolar = (t) => guardar(pendientes().concat({ t, intentos: 0 }));

export function editarPendiente(t) {
  cambiar(t.id, (p) => ({ t, intentos: p.intentos, editado: p.intentos > 0 }));
}

/** Si ya se intentó enviar, puede estar en la hoja: queda marcado para borrarlo también allá. */
export function borrarPendiente(id) {
  const p = pendientes().find((x) => x.t.id === id);
  if (p?.intentos) cambiar(id, (x) => ({ ...x, borrado: true, error: undefined }));
  else sacar(id);
}

/**
 * Envía todo lo pendiente. Repetir un envío es seguro: el servidor ignora los ID que ya tiene.
 * Devuelve { ok } o { ok: false, error } si no se pudo completar.
 */
export function sincronizar() {
  enviando = enviando || enviar().finally(() => { enviando = null; });
  return enviando;
}

async function enviar() {
  clearTimeout(reloj);
  try {
    for (;;) {
      const lote = pendientes().filter((p) => !p.error).slice(0, 50);
      if (!lote.length) { motivo = ''; return { ok: true }; }
      for (const p of lote.filter((x) => x.borrado)) {
        await llamar('borrar', { id: p.t.id });
        olvidar(p.t.id);
        sacar(p.t.id);
      }
      const nuevos = lote.filter((p) => !p.borrado);
      if (nuevos.length) await enviarNuevos(nuevos);
    }
  } catch (error) {
    motivo = error.message;
    avisar();
    if (error.codigo !== 'TOKEN') reloj = setTimeout(() => { if (!document.hidden) sincronizar(); }, REINTENTO_MS);
    return { ok: false, error };
  }
}

async function enviarNuevos(lote) {
  const ids = new Set(lote.map((p) => p.t.id));
  escribir('cola', pendientes().map((p) => (ids.has(p.t.id) ? { ...p, intentos: p.intentos + 1 } : p)));
  const { resultados } = await llamar('crear', { transacciones: lote.map((p) => p.t) });
  for (const r of resultados) {
    const enviado = lote.find((p) => p.t.id === r.id);
    if (!enviado) continue;
    if (r.estado === 'rechazado') {
      cambiar(r.id, (p) => (JSON.stringify(p.t) === JSON.stringify(enviado.t) ? { ...p, error: r.error } : p));
      continue;
    }
    // Ya estaba en la hoja con datos anteriores: se actualiza.
    if (r.estado === 'duplicado' && enviado.editado) {
      try {
        await llamar('editar', { transaccion: enviado.t });
      } catch (err) {
        if (err.codigo !== 'DATOS') throw err;
        cambiar(r.id, (p) => ({ ...p, error: err.message })); // que un dato malo no trabe a los demás
        continue;
      }
    }
    const actual = pendientes().find((p) => p.t.id === r.id);
    if (!actual || actual.borrado) continue;
    if (JSON.stringify(actual.t) !== JSON.stringify(enviado.t)) {
      cambiar(r.id, (p) => ({ ...p, editado: true })); // lo cambiaste mientras viajaba
      continue;
    }
    anotar(enviado.t);
    sacar(r.id);
  }
}
