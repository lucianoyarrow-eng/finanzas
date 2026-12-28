import { leer } from './almacen.js';
import { refrescar } from './datos.js';
import { hoy } from './formato.js';
import { iniciarConexion } from './conexion.js';
import { iniciarRegistro } from './registro.js';
import { iniciarResumen } from './resumen.js';

const $ = (id) => document.getElementById(id);
const VISTAS = ['registro', 'resumen', 'conexion', 'instalar'];

const alFallarToken = (err) => { ver('conexion'); conexion.error(err.message); };
const registro = iniciarRegistro({ alFallarToken });
const resumen = iniciarResumen({ alFallarToken });
const conexion = iniciarConexion({
  alConectar: () => ver('registro'),
  alDesconectar: () => ver('conexion')
});

function ver(vista) {
  VISTAS.forEach((v) => { $(v).hidden = v !== vista; });
  $('nav').hidden = !leer('conexion');
  document.querySelectorAll('#nav button').forEach((b) => {
    if (b.dataset.vista === vista) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (vista === 'registro') registro.mostrar();
  if (vista === 'resumen') resumen.mostrar();
  if (vista === 'conexion') conexion.mostrar();
  scrollTo(0, 0);
}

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

$('nav').addEventListener('click', (e) => {
  const vista = e.target.closest('button')?.dataset.vista;
  if (vista) ver(vista);
});
$('seguir-navegador').addEventListener('click', () => ver('conexion'));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!$('registro').hidden) registro.refrescar();
  if (!$('resumen').hidden) resumen.mostrar();
});

// Las cifras se miden de nuevo cuando termina de cargar la tipografía.
document.fonts.ready.then(() => { if (!$('registro').hidden) registro.refrescar(); });

const instalada = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const esIphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
if (leer('conexion')) {
  ver('registro');
  actualizarConfig();
} else {
  ver(esIphone && !instalada ? 'instalar' : 'conexion');
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
