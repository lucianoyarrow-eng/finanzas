import { leer, quitar } from './almacen.js';
import { encolar, pendientes, visibles, sincronizar, motivo } from './cola.js';
import { leerConfig } from './datos.js';
import { enSoles, montoEnCurso, hoy, fechaCorta } from './formato.js';

const $ = (id) => document.getElementById(id);
const nuevo = (tipo = 'Gasto') => ({ tipo, monto: '', categoria: null, contexto: '', fecha: null });

export function iniciarRegistro({ alFallarToken, alRevisar }) {
  let f = nuevo(); // lo que hay en pantalla; fecha null significa "hoy"
  let validacion = ''; // aviso de dato faltante, tiene prioridad sobre el de pendientes
  let relojListo;
  let enviandoPrimero = false;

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
    const config = leerConfig();
    const lista = f.tipo === 'Gasto' ? config.categorias : config.fuentes;
    // Misma altura para gastos e ingresos: el teclado no se mueve al cambiar. Con más de 12 categorías se desliza.
    $('categorias').style.setProperty('--filas', Math.min(4, Math.max(3, Math.ceil(config.categorias.length / 3))));
    $('categorias').replaceChildren(...lista.map((nombre) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = nombre;
      return b;
    }));
    if (!lista.includes(f.categoria)) f.categoria = null;
  }

  function pintarBoton() {
    if (relojListo) return;
    $('guardar-texto').textContent = `Guardar ${f.tipo.toLowerCase()}`;
    $('guardar').setAttribute('aria-disabled', !(Number(f.monto) > 0 && f.categoria));
  }

  function avisar(texto) {
    validacion = texto;
    pintarAviso();
  }

  function pintarAviso() {
    const lista = visibles();
    const conError = lista.filter((p) => p.error);
    const rechazados = conError.length;
    const n = lista.length - rechazados;
    let texto = validacion;
    if (!texto && rechazados) texto = rechazados === 1 ? `Rechazado: ${conError[0].error}` : `Google rechazó ${rechazados} movimientos.`;
    // Mientras se envía por primera vez basta el estado del botón.
    if (!texto && n && !enviandoPrimero) texto = `${n} sin enviar. ${motivo}`.trim();
    $('aviso-texto').textContent = texto;
    $('aviso').hidden = !texto;
    $('aviso').classList.toggle('neutro', !validacion && !rechazados);
    $('aviso-accion').hidden = !!validacion;
    $('aviso-accion').textContent = rechazados ? 'Revisar' : 'Enviar ahora';
    $('aviso-accion').onclick = rechazados ? () => alRevisar(conError[0].t.fecha) : () => enviar();
    if (!$('registro').hidden) pintarMonto(); // el aviso cambia el espacio disponible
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
    avisar('');
    pintar();
  }

  /* ---------- Entradas ---------- */
  function tecla(t) {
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
    if (!tipo || tipo === f.tipo) return;
    f.tipo = tipo;
    f.categoria = null;
    pintarCategorias();
    cambio();
  });
  $('categorias').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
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
  function anunciar(texto, ms) {
    clearTimeout(relojListo);
    $('guardar').classList.add('listo');
    $('guardar').setAttribute('aria-disabled', 'false');
    $('guardar-texto').textContent = texto;
    $('estado').textContent = texto;
    relojListo = setTimeout(finListo, ms);
  }

  async function guardar() {
    if (relojListo && !f.monto) return; // segundo toque sobre "Enviando…" o "Guardado ✓"
    if (relojListo) finListo();
    if (!(Number(f.monto) > 0)) return avisar('Escribe primero el monto.');
    if (!f.categoria) return avisar(f.tipo === 'Gasto' ? 'Elige una categoría.' : 'Elige de dónde viene el ingreso.');

    const t = { id: crypto.randomUUID(), fecha: f.fecha || hoy(), tipo: f.tipo, categoria: f.categoria, contexto: f.contexto.trim(), monto: Number(f.monto) };
    enviandoPrimero = true;
    try {
      encolar(t); // primero queda a salvo en el teléfono, después se envía
    } catch {
      enviandoPrimero = false;
      return avisar('El teléfono no pudo guardar el movimiento. Libera espacio e intenta de nuevo.');
    }
    f = nuevo(t.tipo);
    avisar('');
    anunciar('Enviando…', 60000);
    pintar();
    const mio = relojListo;
    await enviar();
    const quedo = pendientes().find((p) => p.t.id === t.id);
    const resumen = `${enSoles(t.monto)} en ${t.categoria}`;
    // Si ya empezaste otro movimiento, no se interrumpe: el aviso de pendientes cuenta lo que falte.
    if (relojListo !== mio) { $('estado').textContent = quedo ? 'Pendiente de enviar' : `Guardado: ${resumen}`; return; }
    if (!quedo) anunciar(`Guardado ✓  ${resumen}`, 3000);
    else if (quedo.error) finListo();
    else anunciar('Guardado en el teléfono', 3000);
  }
  $('guardar').addEventListener('click', guardar);

  async function enviar() {
    const r = await sincronizar();
    enviandoPrimero = false;
    pintarAviso();
    if (r.error?.codigo === 'TOKEN' || r.error?.codigo === 'SIN_CONFIG') alFallarToken(r.error);
  }

  /* ---------- Arranque ---------- */
  // Versiones anteriores guardaban aquí el movimiento sin confirmar: pasa a la cola.
  const borrador = leer('borrador');
  if (borrador?.id && borrador.categoria && Number(borrador.monto) > 0) {
    encolar({ id: borrador.id, fecha: borrador.fecha || hoy(), tipo: borrador.tipo, categoria: borrador.categoria, contexto: (borrador.contexto || '').trim(), monto: Number(borrador.monto) });
  }
  quitar('borrador');

  return {
    mostrar() {
      pintarCategorias();
      pintar();
      pintarAviso();
    },
    /** Al volver a la app otro día, "Hoy" debe ser el día nuevo. */
    refrescar: pintar,
    pintarAviso
  };
}
