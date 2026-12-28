import { leer, escribir, quitar } from './almacen.js';
import { llamar } from './api.js';
import { anotar } from './datos.js';
import { enSoles, montoEnCurso, hoy, fechaCorta } from './formato.js';

const $ = (id) => document.getElementById(id);
const PREDETERMINADA = {
  categorias: ['Compras', 'Comida', 'Transporte', 'Consumibles', 'Entretenimiento', 'Suscripciones', 'Salud', 'Educación', 'Otros'],
  fuentes: ['Sueldo', 'Propina', 'Otros ingresos']
};
const nuevo = (tipo = 'Gasto') => ({ id: null, tipo, monto: '', categoria: null, contexto: '', fecha: null });

export function iniciarRegistro({ alFallarToken }) {
  let f = nuevo(); // lo que hay en pantalla; fecha null significa "hoy"
  let guardando = false;
  let relojListo;

  /* ---------- Pintar ---------- */
  function pintar() {
    $('registro').dataset.tipo = f.tipo;
    document.querySelectorAll('.tipos button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tipo === f.tipo));
    pintarMonto();
    $('contexto').value = f.contexto;
    $('contexto').placeholder = f.categoria === 'Otros ingresos' ? '¿De dónde viene?' : 'Contexto (opcional)';
    $('fecha').value = f.fecha || hoy();
    $('fecha-texto').textContent = fechaCorta(f.fecha || hoy());
    document.querySelectorAll('#categorias button').forEach((b) => b.setAttribute('aria-pressed', b.textContent === f.categoria));
    pintarBoton();
  }

  function pintarMonto() {
    const texto = montoEnCurso(f.monto);
    $('cifra').textContent = texto;
    $('monto').classList.toggle('vacio', !f.monto);
    // La cifra se achica solo cuando ya no cabe. Se mide el texto: scrollWidth no cuenta lo que sale por la izquierda.
    const caja = $('monto');
    caja.style.fontSize = '';
    const ancho = $('cifra').getBoundingClientRect().right - caja.firstElementChild.getBoundingClientRect().left;
    const libre = caja.clientWidth - 40;
    if (ancho > libre) caja.style.fontSize = Math.floor(parseFloat(getComputedStyle(caja).fontSize) * libre / ancho) + 'px';
  }

  function pintarCategorias() {
    const config = leer('config') || PREDETERMINADA;
    const lista = f.tipo === 'Gasto' ? config.categorias : config.fuentes;
    $('categorias').replaceChildren(...lista.map((nombre) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = nombre;
      return b;
    }));
    if (!lista.includes(f.categoria)) f.categoria = null;
  }

  function pintarBoton() {
    if (guardando || relojListo) return;
    $('guardar-texto').textContent = f.id ? 'Reintentar' : `Guardar ${f.tipo.toLowerCase()}`;
    $('guardar').setAttribute('aria-disabled', !(Number(f.monto) > 0 && f.categoria));
  }

  function avisar(texto, accion) {
    $('aviso-texto').textContent = texto || '';
    $('aviso').hidden = !texto;
    $('aviso-accion').hidden = !accion;
    if (accion) {
      $('aviso-accion').textContent = accion.texto;
      $('aviso-accion').onclick = accion.fn;
    }
  }

  function finListo() {
    clearTimeout(relojListo);
    relojListo = null;
    $('guardar').classList.remove('listo');
    pintarBoton();
  }

  /** Cualquier cambio cierra el "Guardado ✓" y los avisos de validación. */
  function cambio() {
    if (relojListo) finListo();
    if (!f.id) avisar('');
    pintar();
  }

  /* ---------- Entradas ---------- */
  function tecla(t) {
    if (guardando) return;
    const [entero, decimales] = f.monto.split('.');
    if (t === 'borrar') f.monto = f.monto.slice(0, -1);
    else if (t === '.') { if (decimales === undefined) f.monto = (entero || '0') + '.'; }
    else if (decimales !== undefined) { if (decimales.length < 2) f.monto += t; }
    else if (entero === '0' || entero === '') f.monto = t;
    else if (entero.length < 6) f.monto += t;
    cambio();
  }

  $('teclado').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) tecla(b.dataset.tecla || b.textContent.trim());
  });
  document.addEventListener('keydown', (e) => {
    if ($('registro').hidden || e.target.closest('input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^\d$/.test(e.key)) tecla(e.key);
    else if (e.key === '.' || e.key === ',') tecla('.');
    else if (e.key === 'Backspace') tecla('borrar');
  });

  document.querySelector('.tipos').addEventListener('click', (e) => {
    const tipo = e.target.closest('button')?.dataset.tipo;
    if (!tipo || tipo === f.tipo || guardando) return;
    f.tipo = tipo;
    f.categoria = null;
    pintarCategorias();
    cambio();
  });
  $('categorias').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || guardando) return;
    f.categoria = b.textContent === f.categoria ? null : b.textContent;
    cambio();
  });
  $('contexto').addEventListener('input', (e) => { f.contexto = e.target.value; });
  $('contexto').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('fecha').addEventListener('click', (e) => { try { e.target.showPicker?.(); } catch { /* iOS lo abre solo */ } });
  $('fecha').addEventListener('change', (e) => {
    f.fecha = e.target.value && e.target.value !== hoy() ? e.target.value : null;
    cambio();
  });

  /* ---------- Guardar ---------- */
  async function guardar() {
    if (guardando) return;
    if (relojListo) finListo();
    if (!(Number(f.monto) > 0)) return avisar('Escribe primero el monto.');
    if (!f.categoria) return avisar(f.tipo === 'Gasto' ? 'Elige una categoría.' : 'Elige de dónde viene el ingreso.');

    // El ID se crea una vez y se conserva al reintentar: así el servidor reconoce el repetido.
    f.id = f.id || crypto.randomUUID();
    f.fecha = f.fecha || hoy();
    const t = { id: f.id, fecha: f.fecha, tipo: f.tipo, categoria: f.categoria, contexto: f.contexto.trim(), monto: Number(f.monto) };
    escribir('borrador', f);

    guardando = true;
    avisar('');
    $('contexto').disabled = $('fecha').disabled = true;
    $('guardar').setAttribute('aria-disabled', 'true');
    $('guardar-texto').textContent = 'Guardando…';
    let fallo;
    try {
      const [r] = (await llamar('crear', { transacciones: [t] })).resultados;
      if (r.estado === 'rechazado') throw new Error(r.error);
      // Un intento anterior sí llegó: se actualiza por si cambiaste algo antes de reintentar.
      if (r.estado === 'duplicado') await llamar('editar', { transaccion: t });
    } catch (err) {
      fallo = err;
    }
    guardando = false;
    $('contexto').disabled = $('fecha').disabled = false;

    if (fallo) {
      pintar();
      avisar(`No se confirmó el guardado. ${fallo.message}`, { texto: 'Descartar', fn: descartar });
      if (fallo.codigo === 'TOKEN' || fallo.codigo === 'SIN_CONFIG') alFallarToken(fallo);
      return;
    }
    quitar('borrador');
    anotar(t);
    const resumen = `${enSoles(t.monto)} en ${t.categoria}`;
    f = nuevo(t.tipo);
    $('guardar').classList.add('listo');
    $('guardar').setAttribute('aria-disabled', 'false');
    $('guardar-texto').textContent = `Guardado ✓  ${resumen}`;
    $('estado').textContent = `Guardado: ${resumen}`;
    relojListo = setTimeout(finListo, 3000);
    pintar();
  }
  $('guardar').addEventListener('click', guardar);

  function descartar() {
    if (!confirm('¿Descartar este movimiento? Si Google ya lo había recibido, seguirá en tu hoja Transacciones.')) return;
    quitar('borrador');
    f = nuevo(f.tipo);
    avisar('');
    pintar();
  }

  /* ---------- Arranque ---------- */
  const borrador = leer('borrador');
  if (borrador?.id) f = { ...nuevo(), ...borrador };

  return {
    mostrar() {
      pintarCategorias();
      pintar();
      if (f.id && !guardando) avisar('Este movimiento quedó sin confirmar.', { texto: 'Descartar', fn: descartar });
    },
    /** Al volver a la app otro día, "Hoy" debe ser el día nuevo. */
    refrescar() { if (!guardando) pintar(); }
  };
}
