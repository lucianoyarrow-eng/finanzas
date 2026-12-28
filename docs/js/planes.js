import { $, crear, leerMonto, opciones, formulario } from './dom.js';
import { llamar } from './api.js';
import { leerConfig, calcularMes, ajustarConfig, refrescar } from './datos.js';
import { enSoles, hoy, MESES } from './formato.js';
import { visible } from './mes.js';

const conInternet = (err) => {
  if (err.codigo === 'SIN_RED') err.message = 'No hay internet. Conéctate para guardar este cambio.';
  throw err;
};

/** Cuánto del mes es para gastar, ahorrar e invertir. */
export function iniciarDistribucion({ ver }) {
  const f = $('form-distribucion').elements;
  const PARTES = ['gastar', 'ahorrar', 'invertir'];
  const de = (anio, mes) => leerConfig().distribuciones?.find((d) => d.anio === anio && d.mes === mes);
  const valor = (k) => (f[k].value.trim() ? leerMonto(f[k].value) : 0);
  let mesAnterior;

  function sumar() {
    const { ingresado } = calcularMes(visible.anio, visible.mes);
    const total = PARTES.reduce((s, k) => s + (valor(k) || 0), 0);
    const resto = Math.round((ingresado - total) * 100) / 100;
    $('distribucion-ingresos').textContent = enSoles(ingresado);
    $('distribucion-resto-texto').textContent = resto < 0 ? 'Asignaste de más' : 'Sin asignar';
    $('distribucion-resto').textContent = enSoles(Math.abs(resto));
  }
  const llenar = (d) => { PARTES.forEach((k) => { f[k].value = d?.[k] ? d[k].toFixed(2) : ''; }); sumar(); };
  $('form-distribucion').addEventListener('input', sumar);
  $('copiar-distribucion').addEventListener('click', () => llenar(mesAnterior));

  const form = formulario($('form-distribucion'), async () => {
    const d = { anio: visible.anio, mes: visible.mes };
    for (const k of PARTES) {
      d[k] = valor(k);
      if (Number.isNaN(d[k])) throw new Error('Escribe solo montos, por ejemplo 350.00.');
    }
    const guardada = await llamar('guardarDistribucion', d).catch(conInternet);
    ajustarConfig((c) => ({ ...c, distribuciones: (c.distribuciones || []).filter((x) => x.anio !== d.anio || x.mes !== d.mes).concat(guardada) }));
    ver('resumen');
  });

  return {
    mostrar() {
      form.limpiar();
      $('distribucion-titulo').textContent = `${MESES[visible.mes - 1]} ${visible.anio}`;
      const actual = de(visible.anio, visible.mes);
      mesAnterior = visible.mes === 1 ? de(visible.anio - 1, 12) : de(visible.anio, visible.mes - 1);
      $('copiar-distribucion').hidden = !mesAnterior || !!actual;
      llenar(actual);
    }
  };
}

/** Gastos que el servidor registra solo cada mes. */
export function iniciarRecurrentes({ ver }) {
  const f = $('form-recurrente').elements;
  let editando = null;
  opciones(f.dia, Array.from({ length: 31 }, (_, i) => String(i + 1)));

  const actuales = () => leerConfig().recurrentes || [];
  const anioActual = () => Number(hoy().slice(0, 4));

  function abrir(id) {
    editando = id;
    ver('recurrente');
  }
  $('agregar-recurrente').addEventListener('click', () => abrir(null));
  $('lista-recurrentes').addEventListener('click', (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (id) abrir(id);
  });

  const form = formulario($('form-recurrente'), async () => {
    const recurrente = { id: editando || (editando = crypto.randomUUID()), nombre: f.nombre.value.trim(), monto: leerMonto(f.monto.value),
      categoria: f.categoria.value, dia: Number(f.dia.value), activo: f.activo.checked };
    if (!recurrente.nombre) throw new Error('Escribe un nombre, por ejemplo Spotify.');
    if (!(recurrente.monto > 0)) throw new Error('Escribe un monto mayor que cero, por ejemplo 20.90.');
    const { recurrentes } = await llamar('guardarRecurrente', { recurrente }).catch(conInternet);
    ajustarConfig((c) => ({ ...c, recurrentes }));
    refrescar(anioActual()).catch(() => {}); // si tocaba hoy, ya quedó registrado
    ver('recurrentes');
  });
  $('borrar-recurrente').addEventListener('click', () => {
    if (!confirm('¿Borrar este gasto recurrente? Los que ya se registraron se conservan.')) return;
    form.correr(async () => {
      await llamar('borrarRecurrente', { id: editando }).catch(conInternet);
      ajustarConfig((c) => ({ ...c, recurrentes: (c.recurrentes || []).filter((r) => r.id !== editando) }));
      ver('recurrentes');
    }, 'Borrando…');
  });

  function pintarLista() {
    const lista = actuales().slice().sort((a, b) => a.dia - b.dia);
    const activos = lista.filter((r) => r.activo);
    $('recurrentes-total').textContent = activos.length
      ? `${enSoles(activos.reduce((s, r) => s + Math.round(r.monto * 100), 0) / 100)} al mes`
      : 'Todavía no tienes gastos recurrentes activos.';
    $('lista-recurrentes').replaceChildren(...lista.map((r) => crear('li', {}, crear('button', { type: 'button', 'data-id': r.id },
      crear('span', { class: 'texto' }, crear('b', {}, r.nombre),
        crear('span', { class: 'nota' }, `${r.categoria}, día ${r.dia}${r.activo ? '' : '. En pausa'}`)),
      crear('span', { class: 'valor' }, enSoles(r.monto))))));
  }

  return {
    mostrar() {
      pintarLista();
      refrescar(anioActual()).then(() => { if (!$('recurrentes').hidden) pintarLista(); }).catch(() => {});
    },
    mostrarEdicion() {
      form.limpiar();
      const r = actuales().find((x) => x.id === editando);
      if (!r) editando = null;
      $('recurrente-titulo').textContent = r ? r.nombre : 'Nuevo recurrente';
      f.nombre.value = r?.nombre || '';
      f.monto.value = r ? r.monto.toFixed(2) : '';
      opciones(f.categoria, leerConfig().categorias, r?.categoria || (leerConfig().categorias.includes('Suscripciones') ? 'Suscripciones' : undefined));
      f.dia.value = r?.dia || Number(hoy().slice(8));
      f.activo.checked = r ? r.activo : true;
      $('borrar-recurrente').hidden = !r;
    }
  };
}
