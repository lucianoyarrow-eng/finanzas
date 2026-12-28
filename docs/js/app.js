import { leer } from './almacen.js';
import { llamar } from './api.js';
import { iniciarConexion, guardarConfig } from './conexion.js';
import { iniciarRegistro } from './registro.js';

const $ = (id) => document.getElementById(id);
const VISTAS = ['registro', 'conexion', 'instalar'];

const registro = iniciarRegistro({
  alFallarToken: (err) => { ver('conexion'); conexion.error(err.message); }
});
const conexion = iniciarConexion({
  alConectar: () => ver('registro'),
  alDesconectar: () => ver('conexion')
});

function ver(vista) {
  VISTAS.forEach((v) => { $(v).hidden = v !== vista; });
  if (vista === 'registro') registro.mostrar();
  if (vista === 'conexion') conexion.mostrar();
  scrollTo(0, 0);
}

/** Trae categorías nuevas de Config sin interrumpir. Si no hay internet, se usan las guardadas. */
async function actualizarConfig() {
  try {
    const antes = JSON.stringify(leer('config'));
    guardarConfig(await llamar('inicio'));
    if (JSON.stringify(leer('config')) !== antes && !$('registro').hidden) registro.mostrar();
  } catch (err) {
    if (err.codigo === 'TOKEN') { ver('conexion'); conexion.error(err.message); }
  }
}

$('abrir-ajustes').addEventListener('click', () => ver('conexion'));
$('cerrar-ajustes').addEventListener('click', () => ver('registro'));
$('seguir-navegador').addEventListener('click', () => ver('conexion'));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('registro').hidden) registro.refrescar();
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
