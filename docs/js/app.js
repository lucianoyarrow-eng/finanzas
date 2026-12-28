import { leer } from './almacen.js';
import { refrescar } from './datos.js';
import { hoy } from './formato.js';
import { alCambiarCola, sincronizar } from './cola.js';
import { iniciarConexion } from './conexion.js';
import { iniciarRegistro } from './registro.js';
import { iniciarResumen } from './resumen.js';
import { iniciarMovimientos } from './movimientos.js';
import { iniciarDistribucion, iniciarRecurrentes } from './planes.js';

const $ = (id) => document.getElementById(id);
// Cada vista y la pestaña que se marca al verla.
const VISTAS = { registro: 'registro', resumen: 'resumen', distribucion: 'resumen', movimientos: 'movimientos', editar: 'movimientos',
  recurrentes: 'recurrentes', recurrente: 'recurrentes', conexion: '', instalar: '' };

const alFallarToken = (err) => { ver('conexion'); conexion.error(err.message); };
const registro = iniciarRegistro({ alFallarToken, alRevisar: (fecha) => { movimientos.filtrar(null); movimientos.irAlMesDe(fecha); ver('movimientos'); } });
const resumen = iniciarResumen({ alFallarToken, alElegirCategoria: (categoria) => { movimientos.filtrar(categoria); ver('movimientos'); } });
const movimientos = iniciarMovimientos({ alFallarToken, ver });
const distribucion = iniciarDistribucion({ ver });
const recurrentes = iniciarRecurrentes({ ver });
const conexion = iniciarConexion({
  alConectar: () => { ver('registro'); enviarPendientes(); },
  alDesconectar: () => ver('conexion')
});
const ALMOSTRAR = { registro: registro.mostrar, resumen: resumen.mostrar, movimientos: movimientos.mostrar, editar: movimientos.mostrarEdicion,
  distribucion: distribucion.mostrar, recurrentes: recurrentes.mostrar, recurrente: recurrentes.mostrarEdicion, conexion: conexion.mostrar };

function ver(vista) {
  Object.keys(VISTAS).forEach((v) => { $(v).hidden = v !== vista; });
  $('nav').hidden = !leer('conexion');
  // El engranaje sale en las cuatro pestañas; "Volver" regresa a la pestaña desde la que se abrió.
  const esPestaña = VISTAS[vista] === vista;
  $('engranaje').hidden = !esPestaña;
  if (esPestaña) $('volver-conexion').dataset.ver = $('engranaje').dataset.en = vista;
  document.querySelectorAll('#nav button').forEach((b) => {
    if (b.dataset.ver === VISTAS[vista]) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  scrollTo(0, 0);
  ALMOSTRAR[vista]?.();
}

async function enviarPendientes() {
  if (!leer('conexion')) return;
  const { error } = await sincronizar();
  if (error?.codigo === 'TOKEN') alFallarToken(error);
}
alCambiarCola(() => {
  registro.pintarAviso();
  if (!$('resumen').hidden) resumen.repintar();
  if (!$('movimientos').hidden) movimientos.repintar();
});

/** Trae categorías nuevas de Config sin interrumpir. Si no hay internet, se usan las guardadas. */
async function actualizarConfig() {
  try {
    const antes = JSON.stringify(leer('config'));
    await refrescar(Number(hoy().slice(0, 4)));
    if (JSON.stringify(leer('config')) !== antes && !$('registro').hidden) registro.mostrar();
  } catch (err) {
    if (err.codigo === 'TOKEN') alFallarToken(err);
  }
}

document.addEventListener('click', (e) => {
  const vista = e.target.closest('[data-ver]')?.dataset.ver;
  if (!vista) return;
  // Desde las pestañas, Movimientos siempre abre completo.
  if (e.target.closest('#nav')) movimientos.filtrar(null);
  ver(vista);
});
$('seguir-navegador').addEventListener('click', () => ver('conexion'));

// iOS no envía nada con la app cerrada: la cola sale al abrirla, al volver a ella y al recuperar internet.
addEventListener('online', enviarPendientes);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  enviarPendientes();
  if (!$('registro').hidden) registro.refrescar();
  if (!$('resumen').hidden) resumen.mostrar();
  if (!$('movimientos').hidden) movimientos.mostrar();
});

// Las cifras se miden de nuevo cuando termina de cargar la tipografía.
document.fonts.ready.then(() => { if (!$('registro').hidden) registro.refrescar(); });

const instalada = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const esIphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
if (leer('conexion')) {
  ver('registro');
  enviarPendientes().then(actualizarConfig);
} else {
  ver(esIphone && !instalada ? 'instalar' : 'conexion');
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
