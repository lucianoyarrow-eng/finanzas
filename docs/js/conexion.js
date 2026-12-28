import { leer, escribir, vaciar } from './almacen.js';
import { llamar } from './api.js';
import { guardarConfig, guardarAnio } from './datos.js';
import { visibles } from './cola.js';
import { hoy } from './formato.js';

const $ = (id) => document.getElementById(id);
const limpiarToken = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');

export function iniciarConexion({ alConectar, alDesconectar }) {
  const error = (texto) => {
    $('conexion-error').textContent = texto || '';
    $('conexion-error').hidden = !texto;
  };

  $('token').addEventListener('input', () => {
    const n = limpiarToken($('token').value).length;
    $('token-cuenta').textContent = n
      ? `${n} de 24 caracteres`
      : '24 letras y números. Los guiones y las mayúsculas no importan.';
  });

  let ocupado = false;
  $('form-conexion').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (ocupado) return;
    const url = /https:\/\/script\.google\.com\/(?:a\/)?macros\/\S+?\/exec/.exec($('url').value)?.[0];
    const token = limpiarToken($('token').value);
    if (!url) return error('La URL debe empezar con https://script.google.com/macros/ y terminar en /exec.');
    if (token.length !== 24) return error(`El token tiene 24 caracteres y escribiste ${token.length}.`);

    error('');
    ocupado = true;
    const texto = $('conectar').firstElementChild;
    texto.textContent = 'Conectando…';
    try {
      const anio = Number(hoy().slice(0, 4));
      const r = await llamar('inicio', { anio }, { url, token });
      vaciar({ menos: ['cola'] }); // si antes había otra hoja, no se mezclan sus datos
      guardarConfig(r);
      guardarAnio(anio, r.movimientos);
      escribir('conexion', { url, token });
      navigator.storage?.persist?.().catch(() => {});
      $('token').value = '';
      alConectar();
    } catch (err) {
      error(err.codigo === 'TOKEN' ? 'El token no coincide. Compáralo con el de Apps Script, letra por letra.' : err.message);
    } finally {
      ocupado = false;
      texto.textContent = 'Conectar';
    }
  });

  $('desconectar').addEventListener('click', () => {
    const n = visibles().length;
    const aviso = n ? ` Perderás ${n === 1 ? '1 movimiento que falta' : `${n} movimientos que faltan`} enviar.` : ' Tus datos en Google Sheets no se tocan.';
    if (!confirm('¿Borrar la URL y el token de este dispositivo?' + aviso)) return;
    vaciar();
    alDesconectar();
  });

  return {
    mostrar() {
      const conexion = leer('conexion');
      error('');
      $('url').value = conexion?.url || '';
      $('token').value = '';
      $('token').dispatchEvent(new Event('input'));
      $('conexion-titulo').textContent = conexion ? 'Ajustes' : 'Conexión';
      $('conexion-intro').textContent = conexion
        ? 'Este dispositivo ya está conectado. Para cambiar la conexión, escribe el token otra vez.'
        : 'Conecta la app con tu Google Sheets. Se hace una sola vez y queda guardado solo en este dispositivo.';
      $('desconectar').hidden = $('volver-conexion').hidden = !conexion;
      const v = leer('config')?.version;
      $('version').textContent = v ? `Versión de la API: ${v}` : '';
    },
    error
  };
}
