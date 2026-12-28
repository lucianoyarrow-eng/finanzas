import { $, crear, leerMonto, opciones, formulario } from './dom.js';
import { llamar } from './api.js';
import { leerConfig, movimientosDelMes, buscar, anotar, olvidar } from './datos.js';
import { pendientes, editarPendiente, borrarPendiente, sincronizar } from './cola.js';
import { enSoles, diaLargo } from './formato.js';
import { vistaMensual, visible } from './mes.js';

export function iniciarMovimientos({ alFallarToken, ver }) {
  const vista = vistaMensual($('movimientos'), { pintar, alFallarToken, hayLocales: () => movimientosDelMes(visible.anio, visible.mes).length > 0 });
  let editando = null;
  let filtro = null; // categoría de gasto elegida en el Resumen

  function pintar() {
    const lista = movimientosDelMes(visible.anio, visible.mes).filter((m) => !filtro || (m.tipo === 'Gasto' && m.categoria === filtro));
    $('filtro').hidden = !filtro;
    $('filtro-nombre').textContent = filtro ? `Solo ${filtro}` : '';
    $('filtro-total').textContent = enSoles(lista.reduce((s, m) => s + Math.round(m.monto * 100), 0) / 100);
    $('movimientos-vacio').textContent = filtro ? `Sin gastos en ${filtro} este mes.` : 'Sin movimientos este mes.';
    $('movimientos-vacio').hidden = lista.length > 0;
    const dias = new Map();
    lista.forEach((m) => dias.set(m.fecha, (dias.get(m.fecha) || []).concat(m)));
    $('lista-movimientos').replaceChildren(...[...dias].map(([fecha, delDia]) => crear('section', {},
      crear('h2', {}, diaLargo(fecha)), crear('ul', {}, ...delDia.map(fila)))));
  }

  function fila(m) {
    const nota = m.error ? `Google lo rechazó: ${m.error}` : m.pendiente ? 'Pendiente de enviar' : m.origen === 'recurrente' ? 'Recurrente' : '';
    const texto = crear('span', { class: 'texto' }, crear('b', {}, m.categoria));
    if (m.contexto) texto.append(crear('span', { class: 'nota' }, m.contexto));
    if (nota) texto.append(crear('span', { class: m.error ? 'nota rechazo' : 'nota' }, nota));
    const b = crear('button', { type: 'button', 'data-id': m.id },
      crear('i', { class: `clave ${m.tipo.toLowerCase()}` }), texto,
      crear('span', { class: 'valor' }, (m.tipo === 'Ingreso' ? '+ ' : '') + enSoles(m.monto)));
    b.setAttribute('aria-label', `Editar ${m.tipo.toLowerCase()}: ${m.categoria}, ${enSoles(m.monto)}${m.contexto ? ', ' + m.contexto : ''}${nota ? '. ' + nota : ''}`);
    return crear('li', {}, b);
  }
  $('filtro-quitar').addEventListener('click', () => { filtro = null; vista.repintar(); });
  $('lista-movimientos').addEventListener('click', (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (id) { editando = id; ver('editar'); }
  });

  /* ---------- Editar ---------- */
  const f = $('form-editar').elements;
  const categorias = (valor) => {
    const c = leerConfig();
    opciones(f.categoria, f.tipo.value === 'Gasto' ? c.categorias : c.fuentes, valor);
  };
  $('form-editar').addEventListener('change', (e) => { if (e.target.name === 'tipo') categorias(); });

  const enCola = () => pendientes().some((p) => p.t.id === editando);
  const form = formulario($('form-editar'), async () => {
    const t = { id: editando, fecha: f.fecha.value, tipo: f.tipo.value, categoria: f.categoria.value,
      contexto: f.contexto.value.trim(), monto: leerMonto(f.monto.value) };
    if (!(t.monto > 0)) throw new Error('Escribe un monto mayor que cero, por ejemplo 12.50.');
    if (!t.fecha) throw new Error('Elige una fecha.');
    if (enCola()) {
      editarPendiente(t);
      sincronizar();
    } else {
      await conToken(() => llamar('editar', { transaccion: t }));
      anotar({ ...t, origen: buscar(editando)?.origen });
    }
    ver('movimientos');
  });
  $('borrar').addEventListener('click', () => {
    if (!confirm('¿Borrar este movimiento? No se puede deshacer.')) return;
    form.correr(async () => {
      if (enCola()) {
        borrarPendiente(editando);
        sincronizar();
      } else {
        await conToken(() => llamar('borrar', { id: editando }));
        olvidar(editando);
      }
      ver('movimientos');
    }, 'Borrando…');
  });

  async function conToken(fn) {
    try {
      return await fn();
    } catch (err) {
      if (err.codigo === 'TOKEN') alFallarToken(err);
      if (err.codigo === 'NO_EXISTE') olvidar(editando);
      if (err.codigo === 'SIN_RED') err.message = 'No hay internet. Para cambiar un movimiento ya guardado necesitas conexión.';
      throw err;
    }
  }

  return {
    mostrar: vista.mostrar,
    repintar: vista.repintar,
    filtrar(categoria) { filtro = categoria; },
    irAlMesDe(fecha) { [visible.anio, visible.mes] = fecha.split('-').map(Number); },
    mostrarEdicion() {
      const m = buscar(editando);
      if (!m) return ver('movimientos');
      form.limpiar();
      f.tipo.value = m.tipo;
      categorias(m.categoria);
      f.monto.value = m.monto.toFixed(2);
      f.contexto.value = m.contexto;
      f.fecha.value = m.fecha;
      $('editar-nota').textContent = m.error ? `Google lo rechazó: ${m.error} Corrígelo y guarda para enviarlo de nuevo.`
        : m.origen === 'recurrente' ? 'Lo registró un gasto recurrente. El cambio afecta solo a este mes.' : '';
    }
  };
}
